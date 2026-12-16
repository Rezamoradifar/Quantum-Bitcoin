/** Shared private network check for payment and contract peers. */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { Peer } from "../peer.mjs";
import { Ledger } from "../ledger.mjs";
import {
  V7,
  MAX_TX,
  GENESIS,
  blockId,
  header,
  addr,
  pubkey,
  build,
  payment,
  clock,
  SPACING,
} from "../protocol.mjs";
import { cluster, run, until } from "./cluster.mjs";

export const checkMovingFork = (t) => exercise(t, false);
export const checkReversals = (t) => exercise(t, true);
async function exercise(t, twice) {
  const A = "a".repeat(64),
    B = "b".repeat(64),
    C = "c".repeat(64);
  const startTime = clock() - 300 * SPACING * 3;
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = keys.map((k) => addr(pubkey(k)));
  const transfers = keys.map((k, i) => payment(k, C, i + 1, 0));
  const when = (h) => startTime + (h - 1) * 3 * SPACING;
  // The relay's height 208 locator samples 137, 73 and genesis.
  const live = [null],
    headers = [GENESIS];
  let prev = GENESIS;
  for (let h = 1; h <= 208; h++) {
    const b = build(prev, A, [], when(h));
    live.push(b);
    prev = header(b, prev);
    headers.push(prev);
  }
  const reports = [];
  const scenarios = twice
    ? [
        [182, 110],
        [45, 182],
        [182, 110, true],
      ]
    : [[182], [45], [0]];
  for (const [fork, second, restart = false] of scenarios) {
    const finalFork = second ?? fork;
    const target = twice ? 232 : 224;
    let original,
      firstLocator,
      held = false,
      resumed = false,
      correctionSize,
      correctionBytes,
      peakBefore;

    const net = await cluster(2);
    let source;
    try {
      const relay = new Ledger(join(net.dir(2), "ledger.sqlite"));
      try {
        for (const b of live.slice(1)) relay.accept(b);
        original = relay.audit();
      } finally {
        relay.close();
      }
      const bases = [];
      const seen = new Set(live.slice(1).map(blockId));
      let requestBytes = 0,
        replyBytes = 0,
        beforeRequests = 0;
      let repeated = 0,
        repeatedBytes = 0;
      const replacement = [],
        reversal = [];
      class MovingSource extends Peer {
        receive(link, m) {
          if (m.kind === "get") {
            const frameBytes = 4 + Buffer.byteLength(JSON.stringify(m));
            requestBytes += frameBytes;
            if (!twice && bases.length === 2 && !m.probe) {
              correctionSize = m.loc.length;
              correctionBytes = frameBytes;
            }
            if (bases.length === 0) firstLocator = m.loc;
            if (bases.length === 1) {
              // Switch after the duplicate first pair, before serving the
              // next request. No second state advertisement is required.
              for (const b of replacement) this.db.accept(b);
            }
            if (twice && bases.length === 2) {
              if (!held) {
                correctionSize = m.loc.length;
                correctionBytes = frameBytes;
                assert.equal(m.loc[0], blockId(live[208]));
                assert.equal(m.loc.at(-1), GENESIS.id);
                assert.equal(new Set(m.loc).size, correctionSize);
                for (const b of reversal) this.db.accept(b);
                if (restart) {
                  held = true;
                  return;
                }
              } else {
                assert.deepEqual(m.loc, firstLocator);
                resumed = true;
              }
            }
            const page = this.db.page(m.loc, m.probe);
            const { id, height, work } = this.db.head;
            replyBytes +=
              4 +
              Buffer.byteLength(
                JSON.stringify({
                  kind: "page",
                  ...page,
                  head: { id, height, work },
                }),
              );
            const base = this.db.meta(page.base).height;
            bases.push(base);
            assert.ok(m.loc.length <= 64);
            assert.equal(new Set(m.loc).size, m.loc.length);
            for (const b of page.blocks) {
              const id = blockId(b);
              if (seen.has(id)) {
                repeated++;
                repeatedBytes += Buffer.byteLength(JSON.stringify(b));
              }
              seen.add(id);
            }
          }
          return super.receive(link, m);
        }
      }
      source = new MovingSource(net.dir(1));
      const db = source.db;
      for (const b of live.slice(1, 111)) db.accept(b);
      while (db.head.height < 216)
        db.accept(build(db.head, B, [], when(db.head.height + 1)));
      let parent = db.meta(db.at(Math.min(fork, 110)));
      for (let h = parent.height + 1; h <= 224; h++) {
        const block =
          h <= fork
            ? live[h]
            : build(
                parent,
                miners[h - 190] ?? B,
                h === 224 ? transfers : [],
                when(h),
              );
        replacement.push(block);
        parent = header(block, parent);
      }
      if (twice) {
        // Reverse the direction of the previous change, using a distinct
        // reward destination so this is not the first branch re-announced.
        const shared = Math.min(fork, second);
        parent = headers[shared];
        for (let h = shared + 1; h <= target; h++) {
          const block =
            h <= second
              ? live[h]
              : build(
                  parent,
                  miners[h - 190] ?? "e".repeat(64),
                  h === target ? transfers : [],
                  when(h),
                );
          reversal.push(block);
          parent = header(block, parent);
        }
      }
      await source.start();
      await net.start(2, { smallHeap: true });
      if (restart) {
        await until(() => held, "source to hold correction", 60000);
        const snapshot = await net.status(2);
        beforeRequests = snapshot.stats.syncRequestBytes;
        peakBefore = snapshot.resources.peakKiB;
        assert.equal(snapshot.stats.refinements, 2);
        assert.equal(snapshot.stats.received, 0);
        assert.equal(snapshot.stats.errors, 0);
        assert.equal(snapshot.stats.pageTimeouts, 0);
        await net.stop(2, "SIGKILL");
        const disk = new Ledger(join(net.dir(2), "ledger.sqlite"));
        try {
          assert.deepEqual(disk.audit(), original);
          assert.equal(disk.branchHint("node1"), undefined);
        } finally {
          disk.close();
        }
        await net.start(2, { smallHeap: true });
      }
      const [up, down] = await net.matched([1, 2], target, 90000);
      assert.equal(resumed, restart);
      assert.equal(down.stats.syncRequestBytes + beforeRequests, requestBytes);
      assert.equal(up.stats.syncReplyBytes, replyBytes);
      if (fork === 0) assert.equal(correctionSize, undefined);
      else {
        assert.equal(correctionSize, fork === 182 ? 58 : 57);
        assert.ok(correctionBytes < 8000);
      }
      assert.equal(up.stats.errors + down.stats.errors, 0);
      assert.equal(down.stats.pageTimeouts, 0);
      assert.equal(down.stats.detached, 208 - finalFork);
      assert.equal(down.stats.received, target - finalFork);
      assert.deepEqual(await net.rpc(2, "audit"), db.audit());
      const point = join(net.tmp, "tip.json"),
        file = join(net.tmp, "blocks.jsonl");
      writeFileSync(point, JSON.stringify(await net.rpc(1, "checkpoint")), {
        flag: "wx",
      });
      run("export", net.dir(2), file);
      const replay = JSON.parse(
        execFileSync(
          "python3",
          [
            join(import.meta.dirname, "..", "verify.py"),
            ...(V7 ? ["--contracts"] : []),
            file,
            "--tip",
            point,
          ],
          { timeout: 60000, encoding: "utf8" },
        ),
      );
      assert.equal(replay.hash, down.head.id);
      assert.equal(replay.transactions, 4);
      assert.equal(replay.accounts[C].balance, 10);
      for (const miner of miners) assert.equal(replay.accounts[miner].nonce, 1);
      t.diagnostic(
        JSON.stringify({
          fork,
          second,
          restart,
          correctionSize,
          correctionBytes,
          requestBytes,
          replyBytes,
          frameBytes: requestBytes + replyBytes,
          timeouts: down.stats.pageTimeouts,
          repeatedBytes,
          peakBefore,
          bases: bases.slice(0, 3),
          repeated,
          pages: bases.length,
          refinements: down.stats.refinements,
          peakKiB: down.resources.peakKiB,
          independent: true,
        }),
      );
      assert.deepEqual(bases.slice(0, 2), [73, fork === 182 ? 135 : 0]);
      reports.push([repeated, down.stats.refinements, bases.length]);
    } finally {
      source?.stop();
      await net.close();
    }
  }
  assert.deepEqual(
    reports.map((r) => r[1]),
    [2, 2, 1],
  );
  // A smaller correction should not cost an extra page or body here.
  const limits = twice
    ? [
        [7, 65],
        [5, 28],
        [7, 65],
      ]
    : [
        [4, 23],
        [5, 92],
        [2, 113],
      ];
  for (const [i, [bodies, , pages]] of reports.entries()) {
    assert.ok(bodies <= limits[i][0] && pages <= limits[i][1]);
  }
}

// Recreate the previous dense strategy only in the comparison peer.
function fillRemaining(heights) {
  while (heights.length < 64) {
    let split = 0,
      gap = 1;
    for (let i = 1; i < heights.length; i++) {
      const d = heights[i - 1] - heights[i];
      if (d > gap) {
        split = i;
        gap = d;
      }
    }
    if (!split) break;
    heights.splice(split, 0, heights[split] + Math.floor(gap / 2));
  }
}

export async function checkHeavyFork(t) {
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = keys.map((k) => addr(pubkey(k)));
  const dest = "c".repeat(64);
  const payments = Array.from({ length: MAX_TX }, (_, i) =>
    payment(keys[i % 4], dest, 1, Math.floor(i / 4)),
  );
  const start = clock() - 300 * SPACING * 3;
  const when = (h) => start + h * SPACING * 3;
  for (const [middle, fork] of [
    [182, 70],
    [45, 196],
  ]) {
    const chain = [],
      headers = [GENESIS];
    for (let h = 1; h <= 208; h++) {
      const b = build(
        headers[h - 1],
        miners[(h - 1) % 4],
        h === fork ? payments : [],
        when(h),
      );
      chain.push(b);
      headers.push(header(b, headers[h - 1]));
    }
    function branch(shared, tip, letter) {
      const path = chain.slice(0, shared);
      let parent = headers[shared];
      for (let h = shared + 1; h <= tip; h++) {
        const b = build(parent, letter.repeat(64), [], when(h));
        path.push(b);
        parent = header(b, parent);
      }
      return path;
    }
    const paths = [
      branch(110, 216, "a"),
      branch(middle, 224, "b"),
      branch(fork, 232, "e"),
    ];
    const results = [];
    for (const mode of ["sparse", "dense", "indexed"]) {
      const net = await cluster(2);
      let source,
        relay,
        began,
        ended,
        hashes,
        requests = 0,
        repeatTx = 0;
      try {
        class SwitchingPeer extends Peer {
          receive(link, m) {
            if (m.kind === "get") {
              if (requests === 1 || requests === 2)
                for (const b of paths[requests]) this.db.accept(b);
              if (requests === 2) {
                hashes = m.loc.length;
                assert.equal(
                  m.loc.includes(headers[fork].id),
                  mode !== "sparse",
                );
                began = performance.now();
              }
              requests++;
            }
            return super.receive(link, m);
          }
        }
        class Receiver extends Peer {
          receive(link, m) {
            if (m.kind === "page")
              for (const b of m.blocks)
                if (blockId(b) === headers[fork].id) repeatTx += b.txs.length;
            super.receive(link, m);
            if (!ended && this.db.head.height === 232)
              ended = performance.now();
          }
        }
        source = new SwitchingPeer(net.dir(1));
        relay = new Receiver(net.dir(2));
        for (const b of paths[0]) source.db.accept(b);
        for (const b of chain) relay.db.accept(b);
        if (mode === "dense") relay.db.addTransferSamples = fillRemaining;
        if (mode === "sparse") relay.db.addTransferSamples = () => {};
        await source.start();
        await relay.start();
        const [up, down] = await net.matched([1, 2], 232, 90000);
        assert.equal(
          up.stats.errors + down.stats.errors + down.stats.pageTimeouts,
          0,
        );
        assert.equal(down.stats.refinements, 2);
        assert.equal(repeatTx, mode === "sparse" ? MAX_TX : 0);
        assert.deepEqual(relay.db.audit(), source.db.audit());
        const point = join(net.tmp, "tip.json"),
          file = join(net.tmp, "blocks.jsonl");
        writeFileSync(point, JSON.stringify(await net.rpc(1, "checkpoint")), {
          flag: "wx",
        });
        await promisify(execFile)(
          process.execPath,
          [
            join(import.meta.dirname, "..", V7 ? "qbx7.mjs" : "qbx6.mjs"),
            "export",
            net.dir(2),
            file,
          ],
          { timeout: 60000 },
        );
        const replay = JSON.parse(
          execFileSync(
            "python3",
            [
              join(import.meta.dirname, "..", "verify.py"),
              ...(V7 ? ["--contracts"] : []),
              file,
              "--tip",
              point,
            ],
            { timeout: 60000, encoding: "utf8" },
          ),
        );
        assert.equal(replay.hash, blockId(paths[2].at(-1)));
        assert.equal(replay.transactions, MAX_TX);
        assert.equal(replay.accounts[dest].balance, MAX_TX);
        for (const a of miners)
          assert.equal(replay.accounts[a].nonce, MAX_TX / 4);
        const request = down.stats.syncRequestBytes,
          reply = up.stats.syncReplyBytes;
        assert.ok(ended >= began);
        const report = {
          heavy: fork,
          mode,
          hashes,
          repeatTx,
          request,
          reply,
          bytes: request + reply,
          pages: down.stats.pages,
          ms: Math.round(ended - began),
          independent: true,
        };
        results.push(report);
        t.diagnostic(JSON.stringify(report));
      } finally {
        relay?.stop();
        source?.stop();
        await net.close();
      }
    }
    const [sparse, dense, indexed] = results;
    assert.equal(dense.hashes, 64);
    assert.equal(indexed.hashes, sparse.hashes + 1);
    assert.equal(indexed.reply, dense.reply);
    assert.equal(indexed.pages, dense.pages);
    assert.ok(indexed.bytes < dense.bytes && dense.bytes < sparse.bytes);
  }
}
