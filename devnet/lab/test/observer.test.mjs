import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { suite, readJson } from "../qbx-observer.mjs";
import { createServer } from "node:http";
import { once } from "node:events";

test("observer fixtures cover all eight networks and partial outages", async () => {
  const passed = await suite();
  assert.equal(passed.length, 45);
  for (const version of [6, 7]) for (const suffix of ["", "-capacity", "-rapid", "-velocity"])
    assert.ok(passed.includes("QBX-devnet-v" + version + suffix));
});

test("loopback reader bounds streamed replies and deadlines, then recovers", async t => {
  const server = createServer((req, res) => {
    if (req.url === "/v1/slow") return;
    if (req.url === "/v1/large") {
      res.write(" ".repeat(32768));
      res.end(" ".repeat(32768) + "{}");
    } else res.end('{"ready":true}');
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address();
  await assert.rejects(readJson(port, "large", 3000), /oversize/);
  await assert.rejects(readJson(port, "slow", 100), { name:"AbortError" });
  assert.deepEqual(await readJson(port, "status", 3000), { ready:true });
});

const v = existsSync(new URL("../qbx7.mjs", import.meta.url)) ? 7 : 6;
test("Core " + v + " rapid hybrid peers agree again after one goes offline", () => {
  const result = JSON.parse(execFileSync(process.execPath, ["qbx-observer.mjs", "--lab-test", String(v)], {
    cwd:new URL("../", import.meta.url), encoding:"utf8", timeout:90000,
    env:{ ...process.env, QBX_PROFILE:"rapid", QBX_TRANSPORT:"hybrid" }
  }));
  assert.equal(result.network, "QBX-devnet-v" + v + "-rapid");
  assert.deepEqual(result.states, ["inconclusive", "unanimous", "majority", "unanimous"]);
});
