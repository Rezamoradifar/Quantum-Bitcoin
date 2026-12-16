import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { promisify } from "node:util";
import { isMainThread, setEnvironmentData, Worker, workerData } from "node:worker_threads";
import { createClient } from "../client.mjs";
import { readCore } from "../examples/read-core.mjs";

const spec = JSON.parse(readFileSync(new URL("../openapi.json", import.meta.url)));
const profiles = ["standard", "capacity", "rapid", "velocity"];
function resolve(schema) {
  assert.ok(schema, "missing response or schema");
  if (!schema.$ref) return schema;
  assert.ok(schema.$ref.startsWith("#/components/"));
  return resolve(schema.$ref.slice(2).split("/").reduce((o, key) => o[key], spec));
}
// This kit has no npm dependencies. Check the subset used in the response schemas.
function matches(schema, value) {
  const s = resolve(schema);
  if (s.oneOf) return s.oneOf.filter(x => matches(x, value)).length === 1;
  if (s.enum && !s.enum.includes(value)) return false;
  if (Object.hasOwn(s, "const") && s.const !== value) return false;
  switch (s.type) {
    case "null": return value === null;
    case "integer": return Number.isSafeInteger(value) &&
      value >= (s.minimum ?? -Infinity) && value <= (s.maximum ?? Infinity);
    case "string": return typeof value === "string" && (!s.pattern || new RegExp(s.pattern).test(value));
    case "array": return Array.isArray(value) && value.length >= s.minItems &&
      value.length <= s.maxItems && value.every(x => matches(s.items, x));
    case "object": return !!value && typeof value === "object" && !Array.isArray(value) &&
      s.required.every(k => Object.hasOwn(value, k)) &&
      Object.keys(value).every(k => Object.hasOwn(s.properties, k) && matches(s.properties[k], value[k]));
    default: throw Error("Unhandled schema " + JSON.stringify(s));
  }
}

if (isMainThread) {
  test("OpenAPI path parameters, operation names and local server match the SDK", () => {
    assert.equal(spec.openapi, "3.1.0");
    assert.deepEqual(spec.servers.map(s => s.url), ["http://127.0.0.1:{port}"]);
    const routes = Object.entries(spec.paths);
    const client = createClient("http://127.0.0.1:48100");
    assert.deepEqual(routes.map(([, p]) => p.get.operationId).sort(), Object.keys(client).sort());
    for (const [path, methods] of routes) {
      assert.deepEqual(Object.keys(methods), ["get"]);
      const params = methods.get.parameters.map(resolve);
      assert.deepEqual(params.filter(p => p.in === "path" && p.required).map(p => p.name),
        [...path.matchAll(/\{(\w+)\}/g)].map(m => m[1]));
      assert.deepEqual(params.filter(p => p.in === "query").map(p => p.name),
        path.includes("portfolio") ? ["cursor"] : []);
      for (const r of Object.values(methods.get.responses)) resolve(resolve(r).content["application/json"].schema);
    }
  });
  for (const version of [6, 7]) {
    if (version === 7 && !existsSync(new URL("../qbx7.mjs", import.meta.url))) continue;
    for (const profile of profiles) {
      test("Core 0." + version + " " + profile + " SDK sample and local HTTP schema", async () => {
        const worker = new Worker(import.meta.filename, {workerData: version,
          env: {...process.env, QBX_PROFILE:profile}});
        assert.deepEqual(await once(worker, "exit"), [0]);
      });
    }
  }
} else {
  setEnvironmentData("qbx-devnet", workerData);
  const { startApi } = await import("../api.mjs");
  const { cluster } = await import("./cluster.mjs");
  const { CHAIN, PROFILE, V7, addr, pubkey, payment, txid, checkedAddress, actionTx } =
    await import("../protocol.mjs");
  const net = await cluster();
  let api;
  try {
    await net.start(1);
    api = await startApi(net.dir(1));
    const client = createClient(api.origin);
    const sample = async (...extra) => {
      const {stdout} = await promisify(execFile)(process.execPath, ["examples/read-core.mjs",
        String(api.server.address().port), String(workerData), PROFILE, ...extra],
      {cwd:new URL("../",import.meta.url),timeout:20000});
      return JSON.parse(stdout);
    };
    async function read(route, value = "", code = 200, error) {
      const path = "/v1/" + route;
      const response = await fetch(api.origin + path.replace(/\{\w+\}/, value));
      const data = await response.json();
      const contract = resolve(spec.paths[path].get.responses[code]);
      assert.equal(response.status, code, path);
      if (error) assert.deepEqual(data, {error});
      assert.ok(matches(contract.content["application/json"].schema, data), path + " " + JSON.stringify(data));
      return data;
    }
    const key = generateKeyPairSync("ml-dsa-87").privateKey;
    const raw = addr(pubkey(key)), address = checkedAddress(raw);
    const tx = payment(key, "a".repeat(64), 1000, 0), id = txid(tx);
    const options = {version:workerData, profile:PROFILE, address, id};
    const request = () => read("receipts/{id}", id);
    const portfolio = "portfolio/{address}";
    assert.equal((await read("status")).network, CHAIN);
    assert.equal((await read("tip")).height, 0);
    assert.equal((await sample()).network, CHAIN);
    await assert.rejects(readCore(client, {...options, version:V7 ? 6 : 7}), /network_mismatch/);
    await read("blocks/{height}", "1", 404, "unknown_height");
    await read("receipts/{id}", "wrong", 400, "invalid_id");
    assert.equal((await request()).state, "unknown");
    await net.mine(1, raw);
    await net.rpc(1, "submit", {tx});
    assert.equal((await request()).state, "pending");
    assert.deepEqual((await read("overview")).ids, [id]);
    assert.equal((await read("balances/{address}", address)).next, 1);
    if (V7 && PROFILE === "standard") {
      let nonce = 1;
      async function submit(action) {
        const tx = actionTx(key, action, nonce++);
        await net.rpc(1, "submit", {tx});
        return txid(tx);
      }
      const art = await submit(["collection", "Stars", "STR", 25]);
      const token = await submit(["token", "Trial", "TRY", 2, 200]);
      await submit(["sell", token, 100, 25]);
      await submit(["deploy", "Counter", ["A", "SET0"]]);
      for (let i=1; i<=25; i++) await submit(["mint", art, i, raw, "b".repeat(64)]);
    }
    await net.mine(1, raw);
    const block = await read("blocks/{height}", "2");
    const confirmed = await request();
    assert.equal(confirmed.state, "confirmed");
    assert.equal(confirmed.block, block.hash);
    const history = await read("overview");
    assert.deepEqual(history.blocks[0].ids, block.ids);
    const result = await sample(address, id);
    assert.deepEqual(result.receipt, confirmed);
    assert.equal(result.account.nonce, block.ids.length);
    if (!V7) {
      await read(portfolio, address, 404, "not_found");
      assert.ok(!result.holdings);
    } else {
      const page = await read(portfolio, address);
      assert.equal(page.hash, block.hash);
      if (PROFILE === "standard") {
        assert.equal((await read("receipts/{id}", block.ids[1])).type, "collection");
        assert.deepEqual(result.holdings, {pages:2,rows:28,byKind:{
          "QBX-VM1":1, "QBX-20":1, "QBX-20-offer":1, "QBX-721":25}});
        assert.equal(page.entries.length, 24);
        const cursor = address + "?cursor=" + page.next;
        assert.equal((await read(portfolio, cursor)).entries.length, 4);
        await read(portfolio, address + "?cursor=no", 400, "invalid_cursor");
        // Advance the actual node between pages. Only the second pass should count.
        let advanced = false;
        const moving = {...client, async portfolio(owner,next) {
          if (next && !advanced) {
            advanced = true;
            await net.mine(1, raw);
          }
          return client.portfolio(owner, next);
        }};
        const retried = await readCore(moving, options);
        assert.equal(retried.head.height, 3);
        assert.deepEqual(retried.holdings, result.holdings);
        await read(portfolio, cursor, 409, "stale_cursor");
      }
    }
    await net.stop(1);
    await read("status", "", 503, "node_unavailable");
  } finally {
    await api?.close();
    await net.close();
  }
}
