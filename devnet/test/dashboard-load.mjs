// Direct read-only invocation of the actual GET handler. No URL targets,
// no service listeners and no network traffic. The SQL rows are synthetic.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { setImmediate as yieldLoop } from "node:timers/promises";
import { buildSync } from "esbuild";

const sql = new DatabaseSync(":memory:");
const tmp = mkdtempSync(join(tmpdir(),"qbx-local-reads-"));
try {
  for (const name of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())
    sql.exec(readFileSync(join("drizzle",name),"utf8"));
  const blocks = 10001, miner = "a".repeat(64), first = Math.floor(Date.now()/1000)-blocks*600;
  const hash = h => h.toString(16).padStart(128,"0");
  const add = sql.prepare("INSERT INTO blocks(height,hash,time,bits,work,supply,miner,body) VALUES(?,?,?,?,?,?,?,?)");
  const insert = h => add.run(h,hash(h),first+h*600,12,h*4096,h*5e9,miner,"{}");
  sql.exec("BEGIN");
  for(let i=1;i<=blocks;i++) insert(i);
  sql.prepare("INSERT INTO accounts VALUES(?,?,0)").run(miner,blocks*5e9);
  sql.exec("COMMIT");
  const statements = new Map();
  let scans=0,queries=0;
  const db = {prepare(query) {
    if(!/^SELECT /.test(query)) throw Error("Read-only benchmark");
    if(query.includes("AS blocksDay")) scans++;
    queries++;
    if (!statements.has(query)) statements.set(query,sql.prepare(query));
    const stmt = statements.get(query);
    let params = [];
    return {
      bind(...args){params=args;return this;},
      first(){return stmt.get(...params);},
      all(){return {results:stmt.all(...params)};},
    };
  }};
  const outfile = join(tmp,"handler.cjs");
  const route = readFileSync("app/api/chain/route.ts","utf8");
  const code = route.replace('import { env } from "cloudflare:workers";','export const env = {};');
  assert.notEqual(code,route);
  buildSync({stdin:{contents:code,loader:"ts",resolveDir:join(process.cwd(),"app/api/chain")},
    platform:"node",bundle:true,format:"cjs",outfile});
  const {GET,env} = createRequire(import.meta.url)(outfile);
  async function run(count,reuse,advance) {
    let height=blocks,full=0,unchanged=0,elapsed=new Float64Array(count);
    scans=0;
    queries=0;
    const began=performance.now();
    const width=64;
    async function read(i) {
      const start = performance.now();
      const known = i%12 !== 0;
      // The first conditional request after the tip changes still carries the old hash.
      const prior = (advance && i===Math.floor(count/2)) ? blocks : height;
      const req = new Request("https://qbx.invalid/api/chain?view=live"+(known?"&known="+hash(prior):""));
      env.DB = reuse ? db : {...db};
      const response = await GET(req);
      assert.equal(response.status,200);
      assert.equal(response.headers.get("cache-control"),"no-store");
      const data = await response.json();
      assert.equal(data.network,"QBX-testnet-v5");
      assert.equal(data.tip.height,height);
      assert.equal(data.tip.hash,hash(height));
      if (known && prior===height) {
        assert.equal(data.unchanged,true);
        assert.equal(data.rows,undefined);
        unchanged++;
      } else {
        assert.equal(data.rows.length,65);
        assert.equal(data.rows[0].hash,data.tip.hash);
        assert.equal(data.rows.at(-1).height,height-64);
        assert.equal(data.overview.addresses,1);
        assert.equal(data.overview.transfers,0);
        full++;
      }
      elapsed[i]=performance.now()-start;
    }
    for(let i=0;i<count;) {
      const half=Math.floor(count/2);
      if(advance && i===half) insert(++height);
      const n=Math.min(width,(i<half ? half : count)-i);
      await Promise.all(Array.from({length:n},(_,j)=>read(i+j)));
      i+=n;
      if(i%4096===0) await yieldLoop();
    }
    const ms=performance.now()-began;
    elapsed.sort();
    assert.equal(full+unchanged,count);
    console.log(JSON.stringify({profile:"in-process SQLite GET",reuse,advance,count,width,full,unchanged,
      height,queries,scans,ms:Math.round(ms),readsPerSecond:Math.round(count*1000/ms),
      p95ms:+elapsed[Math.ceil(count*.95)-1].toFixed(2),p99ms:+elapsed[Math.ceil(count*.99)-1].toFixed(2),
      peakKiB:process.resourceUsage().maxRSS,errors:0}));
    return scans;
  }
  const cold=await run(4096,false,false);
  const warm=await run(4096,true,false);
  assert.ok(warm<cold);
  await run(process.argv.includes("--million")?1_000_000:16384,true,true);
} finally {
  sql.close();
  rmSync(tmp,{recursive:true,force:true});
}
