/** Core 0.7. Relay approvals in waves from another peer. Optional --mirror and --package. */
import assert from "node:assert/strict";
import { setEnvironmentData } from "node:worker_threads";
import { promisify } from "node:util";
import { execFileSync, execFile } from "node:child_process";
import { generateKeyPairSync, createHash } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

setEnvironmentData("qbx-devnet", 7);
const packaged = process.argv.includes("--package");
const work = mkdtempSync(join(tmpdir(), "qbx-approval-"));
const mirrored = process.argv.includes("--mirror");
let net, first, mirror;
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
  const { cluster, cli, until } = await load("test/cluster.mjs");
  const { Peer } = await load("peer.mjs");
  const {
    build,
    actionTx,
    txid,
    pubkey,
    addr,
    clock,
    SPACING,
    MAX_POOL,
    MAX_TX,
  } = await load("protocol.mjs");
  const count = MAX_POOL / 2,
    step = MAX_TX / 2;
  class SpendSource extends Peer {
    offered = [];
    requests = new Map();
    announce(link) {
      const pending = new Set(this.db.inventory());
      super.announce(
        link,
        this.offered.filter((id) => pending.has(id)),
      );
    }
    receive(link, m) {
      if (m.kind === "want")
        for (const id of m.ids)
          this.requests.set(id, (this.requests.get(id) ?? 0) + 1);
      return super.receive(link, m);
    }
  }
  net = await cluster(mirrored ? 4 : 3, "line");
  first = new SpendSource(net.dir(1));
  const keys = Array.from(
    { length: count + 1 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const [owner, ...users] = keys.map((k) => addr(pubkey(k)));
  const reward = "e".repeat(64),
    create = actionTx(keys[0], ["token", "Delta", "DLT", 0, 1000], 0),
    asset = txid(create);
  let when = clock() - (count + 4) * 3 * SPACING;
  for (const who of [owner, ...users, reward]) {
    first.db.accept(
      build(first.db.head, who, who === reward ? [create] : [], when),
    );
    when += 3 * SPACING;
  }
  const height = first.db.head.height;
  for (const p of [2, 3]) first.db.backup(join(net.dir(p), "ledger.sqlite"));
  const approvals = users.map((user, i) =>
    actionTx(keys[0], ["approve", asset, user, 0, 1], i + 1),
  );
  for (const [i, user] of users.entries()) {
    first.db.submit(approvals[i]);
    first.offered.push(
      first.db.submit(
        actionTx(keys[i + 1], ["spend", asset, owner, user, 1], 0),
      ).id,
    );
  }
  if (mirrored) {
    // Same signed bodies, distinct roster identity. Only node 2 can
    // connect the spend sources to the approval source.
    first.db.backup(join(net.dir(4), "ledger.sqlite"));
    mirror = new SpendSource(net.dir(4));
    mirror.wanted = new Set(["node2"]);
    mirror.offered = [...first.offered];
  }
  const sources = mirrored ? [first, mirror] : [first];
  const start = (p) => net.start(p, { smallHeap: true });
  await first.start();
  await start(2);
  await until(
    async () => (await net.status(2)).stats.conflicts === count,
    "all spends deferred",
    45000,
  );
  assert.equal((await net.status(2)).pending, 0);
  if (mirrored) {
    await mirror.start();
    await until(
      async () => (await net.status(2)).peers.length === 2,
      "second spend source",
    );
  }
  await start(3);
  const times = [];
  for (let offset = 0; offset < count; offset += step) {
    if (offset === count / 2) {
      if (mirrored) {
        const original = first.links.get("node2");
        original.socket.destroy();
        await until(
          () =>
            first.links.get("node2") !== original &&
            first.links.get("node2")?.ready,
          "first spend source reconnect",
        );
      }
      await net.stop(3, "SIGKILL");
      await start(3);
      await until(
        async () => (await net.status(2)).peers.length === sources.length + 1,
        "approval source reconnect",
      );
    }
    const begin = performance.now();
    for (const tx of approvals.slice(offset, offset + step)) {
      assert.equal((await net.rpc(3, "submit", { tx })).added, true);
    }
    const end = offset + step;
    await until(
      async () => (await net.status(3)).pending === end * 2,
      "wave complete",
      45000,
    );
    times.push(Math.round(performance.now() - begin));
    const s = await net.status(2);
    assert.equal(s.head.height, height);
    assert.equal(s.pending, end * 2);
    assert.equal(s.stats.contractRetries, end);
    assert.equal(s.stats.contractExhausted, 0);
    for (const [i, id] of first.offered.entries())
      assert.equal(
        sources.reduce((sum, p) => sum + (p.requests.get(id) ?? 0), 0),
        i < end ? 2 : 1,
      );
  }
  const peers = mirrored ? [1, 2, 3, 4] : [1, 2, 3];
  for (const p of peers)
    assert.equal((await net.rpc(p, "audit")).pending, MAX_POOL);
  for (let n = 0; n < MAX_POOL / MAX_TX; n++) await net.mine(2, reward);
  const final = await net.matched(peers, height + MAX_POOL / MAX_TX, 60000);
  const tip = join(work, "tip.json"),
    history = join(work, "chain.jsonl");
  // Keep the in-process source responsive to checkpoint and audit requests.
  const execute = promisify(execFile);
  await execute(process.execPath, [cli, "checkpoint", net.dir(1), tip], {
    timeout: 60000,
  });
  await execute(process.execPath, [cli, "export", net.dir(3), history], {
    timeout: 60000,
  });
  const result = await execute(
    "python3",
    [join(directory, "verify.py"), "--contracts", history, "--tip", tip],
    { timeout: 100000, encoding: "utf8" },
  );
  const verified = JSON.parse(result.stdout);
  assert.equal(verified.hash, final[0].head.id);
  assert.equal(verified.transactions, MAX_POOL + 1);
  assert.equal(
    verified.contracts["units:" + asset + ":" + owner].data,
    1000 - count,
  );
  for (const user of users) {
    assert.equal(verified.contracts["units:" + asset + ":" + user].data, 1);
    assert.equal(verified.accounts[user].nonce, 1);
  }
  const audit = first.db.audit();
  for (const p of peers) {
    assert.equal(final[p - 1].stats.errors, 0);
    assert.equal(final[p - 1].pending, 0);
    assert.deepEqual(await net.rpc(p, "audit"), audit);
  }
  const bySource = sources.map((p) =>
    [...p.requests.values()].reduce((a, b) => a + b, 0),
  );
  assert.equal(
    bySource.reduce((a, b) => a + b, 0),
    2 * count,
  );
  assert.equal(final[1].stats.conflicts, count);
  if (mirrored) assert.ok(final[1].stats.reconnects >= 2);
  console.log(
    JSON.stringify({
      packaged,
      count,
      times,
      relayPeakKiB: final[1].resources.peakKiB,
      requests: bySource.reduce((a, b) => a + b, 0),
      bySource,
      retries: final[1].stats.contractRetries,
      transactions: verified.transactions,
      independent: true,
    }),
  );
} finally {
  first?.stop();
  mirror?.stop();
  await net?.close();
  rmSync(work, { force: true, recursive: true });
}
