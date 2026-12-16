/** Sample live Core data across a long sync and concurrent payments. Run with and without --package. */
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { generateKeyPairSync, createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

import { readCoreView, replayCore } from "../core/core-view.mjs";
import { promisify } from "node:util";
const runAsync = promisify(execFile);
const packaged = process.argv.includes("--package");
const workspace = mkdtempSync(join(tmpdir(), "qbx-inspect-"));
const root = join(import.meta.dirname, "..");
const stem = "QBX-Core-0.6.0";
let net, main;
try {
  let directory = join(root, "lab");
  if (packaged) {
    const file = join(root, "public", stem + ".zip");
    const sha = readFileSync(
      join(root, "public", stem + ".sha256"),
      "utf8",
    ).split(" ")[0];
    assert.equal(
      createHash("sha256").update(readFileSync(file)).digest("hex"),
      sha,
    );
    execFileSync("python3", ["-m", "zipfile", "-e", file, workspace], {
      timeout: 15000,
    });
    directory = join(workspace, stem);
  }
  const moduleAt = (name) => import(pathToFileURL(join(directory, name)).href);
  const { cluster, until } = await moduleAt("test/cluster.mjs");
  const { payment, addr, pubkey, clock, build } =
    await moduleAt("protocol.mjs");
  const { Peer } = await moduleAt("peer.mjs");
  const all = [1, 2, 3],
    durations = [],
    reads = [];
  const now = clock(),
    height = 1024,
    receiver = "e".repeat(64);
  net = await cluster(3, "line");
  const cli = join(directory, "qbx6.mjs");
  const roster = join(net.dir(1), "..");
  async function checkSample() {
    const t = performance.now();
    const { stdout } = await runAsync(
      process.execPath,
      [cli, "inspect", roster],
      { timeout: 15000 },
    );
    const v = readCoreView(stdout);
    durations.push(Math.round(performance.now() - t));
    assert.equal(v.blocks.length, 16);
    assert.ok(v.blocks.every((b, i) => b.height === v.base.height - i));
    assert.ok(v.base.height >= height);
    return v;
  }
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = keys.map((k) => addr(pubkey(k)));
  class MeasuredPeer extends Peer {
    exportPages = [];
    command(request) {
      const result = super.command(request);
      if (request.cmd === "export-page") this.exportPages.push(result.length);
      return result;
    }
  }
  main = new MeasuredPeer(net.dir(1));
  for (let i = 1; i <= height; i++) {
    const b = build(
      main.db.head,
      miners[(i - 1) % 4],
      [],
      now - (height - i + 1) * 1800,
    );
    main.db.accept(b);
  }
  await main.start();
  for (const n of [2, 3]) await net.start(n, { smallHeap: true });
  const first = await checkSample();
  assert.equal(first.base.height, height);
  const initial = await net.matched(all, height, 90000);
  const witness = join(workspace, "ancestor.json"),
    tip = join(workspace, "tip.json");
  const checkpoint = async (node, file) =>
    JSON.parse(
      (
        await runAsync(
          process.execPath,
          [cli, "checkpoint", net.dir(node), file],
          { timeout: 15000 },
        )
      ).stdout,
    );
  const ancestor = await checkpoint(3, witness);
  assert.equal(ancestor.hash, initial[0].head.id);
  const stop = () => net.stop(2, "SIGKILL");
  const waitPending = async (n) =>
    until(
      async () =>
        (await Promise.all(all.map(net.status))).every((x) => x.pending === n),
      "pending on all peers",
      60000,
    );
  for (let i = 0; i < 64; i++) {
    await Promise.all(
      keys.map((k, j) =>
        net.rpc(j % 2 ? 3 : 1, "submit", {
          tx: payment(k, receiver, 1 + j, i),
        }),
      ),
    );
    if (i === 7) await stop();
    if (i === 15) {
      const cut = await checkSample();
      assert.equal(cut.report.online, 2);
      assert.equal(cut.report.connected, false);
      await wait(350);
      await net.start(2, { smallHeap: true });
    }
  }
  await waitPending(256);
  const full = await checkSample();
  assert.equal(full.pending.length, 256);
  assert.ok(full.pending.every((p) => p.seen === 3));
  const ids = new Set(full.pending.map((p) => p.id));
  const samples = [];
  for (let i = 1; i <= 8; i++) {
    const read = checkSample();
    await net.mine(3, miners[i % 4]);
    await net.matched(all, height + i, 60000);
    const v = await read;
    samples.push(v.base.height);
    const everyId = [...v.confirmed, ...v.pending].map((p) => p.id);
    assert.deepEqual(new Set(everyId), ids);
    assert.equal(everyId.length, 256);
    for (let n = 0; n < 4; n++) {
      const t = performance.now();
      const stage = await net.rpc(1, "inspect", { history: true });
      reads.push(+(performance.now() - t).toFixed(2));
      assert.equal(stage.blocks[0].hash, stage.head.id);
    }
  }
  const final = await checkSample();
  assert.equal(final.pending.length, 0);
  assert.equal(final.confirmed.length, 256);
  assert.ok(final.report.connected && final.report.matching);
  assert.ok(final.report.nodes.every((n) => n.errors === 0));
  const audits = await Promise.all(all.map((i) => net.rpc(i, "audit")));
  assert.deepEqual(audits[0], audits[1]);
  assert.deepEqual(audits[0], audits[2]);
  const after = await checkpoint(2, tip);
  assert.equal(after.hash, final.base.hash);
  const path = join(workspace, "history.jsonl");
  const exportStart = performance.now();
  await runAsync(process.execPath, [cli, "export", net.dir(1), path], {
    timeout: 120000,
  });
  const exportMs = Math.round(performance.now() - exportStart);
  // 16 pages of sparse history, then four pairs of full payment blocks.
  assert.deepEqual(main.exportPages, [...Array(16).fill(64), 2, 2, 2, 2]);
  const verified = await replayCore(new Blob([readFileSync(path)]));
  assert.equal(verified.hash, final.base.hash);
  assert.equal(verified.transactions, 256);
  assert.equal(verified.accounts.get(receiver).balance, 640);
  const audited = JSON.parse(
    (
      await runAsync(
        "python3",
        [
          join(directory, "verify.py"),
          path,
          "--checkpoint",
          witness,
          "--tip",
          tip,
        ],
        { timeout: 90000 },
      )
    ).stdout,
  );
  assert.deepEqual(audited.checkedHeights, [height, height + 8]);
  assert.equal(audited.tipPinned, true);
  assert.equal(audited.hash, verified.hash);
  assert.equal(audited.transactions, verified.transactions);
  assert.equal(audited.accounts[receiver].balance, 640);
  for (const sender of miners) assert.equal(audited.accounts[sender].nonce, 64);
  reads.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      packaged,
      height: verified.height,
      checkpoints: audited.checkedHeights,
      exportPages: main.exportPages.length,
      exportMs,
      transfers: verified.transactions,
      samples,
      reads: reads.length,
      localP95ms: reads[Math.ceil(0.95 * reads.length) - 1],
      maxSampleMs: Math.max(...durations),
      initialBytes: initial.map((s) => s.resources.ledgerBytes),
      finalBytes: final.report.nodes.map((s) => s.ledgerBytes),
      peakKiB: final.report.nodes.map((s) => s.peakKiB),
      errors: 0,
    }),
  );
} finally {
  main?.stop();
  await net?.close();
  rmSync(workspace, { recursive: true, force: true });
}
