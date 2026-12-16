/** Rejoin a full Core 0.7 queue after a fork. Also run with --package. */
import assert from "node:assert/strict";
import { setEnvironmentData } from "node:worker_threads";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, createHash } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

setEnvironmentData("qbx-devnet", 7);
const packaged = process.argv.includes("--package");
const work = mkdtempSync(join(tmpdir(), "qbx-overflow-"));
let net;
try {
  const root = join(import.meta.dirname, "..");
  let directory = join(root, "lab");
  if (packaged) {
    const stem = "QBX-Core-0.7.0",
      path = join(root, "public", stem);
    assert.equal(
      createHash("sha256")
        .update(readFileSync(path + ".zip"))
        .digest("hex"),
      readFileSync(path + ".sha256", "utf8").split(" ")[0],
    );
    execFileSync("python3", ["-m", "zipfile", "-e", path + ".zip", work]);
    directory = join(work, stem);
  }
  const load = (name) => import(pathToFileURL(join(directory, name)).href);
  const { cluster, run, until } = await load("test/cluster.mjs");
  const { Ledger } = await load("ledger.mjs");
  const { build, actionTx, txid, pubkey, addr } = await load("protocol.mjs");
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const users = keys.map((k) => addr(pubkey(k)));
  const [owner, buyer, issuer, last] = users;
  const reward = "e".repeat(64);
  const create = actionTx(keys[0], ["token", "Delta", "DLT", 0, 100], 0);
  const asset = txid(create);
  const expected = [asset];
  net = await cluster(3, "line");
  // Seed independent temporary ledgers. Only node 1 has the original queue.
  const path = (i) => join(net.dir(i), "ledger.sqlite");
  const left = new Ledger(path(1));
  try {
    for (const user of users) left.accept(build(left.head, user));
    left.backup(path(3));
    left.accept(build(left.head, reward, [create]));
    function sign(i, action, n, keep = true) {
      const result = left.submit(actionTx(keys[i], action, n));
      assert.ok(result.added);
      if (keep) expected.push(result.id);
    }
    sign(2, ["token", "Orion", "ORN", 0, 80], 0);
    for (let n = 1; n <= 125; n++) sign(2, ["pay", owner, 1], n);
    for (let n = 1; n <= 126; n++) sign(0, ["pay", issuer, 1], n);
    sign(0, ["approve", asset, buyer, 0, 20], 127);
    sign(1, ["spend", asset, owner, buyer, 20], 0);
    sign(1, ["burn", asset, 5], 1, false);
    // This sender's only transaction follows the burn in arrival order.
    // Replaying the first 256 chronological actions would crowd it out.
    sign(3, ["pay", owner, 2], 0);
    assert.equal(left.audit().pending, 256);
  } finally {
    left.close();
  }
  const right = new Ledger(path(3));
  try {
    for (let i = 0; i < 2; i++) right.accept(build(right.head, last));
  } finally {
    right.close();
  }
  const peers = [1, 2, 3],
    start = (i) => net.start(i, { smallHeap: true });
  await Promise.all([start(2), start(3)]);
  await net.matched([2, 3], 6, 45000);
  await net.stop(2, "SIGKILL");
  await start(1);
  assert.equal((await net.status(1)).pending, 256);
  const begin = performance.now();
  await start(2);
  const switched = await net.matched(peers, 6, 45000);
  assert.equal(switched[0].stats.detached, 1);
  await until(
    async () =>
      (await Promise.all(peers.map(net.status))).every(
        (s) => s.pending === 256,
      ),
    "full queue",
    60000,
  );
  const recoveryMs = Math.round(performance.now() - begin);
  for (const p of peers) {
    assert.deepEqual(await net.rpc(p, "pool"), expected);
    assert.equal((await net.rpc(p, "audit")).pending, 256);
  }
  await net.stop(2, "SIGKILL");
  await start(2);
  assert.deepEqual(await net.rpc(2, "pool"), expected);
  for (let i = 0; i < 8; i++) await net.mine(3, reward);
  const final = await net.matched(peers, 14, 60000);
  const tip = join(work, "tip.json"),
    history = join(work, "chain.jsonl");
  run("checkpoint", net.dir(1), tip);
  run("export", net.dir(3), history);
  const verified = JSON.parse(
    execFileSync(
      "python3",
      [join(directory, "verify.py"), "--contracts", history, "--tip", tip],
      { timeout: 100000, encoding: "utf8" },
    ),
  );
  assert.equal(verified.hash, final[0].head.id);
  assert.equal(verified.transactions, 256);
  assert.deepEqual(
    users.map((user) => verified.accounts[user].nonce),
    [128, 1, 126, 1],
  );
  assert.equal(verified.contracts["units:" + asset + ":" + buyer].data, 20);
  assert.equal(verified.contracts["asset:" + asset].data.supply, 100);
  const audit = await net.rpc(1, "audit");
  assert.equal(audit.pending, 0);
  for (const p of peers) {
    assert.deepEqual(await net.rpc(p, "audit"), audit);
    assert.deepEqual(
      verified.contracts,
      Object.fromEntries(
        (await net.rpc(p, "state")).entries.map(({ key, ...rest }) => [
          key,
          rest,
        ]),
      ),
    );
    assert.equal(final[p - 1].stats.errors, 0, final[p - 1].lastError);
  }
  console.log(
    JSON.stringify({
      packaged,
      recoveryMs,
      peakKiB: final.map((s) => s.resources.peakKiB),
      independent: true,
      transactions: verified.transactions,
    }),
  );
} finally {
  await net?.close();
  rmSync(work, { force: true, recursive: true });
}
