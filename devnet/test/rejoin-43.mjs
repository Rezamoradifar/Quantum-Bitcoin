/** Linux loopback acceptance. Run node test/rejoin-43.mjs [--contracts] [--package]. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, createHash } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

process.umask(0o077);
process.env.QBX_TRANSPORT = "hybrid";
process.env.QBX_PROFILE = "standard";
const contracts = process.argv.includes("--contracts");
const packaged = process.argv.includes("--package");
setEnvironmentData("qbx-devnet", contracts ? 7 : 6);
const root = join(import.meta.dirname, "..");
const stem = contracts ? "QBX-Core-0.7.0" : "QBX-Core-0.6.0";
const tmp = mkdtempSync(join(tmpdir(), "qbx-rejoin-"));
const begin = performance.now();
const elapsed = (start) => Math.round(performance.now() - start);
let net;
try {
  let directory = join(root, "lab"), sha256;
  if (packaged) {
    const file = join(root, "public", stem + ".zip");
    sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
    assert.equal(readFileSync(join(root, "public", stem + ".sha256"), "utf8").trim(),
      sha256 + "  " + stem + ".zip");
    execFileSync("python3", ["-B", "-m", "zipfile", "-e", file, tmp], { timeout: 15000 });
    directory = join(tmp, stem);
    execFileSync("sha256sum", ["--quiet", "-c", "SHA256SUMS"], { cwd: directory, timeout: 15000 });
  }
  const lib = (name) => import(pathToFileURL(join(directory, name)).href);
  const { cluster, until, run } = await lib("test/cluster.mjs");
  const { payment, addr, pubkey, txid, UNIT, CHAIN } = await lib("protocol.mjs");
  const all = [1, 2, 3, 4, 5], middle = [2, 4], cycles = [];
  const miner = "c".repeat(64), receiver = "a".repeat(64), orphan = "b".repeat(64);
  const keys = Array.from({ length: 4 }, () => generateKeyPairSync("ml-dsa-87").privateKey);
  const senders = keys.map((k) => addr(pubkey(k)));
  const expected = Object.fromEntries(senders.map((a) => [a, { balance: 50 * UNIT, nonce: 0 }]));
  expected[miner] = { balance: 0, nonce: 0 };
  expected[receiver] = { balance: 0, nonce: 0 };
  const peaks = all.map(() => ({ peakKiB: 0, ledgerBytes: 0 }));
  net = await cluster(5, "line");
  const { mine, status, rpc, matched, dir } = net;
  const start = (i) => net.start(i, { smallHeap: true });
  const crash = (i) => net.stop(i, "SIGKILL");
  const each = (nodes, fn) => Promise.all(nodes.map(fn));
  async function observe(nodes) {
    await each(nodes, async (i) => {
      const s = await status(i);
      assert.equal(s.transport, "hybrid");
      assert.equal(s.stats.errors, 0, s.lastError);
      for (const k of Object.keys(peaks[i - 1])) {
        assert.ok(s.resources[k] > 0, k);
        peaks[i - 1][k] = Math.max(peaks[i - 1][k], s.resources[k]);
      }
    });
  }
  const links = (degree) => until(async () =>
    (await each(middle, status)).every((s) => s.peers.length === degree),
    "links at both bridge neighbors " + degree, 12000);
  const pools = (nodes, txs) => {
    const ids = txs.map(txid).sort();
    return until(async () => {
      await each(nodes, async (i) => assert.deepEqual((await rpc(i, "pool")).sort(), ids, "pool on " + i));
      return true;
    }, "pool agreement on " + nodes, 12000);
  };
  async function submit(nodes, txs) {
    await each(txs, async (tx, j) => {
      const reply = await rpc(nodes[j % nodes.length], "submit", { tx });
      assert.equal(reply.id, txid(tx));
    });
    await pools(nodes, txs);
  }
  const receipt = (nodes, tx, state) => each(nodes, async (i) => {
    assert.equal((await rpc(i, "receipt", { id: txid(tx) })).state, state, "receipt on " + i);
  });
  await each(all, start);
  await links(2);
  let height = 0, transactions = 0, tip;
  for (const address of senders) {
    await mine(3, address);
    await matched(all, ++height);
  }
  for (const pauseMs of [250, 500, 750]) {
    const [losing, winning] = cycles.length % 2 ? [[5, 4], [1, 2]] : [[1, 2], [5, 4]];
    await observe(all);
    await crash(3);
    await links(1);
    // One conflicting payment, one orphaned parent to restore, and four queued children.
    const nonce = 2 * cycles.length;
    const replaced = payment(keys[0], orphan, 99, nonce);
    const parents = keys.map((key, j) => payment(key, receiver, j + 1, nonce));
    const children = keys.map((key, j) => payment(key, receiver, 10 + j, nonce + 1));
    await Promise.all([
      submit(losing, [replaced, parents[1]]),
      submit(winning, [parents[0], parents[2], parents[3]]),
    ]);
    await Promise.all([mine(losing[0], miner), mine(winning[0], miner)]);
    await Promise.all([matched(losing, height + 1), matched(winning, height + 1)]);
    await mine(winning[1], miner);
    const [winner] = await matched(winning, height + 2);
    await receipt(losing, replaced, "confirmed");
    await receipt(losing, parents[1], "confirmed");
    await Promise.all([submit(losing, children.slice(0, 2)), submit(winning, children.slice(2))]);
    await observe([...losing, ...winning]);
    const stopped = performance.now();
    await each([...losing, ...winning], crash);
    await wait(150);
    await each(middle, start);
    // With no neighbors online, persistence cannot be masked by a peer relay.
    await links(0);
    await Promise.all([pools([losing[1]], children.slice(0, 2)), pools([winning[1]], children.slice(2))]);
    await receipt([losing[1]], parents[1], "confirmed");
    assert.equal((await status(winning[1])).head.id, winner.head.id);
    await each([1, 5], start);
    await links(1);
    await Promise.all([pools(losing, children.slice(0, 2)), pools(winning, children.slice(2))]);
    const restartedMs = elapsed(stopped);
    const rejoin = performance.now();
    await start(3);
    await links(2);
    const [joined] = await matched(all, height + 2, 15000);
    assert.equal(joined.head.id, winner.head.id);
    await pools(all, [parents[1], ...children]);
    const rejoinMs = elapsed(rejoin);
    await receipt(all, replaced, "unknown");
    await receipt(all, parents[0], "confirmed");
    await receipt(all, parents[1], "pending");
    // Delay the final block in flight by suspending only the central relay.
    await net.paused(3, async () => {
      await mine(winning[0], miner);
      await matched(winning, height + 3);
      await wait(pauseMs);
      for (const s of await each(losing, status)) assert.equal(s.head.id, winner.head.id);
    });
    const resume = performance.now();
    height += 3;
    const [settled] = await matched(all, height, 15000);
    const resumeMs = elapsed(resume);
    tip = settled.head.id;
    await pools(all, []);
    await receipt(all, parents[1], "confirmed");
    await receipt(all, replaced, "unknown");
    for (const [j, address] of senders.entries()) {
      const amount = 11 + 2 * j;
      const fees = (parents[j].fee ?? 0) + (children[j].fee ?? 0);
      expected[address].balance -= amount + fees;
      expected[address].nonce += 2;
      expected[receiver].balance += amount;
      expected[miner].balance += fees;
      transactions += 2;
    }
    expected[miner].balance += 3 * 50 * UNIT;
    const [audit, ...others] = await each(all, (i) => rpc(i, "audit"));
    for (const other of others) assert.deepEqual(other, audit);
    assert.equal(audit.head.id, tip);
    assert.equal(audit.transactions, transactions);
    assert.equal(audit.pending, 0);
    await each(all, async (i) => {
      for (const [address, account] of Object.entries(expected)) {
        const { balance, nonce } = await rpc(i, "balance", { address });
        assert.deepEqual({ balance, nonce }, account);
      }
      assert.equal((await rpc(i, "balance", { address: orphan })).balance, 0);
    });
    await observe(all);
    cycles.push({ height, restartedMs, rejoinMs, pauseMs, resumeMs });
  }
  const pin = join(tmp, "tip.json"), history = join(tmp, "ledger.jsonl");
  run("checkpoint", dir(1), pin);
  run("export", dir(5), history);
  const replay = JSON.parse(execFileSync("python3", [
    "-B", join(directory, "verify.py"), ...(contracts ? ["--contracts"] : []), history, "--tip", pin,
  ], { timeout: 30000, encoding: "utf8" }));
  assert.equal(replay.hash, tip);
  assert.equal(replay.transactions, transactions);
  assert.deepEqual(replay.accounts, expected);
  console.log(JSON.stringify({ network: CHAIN, sha256, transport: "hybrid", peers: all.length,
    senders: senders.length, transactions, cycles, height, tip, peaks, pythonReplay: true,
    elapsedMs: elapsed(begin) }));
} finally {
  try { await net?.close(); } finally { rmSync(tmp, { recursive: true, force: true }); }
}
