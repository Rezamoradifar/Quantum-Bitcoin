/** Core 0.7 private loopback drill. Run with and without --package. */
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
const work = mkdtempSync(join(tmpdir(), "qbx-branch-7-"));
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
  const { cluster, run } = await load("test/cluster.mjs");
  const { Peer } = await load("peer.mjs");
  const { Ledger } = await load("ledger.mjs");
  const {
    clock,
    SPACING,
    build,
    actionTx,
    txid,
    pubkey,
    addr,
    encode,
    blockId,
  } = await load("protocol.mjs");
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const users = keys.map((k) => addr(pubkey(k)));
  const create = actionTx(
    keys[0],
    ["deploy", "Sum", ["GET0", "A", "ADD", "SET0"]],
    0,
  );
  const app = txid(create);
  const signed = Array.from({ length: 128 }, (_, i) =>
    actionTx(
      keys[i % 4],
      ["call", app, 1 + (i % 4), 0],
      (i >> 2) + Number(i % 4 === 0),
    ),
  );
  const start = clock() - 1050 * 3 * SPACING;
  function extend(db, from, to, miner, withCalls = false) {
    let parent = db.meta(db.at(from));
    for (let n = from + 1; n <= to; n++) {
      const txs = withCalls
        ? n === 5
          ? [create]
          : n >= 61 && n <= 64
            ? signed.slice((n - 61) * 32, (n - 60) * 32)
            : []
        : [];
      const block = build(
        parent,
        withCalls && n <= 4 ? users[n - 1] : miner,
        txs,
        start + n * 3 * SPACING,
      );
      parent = db.meta(db.accept(block).id);
    }
    assert.equal(parent.id, db.head.id);
  }
  class SwitchingSource extends Peer {
    steps = [
      [96, 64, 144, "c"],
      [104, 88, 156, "d"],
    ];
    seenBlocks = new Set();
    bases = [];
    duplicateBytes = 0;
    pages = 0;
    probes = 0;
    requestBytes = 0;
    receive(link, m) {
      if (m.kind === "get") {
        this.requestBytes += 4 + encode(m).length;
        if (m.probe) this.probes++;
        if (this.steps.length && m.loc[0] === this.db.at(this.steps[0][0])) {
          const [, fork, height, mark] = this.steps.shift();
          extend(this.db, fork, height, mark.repeat(64));
          this.changed = true;
          if (this.reconnect) {
            link.socket.destroy();
            return;
          }
        }
        const page = this.db.page(m.loc, m.probe);
        if (!page) return super.receive(link, m);
        const { base, blocks } = page;
        if (this.changed) {
          this.bases.push(this.db.meta(base).height);
          this.changed = false;
        }
        for (const b of blocks) {
          const id = blockId(b);
          if (this.seenBlocks.has(id)) this.duplicateBytes += encode(b).length;
          this.seenBlocks.add(id);
        }
        this.pages++;
      }
      return super.receive(link, m);
    }
  }
  async function trial(reconnect) {
    const net = await cluster(3, "line");
    let source;
    try {
      const relay = new Ledger(join(net.dir(2), "ledger.sqlite"));
      try {
        extend(relay, 0, 112, "b".repeat(64));
      } finally {
        relay.close();
      }
      source = new SwitchingSource(net.dir(1));
      source.reconnect = reconnect;
      extend(source.db, 0, 132, "a".repeat(64), true);
      await source.start();
      await net.start(2, { smallHeap: true });
      const states = await net.matched([1, 2], 156, 90000);
      assert.equal(source.steps.length, 0);
      assert.equal(source.bases.length, 2);
      assert.equal(states[1].stats.detached, 112);
      for (const s of states) assert.equal(s.stats.errors, 0, s.lastError);
      assert.deepEqual(await net.rpc(2, "audit"), source.db.audit());
      const report = {
        packaged,
        reconnect,
        bases: source.bases,
        pages: source.pages,
        probes: source.probes,
        misses: states[1].stats.probeMisses,
        requestBytes: source.requestBytes,
        duplicateBytes: source.duplicateBytes,
        peakKiB: states[1].resources.peakKiB,
      };
      if (reconnect) {
        // A second roster member continues from a validated copy after the
        // initial upstream is gone. It is the only one available on restart.
        source.db.backup(join(net.dir(3), "ledger.sqlite"));
        source.stop();
        source = null;
        await net.stop(2, "SIGKILL");
        const alt = new Ledger(join(net.dir(3), "ledger.sqlite"));
        try {
          extend(alt, 156, 1024, "e".repeat(64));
        } finally {
          alt.close();
        }
        await net.start(3, { smallHeap: true });
        const begin = performance.now();
        await net.start(2, { smallHeap: true });
        const after = await net.matched([2, 3], 1024, 120000);
        report.alternateMs = Math.round(performance.now() - begin);
        report.resumePeakKiB = after[0].resources.peakKiB;
        report.downloaded = after[0].stats.received;
        assert.equal(report.downloaded, 1024 - 156);
        for (const s of after) assert.equal(s.stats.errors, 0, s.lastError);
        const snapshot = await net.rpc(2, "audit");
        assert.deepEqual(snapshot, await net.rpc(3, "audit"));
        const tip = join(work, "tip.json"),
          history = join(work, "ledger.jsonl");
        run("checkpoint", net.dir(3), tip);
        run("export", net.dir(2), history);
        const replay = JSON.parse(
          execFileSync(
            "python3",
            [
              join(directory, "verify.py"),
              "--contracts",
              history,
              "--tip",
              tip,
            ],
            { timeout: 100000, encoding: "utf8" },
          ),
        );
        assert.equal(replay.hash, snapshot.head.id);
        assert.equal(replay.transactions, 129);
        const expected = replay.contracts["asset:" + app];
        assert.equal(expected.data.calls, 128);
        assert.equal(expected.data.slots[0], 320);
        assert.deepEqual((await net.rpc(2, "state")).entries, [
          { key: "asset:" + app, ...expected },
        ]);
        for (const [i, user] of users.entries())
          assert.equal(replay.accounts[user].nonce, 32 + Number(i === 0));
        report.independent = true;
      }
      return report;
    } finally {
      source?.stop();
      await net.close();
    }
  }
  const continuous = await trial(false);
  console.log(JSON.stringify(continuous));
  const resumed = await trial(true);
  console.log(JSON.stringify(resumed));
  assert.deepEqual(continuous.bases, [64, 88]);
  assert.equal(continuous.pages, 102);
  assert.equal(continuous.misses, 2);
  assert.equal(resumed.misses, 0);
  // Each branch switch consumes one probe and one full request, whether
  // a miss is received or the connection is lost before the reply.
  assert.equal(continuous.probes, continuous.pages - 1);
  assert.equal(resumed.probes, resumed.pages - 1);
  assert.equal(resumed.requestBytes, continuous.requestBytes);
  assert.equal(continuous.duplicateBytes, 0);
  assert.equal(resumed.pages, continuous.pages);
  assert.deepEqual(resumed.bases, [64, 88]);
  assert.equal(resumed.duplicateBytes, 0);
  assert.ok(resumed.duplicateBytes <= continuous.duplicateBytes);
} finally {
  rmSync(work, { force: true, recursive: true });
}
