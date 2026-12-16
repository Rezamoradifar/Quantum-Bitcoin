/** Extra private Core 0.6 drill. Run with and without --package, --slow and --drop-once.
 * Pin the parent with taskset on Linux to give the relay the same CPU set.
 * All ledgers and identities are disposable. Times are observations only.
 */
import assert from "node:assert/strict";
import { availableParallelism, tmpdir } from "node:os";
import { generateKeyPairSync, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const packaged = process.argv.includes("--package");
const drop = process.argv.includes("--drop-once");
const delay = process.argv.includes("--slow") ? 35 : 0;
const root = join(import.meta.dirname, ".."),
  work = mkdtempSync(join(tmpdir(), "qbx-profile-"));
let net, primary, alternate, seed, relay;
try {
  let dir = join(root, "lab");
  if (packaged) {
    const stem = "QBX-Core-0.6.0",
      path = join(root, "public", stem);
    assert.equal(
      createHash("sha256")
        .update(readFileSync(path + ".zip"))
        .digest("hex"),
      readFileSync(path + ".sha256", "utf8").split(" ")[0],
    );
    execFileSync("python3", ["-m", "zipfile", "-e", path + ".zip", work]);
    dir = join(work, stem);
  }
  const load = (name) => import(pathToFileURL(join(dir, name)).href);
  const { cluster, until, run } = await load("test/cluster.mjs");
  const { Ledger } = await load("ledger.mjs");
  const { Peer } = await load("peer.mjs");
  const {
    build,
    clock,
    SPACING,
    addr,
    pubkey,
    payment,
    GENESIS,
    encode,
    blockId,
  } = await load("protocol.mjs");
  net = await cluster(3, "line");
  const path = (i) => join(net.dir(i), "ledger.sqlite");
  const base = clock() - 600 * 3 * SPACING;
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const users = keys.map((k) => addr(pubkey(k)));
  const to = "d".repeat(64);
  const extend = (db, target, miner, signed = false) => {
    while (db.head.height < target) {
      const n = db.head.height;
      const txs =
        signed && n >= 511 && n < 515
          ? Array.from({ length: 32 }, (_, i) =>
              payment(keys[i % 4], to, (i % 4) + 1, 8 * (n - 511) + (i >> 2)),
            )
          : [];
      db.accept(build(db.head, users[n] ?? miner, txs, base + n * 3 * SPACING));
    }
  };
  seed = new Ledger(path(2));
  extend(seed, 320, "a".repeat(64));
  seed.backup(path(1));
  seed.backup(path(3));
  extend(seed, 512, "a".repeat(64));
  const original = seed.head.id;
  // Count block bodies identical to those the relay already had, including
  // any earlier pages from either upstream. This does not count held pages.
  const seen = new Set(Array.from({ length: 513 }, (_, i) => seed.at(i)));
  let repeated = 0,
    repeatedBytes = 0,
    delivered = 0;
  seed.close();
  seed = null;
  let dropped = false,
    restarted = false,
    firstLocator;
  class Upstream extends Peer {
    constructor(...args) {
      super(...args);
      const page = this.db.page.bind(this.db);
      this.db.page = (...params) => {
        const result = page(...params);
        for (const b of result?.blocks ?? []) {
          const id = blockId(b);
          if (seen.has(id)) {
            repeated++;
            repeatedBytes += encode(b).length;
          }
          seen.add(id);
          delivered++;
        }
        return result;
      };
    }
    probes = 0;
    requests = 0;
    bytes = 0;
    receive(link, m) {
      if (m.kind !== "get") return super.receive(link, m);
      this.requests++;
      if (m.probe) this.probes++;
      this.bytes += 4 + encode(m).length;
      if (drop && this === alternate) {
        if (this.requests === 1) firstLocator = m.loc;
        if (this.requests === 2) {
          // The first page ended at 251 on the live chain. Lose the next
          // request before serving it. No branch hint should survive this.
          assert.equal(m.probe, undefined);
          assert.equal(m.loc.at(-3), this.db.at(251));
          assert.ok(m.loc.length <= 64);
          dropped = true;
          link.socket.destroy();
          return;
        }
        if (this.requests === 3) {
          assert.deepEqual(m.loc, firstLocator);
          restarted = true;
        }
      }
      if (this === primary) {
        if (this.held) return;
        if (this.db.meta(m.loc[0])?.height >= 460) {
          this.held = m.loc[0];
          return;
        }
      } else if (delay) {
        setTimeout(() => {
          if (!this.stopFlag && !link.socket.destroyed) super.receive(link, m);
        }, delay);
        return;
      }
      return super.receive(link, m);
    }
  }
  primary = new Upstream(net.dir(1));
  alternate = new Upstream(net.dir(3));
  extend(primary.db, 536, "b".repeat(64));
  extend(alternate.db, 544, "c".repeat(64), true);
  await primary.start();
  await net.start(2, { smallHeap: true });
  await until(
    () => primary.held,
    "primary to pause during competing history",
    90000,
  );
  assert.equal((await net.status(2)).head.id, original);
  const began = performance.now();
  await alternate.start();
  const [end] = await net.matched([2, 3], 544, 120000);
  const ms = Math.round(performance.now() - began);
  assert.equal(end.stats.detached, 192);
  assert.equal(end.stats.errors, 0, end.lastError);
  assert.equal(end.head.id, alternate.db.head.id);
  const audit = alternate.db.audit();
  assert.deepEqual(await net.rpc(2, "audit"), audit);
  const point = join(work, "tip.json"),
    file = join(work, "ledger.jsonl");
  writeFileSync(point, JSON.stringify(await net.rpc(3, "checkpoint")), {
    flag: "wx",
  });
  primary.stop();
  alternate.stop();
  run("export", net.dir(2), file);
  const replay = JSON.parse(
    execFileSync("python3", [join(dir, "verify.py"), file, "--tip", point], {
      timeout: 90000,
      encoding: "utf8",
    }),
  );
  assert.equal(replay.hash, end.head.id);
  assert.equal(replay.accounts[to].balance, 320);
  assert.equal(replay.transactions, 128);
  for (const u of users) assert.equal(replay.accounts[u].nonce, 32);
  await net.stop(2);
  // Profile the actual request encoder against the older single-tip fallback
  // on both real side chains. These requests never leave the local fixture.
  relay = new Ledger(path(2));
  const anchors = [original, primary.held];
  const links = anchors.map((anchor, i) => {
    const name = "fixture" + i;
    relay.rememberPage(name, anchor);
    return {
      name,
      socket: {
        write(frame) {
          this.frame = frame;
        },
      },
    };
  });
  const live = relay.locator();
  const expected = anchors.map((anchor) => {
    const ids = [anchor, live[0]];
    let cursor = anchor;
    for (let depth = 1; depth <= 128; depth++) {
      cursor = relay.row(cursor).parent;
      if ([1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128].includes(depth))
        ids.push(cursor);
    }
    return [...ids, ...live.slice(1)];
  });
  const old = [],
    sampled = [],
    compact = [];
  function measure(i, extra) {
    const link = links[i],
      anchor = anchors[i],
      socket = link.socket;
    link.anchorProbe = extra === "probe";
    const start = performance.now();
    if (extra)
      Peer.prototype.requestPage.call(
        { db: relay, stats: { probes: 0 } },
        link,
        anchor,
      );
    else {
      const msg = encode({ kind: "get", loc: relay.locator(anchor) });
      const size = Buffer.alloc(4);
      size.writeUInt32BE(msg.length);
      socket.write(Buffer.concat([size, msg]));
    }
    const us = (performance.now() - start) * 1000;
    const { loc } = JSON.parse(socket.frame.subarray(4));
    assert.equal(loc[0], anchor);
    if (link.anchorProbe) {
      assert.deepEqual(loc, [anchor]);
      assert.equal(link.request.probe, true);
      assert.ok(socket.frame.length < 200);
    } else {
      assert.equal(loc.at(-1), GENESIS.id);
      if (extra) assert.deepEqual(loc, expected[i]);
    }
    assert.ok(loc.length <= 64 && new Set(loc).size === loc.length);
    return { bytes: socket.frame.length, us };
  }
  for (let n = 0; n < 220; n++) {
    const i = n % 2;
    for (const extra of n % 4 < 2 ? [false, true] : [true, false]) {
      const sample = measure(i, extra);
      if (n >= 20) (extra ? sampled : old).push(sample);
    }
    const short = measure(i, "probe");
    if (n >= 20) compact.push(short);
  }
  function summary(rows) {
    const sorted = rows.map((r) => r.us).sort((a, b) => a - b);
    return {
      samples: rows.length,
      bytes: [...new Set(rows.map((r) => r.bytes))],
      medianUs: Math.round(sorted[99]),
      p95Us: Math.round(sorted[189]),
    };
  }
  // At height 544 the older locator doubled the stride one live hash
  // sooner because it counted the side tip toward the first eight entries.
  // The new list has all live entries and 14 extra branch ancestors.
  for (let i = 0; i < old.length; i++)
    assert.equal(sampled[i].bytes - old[i].bytes, 15 * 131);
  // Each upstream formerly repeated 71 blocks. The first pair can
  // repeat, followed by at most three blocks between samples.
  assert.equal(dropped, drop);
  assert.equal(restarted, drop);
  assert.equal(end.stats.refinements, drop ? 3 : 2);
  assert.ok(repeated <= (drop ? 12 : 10));
  assert.ok(repeatedBytes <= (drop ? 4800 : 4000));
  assert.equal(
    delivered - repeated,
    relay.meta(primary.held).height - 320 + 224,
  );
  assert.ok(primary.requests + alternate.requests <= (drop ? 192 : 190));
  assert.ok(primary.probes > 0 && alternate.probes > 0);
  assert.ok(primary.bytes + alternate.bytes <= (drop ? 54800 : 47778));
  assert.deepEqual(relay.audit(), audit);
  console.log(
    JSON.stringify({
      packaged,
      dropped,
      restarted,
      cpus: availableParallelism(),
      delay,
      ms,
      pageTimeouts: end.stats.pageTimeouts,
      errors: end.stats.errors,
      peakKiB: end.resources.peakKiB,
      refinements: end.stats.refinements,
      delivered,
      repeated,
      repeatedBytes,
      probes: [primary.probes, alternate.probes],
      requests: [primary.requests, alternate.requests],
      requestBytes: [primary.bytes, alternate.bytes],
      single: summary(old),
      sampled: summary(sampled),
      compact: summary(compact),
      probeMisses: end.stats.probeMisses,
      independent: true,
    }),
  );
} finally {
  relay?.close();
  seed?.close();
  primary?.stop();
  alternate?.stop();
  await net?.close();
  rmSync(work, { force: true, recursive: true });
}
