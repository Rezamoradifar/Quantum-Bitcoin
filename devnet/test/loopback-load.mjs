// Fixed local Web 0.5 benchmark. Only the HTTP adapter and the Workers
// binding are substitutes. The GET route and store use the project's source.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { Agent, createServer, get } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";

const host = "127.0.0.1", width = 8, rounds = 256, blocks = 10001;
const hash = h => h.toString(16).padStart(128, "0");
const tmp = mkdtempSync(join(tmpdir(), "qbx-loopback-"));
const sql = new DatabaseSync(":memory:");
const agent = new Agent({ keepAlive: true, maxSockets: width });
let server;
try {
  // Same synthetic history and SELECT-only adapter as dashboard-load.mjs.
  for (const name of readdirSync("drizzle").filter(f => f.endsWith(".sql")).sort())
    sql.exec(readFileSync(join("drizzle", name), "utf8"));
  const miner = "a".repeat(64), first = Math.floor(Date.now()/1000) - blocks*600;
  const add = sql.prepare("INSERT INTO blocks(height,hash,time,bits,work,supply,miner,body) VALUES(?,?,?,?,?,?,?,?)");
  const insert = h => add.run(h, hash(h), first + h*600, 12, h*4096, h*5e9, miner, "{}");
  sql.exec("BEGIN");
  for (let h=1; h<=blocks; h++) insert(h);
  sql.prepare("INSERT INTO accounts VALUES(?,?,0)").run(miner, blocks*5e9);
  sql.exec("COMMIT");

  const outfile = join(tmp, "handler.cjs");
  const route = readFileSync("app/api/chain/route.ts", "utf8");
  const code = route.replace('import { env } from "cloudflare:workers";', 'export const env = {};');
  assert.notEqual(code, route);
  buildSync({ stdin: { contents: code, loader: "ts", resolveDir: join(process.cwd(), "app/api/chain") },
    platform: "node", bundle: true, format: "cjs", outfile });
  const { GET, env } = createRequire(import.meta.url)(outfile);
  const statements = new Map();
  let queries = 0, scans = 0;
  env.DB = { prepare(query) {
    assert.match(query, /^SELECT /);
    if (query.includes("AS blocksDay")) scans++;
    queries++;
    if (!statements.has(query)) statements.set(query, sql.prepare(query));
    const stmt = statements.get(query);
    let params = [];
    return {
      bind(...args) { params = args; return this; },
      first() { return stmt.get(...params); },
      all() { return { results: stmt.all(...params) }; },
    };
  }};

  server = createServer(async (req, res) => {
    try {
      if (req.method !== "GET" || !req.url.startsWith("/api/chain?view=live")) {
        res.writeHead(404).end();
        return;
      }
      const response = await GET(new Request("http://" + host + ":" + port + req.url));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.destroy(error);
    }
  });
  server.listen(0, host);
  await once(server, "listening");
  const { port } = server.address();
  let bytes = 0;
  async function request(known) {
    const path = "/api/chain?view=live" + (known ? "&known=" + known : "");
    const req = get({ host, port, localAddress: host, localPort: 0, agent, path,
      signal: AbortSignal.timeout(10000) });
    const [res] = await once(req, "response");
    const parts = [];
    for await (const chunk of res) parts.push(chunk);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["cache-control"], "no-store");
    assert.match(res.headers["content-type"], /^application\/json/);
    const body = Buffer.concat(parts);
    bytes += body.length;
    return JSON.parse(body.toString());
  }

  const latencies = [], clients = Array.from({ length: width }, () => ({ tip: null }));
  async function phase(height) {
    let full = 0, unchanged = 0, refreshed = 0;
    await Promise.all(clients.map(async client => {
      for (let i=0; i<rounds; i++) {
        // At the barrier each client retains its old hash for the first poll.
        const known = i > 0 && i % 12 === 0 ? null : client.tip;
        const before = performance.now();
        const data = await request(known);
        latencies.push(performance.now() - before);
        assert.equal(data.network, "QBX-testnet-v5");
        assert.equal(data.tip.height, height);
        assert.equal(data.tip.hash, hash(height));
        if (known === data.tip.hash) {
          assert.equal(data.unchanged, true);
          assert.equal(data.rows, undefined);
          assert.equal(data.overview, undefined);
          unchanged++;
        } else {
          assert.equal(data.unchanged, undefined);
          assert.equal(data.overview.addresses, 1);
          assert.equal(data.overview.transfers, 0);
          assert.equal(data.rows.length, 65);
          data.rows.forEach((row, j) => {
            assert.equal(row.height, height-j);
            assert.equal(row.hash, hash(height-j));
          });
          if (known) refreshed++;
          full++;
        }
        client.tip = data.tip.hash;
      }
    }));
    assert.equal(refreshed, height === blocks ? 0 : width);
    assert.equal(full, Math.ceil(rounds/12)*width);
    assert.equal(full+unchanged, rounds*width);
    return { height, full, unchanged, refreshed };
  }
  const startCPU = process.cpuUsage(), start = performance.now();
  const before = await phase(blocks);
  insert(blocks+1);
  sql.prepare("UPDATE accounts SET balance=? WHERE address=?").run((blocks+1)*5e9, miner);
  const after = await phase(blocks+1);
  const ms = performance.now()-start, cpu = process.cpuUsage(startCPU);
  latencies.sort((a,b) => a-b);
  const count = latencies.length;
  assert.equal(count, 2*width*rounds);
  const pct = p => +latencies[Math.ceil(count*p)-1].toFixed(2);
  console.log(JSON.stringify({ profile: "Web 0.5 HTTP loopback + in-memory SQLite", count, width,
    before, after, queries, scans, bytes, ms: Math.round(ms), readsPerSecond: Math.round(count*1000/ms),
    p50ms: pct(.5), p95ms: pct(.95), p99ms: pct(.99), cpuMs: Math.round((cpu.user+cpu.system)/1000),
    peakKiB: process.resourceUsage().maxRSS, errors: 0 }));
} finally {
  agent.destroy();
  server?.close();
  server?.closeAllConnections();
  sql.close();
  rmSync(tmp, { recursive: true, force: true });
}
