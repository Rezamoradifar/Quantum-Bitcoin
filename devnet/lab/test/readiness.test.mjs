import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";
const version7 = existsSync(join(import.meta.dirname,"../qbx7.mjs")) &&
  (process.argv.includes("--contracts") || !existsSync(join(import.meta.dirname,"../check.mjs")));
if (version7) setEnvironmentData("qbx-devnet",7);
const { evaluate } = await import("../readiness.mjs");
const { cluster, cli, until } = await import("./cluster.mjs");

test("private rehearsal rejects disconnected, diverging and single-relay clusters", () => {
  const members = ["a","b","c","d"].map(name => ({
    name, online:true,height:1,hash:"tip",pool:"same",errors:0,
    peers:["a","b","c","d"].filter(p=>p!==name),
  }));
  assert.deepEqual(evaluate(members),[]);
  members[1].pool = "other";
  members[0].hash = "other";
  assert.deepEqual(evaluate(members),["tip-mismatch","pending-mismatch"]);
  members[1].pool="same";
  members[0].hash="tip";
  members[0].peers=["b"];
  assert.deepEqual(evaluate(members),["single-relay"]);
  members[1].peers=["a"];
  assert.deepEqual(evaluate(members),["partition"]);
});

test("rehearsal checks real peer state, fails closed during outage and passes after catch-up", async t => {
  const net = await cluster(3,"discovery");
  t.after(() => net.close());
  function check(exit) {
    const p = spawnSync(process.execPath,[cli,"rehearse",dirname(net.dir(1))],
      {encoding:"utf8",timeout:30000});
    assert.equal(p.status,exit,p.stderr+p.stdout);
    const r = JSON.parse(p.stdout);
    assert.equal(r.mainnet,false);
    assert.equal(r.passed,exit===0);
    assert.doesNotMatch(p.stdout,/BEGIN|127\.0\.0\.1|\.key|\.pem/);
    return r;
  }
  const mesh = () => until(async () =>
    (await Promise.all([1,2,3].map(net.status))).every(n=>n.peers.length===2),"mesh");
  for (const i of [1,2,3]) await net.start(i);
  await mesh();
  assert.ok(check(2).reasons.includes("no-blocks"));
  await net.mine(1,"a".repeat(64));
  await net.matched([1,2,3],1);
  assert.equal(check(0).verified,3);
  await net.stop(2);
  assert.ok(check(2).reasons.includes("member-unavailable"));
  await net.mine(3,"b".repeat(64));
  await net.matched([1,3],2);
  await net.start(2);
  await mesh();
  await net.matched([1,2,3],2);
  assert.equal(check(0).verified,3);
});
