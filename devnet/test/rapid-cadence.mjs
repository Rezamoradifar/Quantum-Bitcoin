/** Run node test/rapid-cadence.mjs [--contracts] [--velocity] from a trusted checkout.
 * Three Rapid or nine Velocity scheduled, foreground blocks on a temporary loopback cluster.
 * All timestamps come from the extracted kit's live clock. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
process.env.QBX_TRANSPORT = "hybrid";
const velocity = process.argv.includes("--velocity");
const rounds = velocity ? 9 : 3;
process.env.QBX_PROFILE = velocity ? "velocity" : "rapid";
const tmp = mkdtempSync(join(tmpdir(), "qbx-rapid-cadence-"));
const stem = "QBX-Core-0." + version + ".0";
const file = join(import.meta.dirname, "../public", stem);
const kit = join(tmp, stem);
const moduleAt = path => import(pathToFileURL(join(kit, path)).href);
const all = [1, 2, 3];
const started = performance.now();
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(Error("Cadence timeout")), 180000);
const signal = controller.signal;
let net;
async function waitUntil(ms) {
  while (Date.now() < ms) await wait(ms - Date.now(), undefined, {signal});
  signal.throwIfAborted();
}
function checkLinks(states) {
  assert.ok(states.every(s => s.transport === "hybrid"));
  const peers = states.flatMap(s => s.peers);
  assert.equal(peers.length, 4);
  assert.equal(peers.filter(p => p.direction === "out").length, 2);
  for (const p of peers) {
    assert.equal(p.auth, "ml-dsa-87");
    assert.equal(p.tls, "TLSv1.3");
    if (p.direction === "out") assert.equal(p.group, "X25519MLKEM768");
  }
}

try {
  const sha256 = createHash("sha256").update(readFileSync(file + ".zip")).digest("hex");
  assert.equal(sha256, readFileSync(file + ".sha256", "utf8").split(" ")[0]);
  execFileSync("python3", ["-m", "zipfile", "-e", file + ".zip", tmp], {timeout: 15000});
  execFileSync("sha256sum", ["--quiet", "-c", "SHA256SUMS"], {cwd: kit, timeout: 10000});
  const {cluster, until} = await moduleAt("test/cluster.mjs");
  const {CHAIN, SPACING, MAX_TX, UNIT, addr, pubkey, payment, txid} = await moduleAt("protocol.mjs");
  assert.equal(CHAIN, "QBX-devnet-v" + version + "-" + process.env.QBX_PROFILE);
  assert.deepEqual([SPACING, MAX_TX], [velocity ? 10 : 30, 64]);
  const keys = Array.from({length: 4}, () => generateKeyPairSync("ml-dsa-87").privateKey);
  const from = keys.map(k => addr(pubkey(k)));
  const recipient = "b".repeat(64), miner = "c".repeat(64);
  const amount = 100;
  const fee = version === 7 ? 100 + 2 * JSON.stringify(["pay", recipient, amount]).length : 0;
  net = await cluster(3, "line");
  const {start, matched, status, mine, rpc} = net;
  for (const i of all) await start(i);
  checkLinks(await until(async () => {
    const states = await Promise.all(all.map(status));
    return states.flatMap(s => s.peers).length === 4 && states;
  }, "hybrid links"));

  // Give each sender one subsidy. Never advance the block clock to speed setup.
  let previous = 0;
  for (const [index, address] of from.entries()) {
    await waitUntil((previous + 1) * 1000 + 100);
    await mine(1, address);
    const [s] = await matched(all, index + 1);
    previous = s.head.time;
    assert.ok(previous <= Math.floor(Date.now() / 1000));
  }
  const base = previous;
  const samples = [];
  for (let round = 1; round <= rounds; round++) {
    const ids = new Set();
    for (let n = 0; n < 16; n++) {
      signal.throwIfAborted();
      await Promise.all(keys.map(async (key, j) => {
        const tx = payment(key, recipient, amount, 16 * (round - 1) + n);
        assert.equal(tx.fee ?? 0, fee);
        const result = await rpc(1 + j % 3, "submit", {tx});
        assert.ok(result.added);
        assert.equal(result.id, txid(tx));
        ids.add(result.id);
      }));
    }
    assert.equal(ids.size, MAX_TX);
    await until(async () => (await Promise.all(all.map(status))).every(s => s.pending === MAX_TX),
      "pending transfers on all peers", 18000);
    const scheduled = (base + round * SPACING) * 1000 + 100;
    await waitUntil(scheduled);
    const begin = performance.now();
    const producer = 1 + (round - 1) % 3;
    await mine(producer, miner);
    const states = await matched(all, 4 + round, 15000);
    const convergenceMs = Math.round(performance.now() - begin);
    const {head} = states[0];
    assert.equal(head.time - previous, SPACING);
    previous = head.time;
    assert.ok(head.time <= Math.floor(Date.now() / 1000));
    checkLinks(states);
    assert.ok(states.every(s => s.pending === 0 && s.head.supply === (4 + round) * 50 * UNIT));
    const block = await rpc(1, "block", {height:head.height});
    assert.equal(block.txs.length, MAX_TX);
    assert.deepEqual(new Set(block.txs.map(txid)), ids);
    const payments = round * MAX_TX;
    for (const i of all) {
      const account = address => rpc(i, "balance", {address});
      assert.equal((await account(recipient)).balance, amount * payments);
      assert.equal((await account(miner)).balance, round * 50 * UNIT + payments * fee);
      for (const address of from) {
        const a = await account(address);
        assert.equal(a.nonce, payments / 4);
        assert.equal(a.balance, 50 * UNIT - (amount + fee) * payments / 4);
      }
    }
    const sample = {height:head.height, time:head.time, producer, convergenceMs,
      transfers:block.txs.length, blockBytes:Buffer.byteLength(JSON.stringify(block))};
    samples.push(sample);
    console.log(JSON.stringify({chain: CHAIN, ...sample}));
  }
  for (const i of all) {
    const audit = await rpc(i, "audit");
    assert.deepEqual([audit.chain, audit.transactions, audit.pending], [CHAIN, rounds * MAX_TX, 0]);
  }
  signal.throwIfAborted();
  console.log(JSON.stringify({passed:true, chain:CHAIN, sha256, links:"hybrid", peers:3, senders:4,
    startTimestamp:base, endTimestamp:previous, measuredSeconds:previous - base,
    transfers:rounds * MAX_TX, recipientAtoms:amount * rounds * MAX_TX, feesAtoms:fee * rounds * MAX_TX, samples,
    totalMs:Math.round(performance.now() - started)}));
} finally {
  clearTimeout(timeout);
  try { await net?.close(); } finally { rmSync(tmp, {recursive:true, force:true}); }
}
