import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { setEnvironmentData } from "node:worker_threads";

// Test each release on its own protocol. The v7 archive does not ship v6's README/test suite.
if (!existsSync(new URL("./core.test.mjs", import.meta.url)) || process.env.QBX_TEST_CHAIN === "7")
  setEnvironmentData("qbx-devnet", 7);
const { cluster, until } = await import("./cluster.mjs");
const { loadConfig, HYBRID_GROUP } = await import("../identity.mjs");
const { addr, pubkey, payment, txid, CHAIN } = await import("../protocol.mjs");

test(CHAIN + " · hybrid TLS 1.3, ML-DSA-87 peers, reconnect and settle", {timeout: 90000}, async t => {
  const prior = process.env.QBX_TRANSPORT;
  t.after(() => {
    if (prior === undefined) delete process.env.QBX_TRANSPORT;
    else process.env.QBX_TRANSPORT = prior;
  });
  process.env.QBX_TRANSPORT = "hybrid";
  const net = await cluster(3, "line");
  t.after(net.close);
  const all = [1,2,3];
  delete process.env.QBX_TRANSPORT;
  for (const i of all) {
    const {tls,transport} = loadConfig(net.dir(i));
    assert.equal(transport, "hybrid");
    assert.equal(tls.ecdhCurve, HYBRID_GROUP);
    assert.equal(new X509Certificate(tls.ca).publicKey.asymmetricKeyType, "ml-dsa-87");
    assert.equal(new X509Certificate(tls.cert).publicKey.asymmetricKeyType, "ml-dsa-87");
    await net.start(i);
  }
  async function checkLinks() {
    const links = await until(async () => {
      const states = await Promise.all(all.map(net.status));
      const peers = states.flatMap(s=>s.peers);
      return states.every(s=>s.transport === "hybrid") && peers.length === 4 && peers;
    }, "two authenticated links");
    assert.equal(links.filter(p=>p.direction === "out").length, 2);
    for (const p of links) {
      assert.equal(p.tls, "TLSv1.3");
      assert.equal(p.auth, "ml-dsa-87");
      if (p.direction === "out") assert.equal(p.group, "X25519MLKEM768");
    }
  }
  await checkLinks();
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const from = addr(pubkey(key)), to = "a".repeat(64);
  await net.mine(1,from);
  await net.matched(all,1);
  await net.stop(2);
  const tx = payment(key,to,1234,0), id = txid(tx);
  await net.rpc(1, "submit", {tx});
  await net.start(2);
  await checkLinks();
  await until(async () => (await net.rpc(3,"receipt",{id})).state === "pending", "relay");
  await net.mine(3,from);
  await net.matched(all,2);
  for (const i of all) {
    assert.equal((await net.rpc(i,"receipt",{id})).state,"confirmed");
    assert.equal((await net.rpc(i,"balance",{address:to})).balance,1234);
  }
  process.env.QBX_TRANSPORT = "standard";
  assert.throws(()=>loadConfig(net.dir(1)),/transport profile mismatch/);
});

test(CHAIN + " · discovery assigns one dialer per pair through a simultaneous restart", {timeout: 90000}, async t => {
  const net = await cluster(5, "discovery");
  t.after(net.close);
  const all = [1,2,3,4,5];
  async function checkMesh(members) {
    const states = await until(async () => {
      const current = await Promise.all(members.map(net.status));
      return current.every(s=>s.peers.length === members.length - 1) && current;
    }, "discovery mesh");
    for (const s of states) {
      assert.equal(s.stats.errors, 0, s.lastError);
      for (const p of s.peers)
        assert.equal(p.direction, Number(s.node.slice(4)) > Number(p.id.slice(4)) ? "out" : "in");
    }
  }
  for(const i of all) await net.start(i);
  await checkMesh(all);
  await Promise.all([2,4].map(i=>net.stop(i)));
  await checkMesh([1,3,5]);
  await Promise.all([2,4].map(i=>net.start(i)));
  await checkMesh(all);
});
