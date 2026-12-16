/** Extra checks for interrupted forks and payment ordering. Loopback only. */
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { join } from "node:path";
import { existsSync, readdirSync, statSync } from "node:fs";
import { EventEmitter } from "node:events";
import { Peer, listenFrames } from "../peer.mjs";
import { Ledger } from "../ledger.mjs";
import {
  encode,
  GENESIS,
  header,
  MAX_POOL,
  MAX_TX,
  addr,
  pubkey,
  build,
  payment,
  txid,
  clock,
  SPACING,
  UNIT,
} from "../protocol.mjs";
import {
  checkMovingFork,
  checkReversals,
  checkHeavyFork,
} from "./moving-fork.mjs";
import { cli, cluster, until, run } from "./cluster.mjs";

const A = "a".repeat(64),
  B = "b".repeat(64),
  C = "c".repeat(64);
const startTime = clock() - 300 * SPACING * 3;
function extend(db, h, miner) {
  while (db.head.height < h)
    db.accept(
      build(db.head, miner, [], startTime + db.head.height * SPACING * 3),
    );
}
function seed(net, height) {
  const db = new Ledger(join(net.dir(2), "ledger.sqlite"));
  try {
    extend(db, height, B);
    // Simulate the previous 0.6 schema in this disposable database only.
    db.db.exec("DROP TABLE branch_progress");
    return db.audit();
  } finally {
    db.close();
  }
}
// Stop exactly when the remote has asked for a page after the requested
// checkpoint. No artificial timers control which page gets interrupted.
class PausedSource extends Peer {
  cut = Infinity;
  held = false;
  first = [];
  served = [];
  receive(link, m) {
    if (m.kind === "get") {
      if (!link.observed) {
        this.first.push(m.loc);
        link.observed = true;
      }
      if (this.cut !== Infinity && m.loc[0] === this.db.at(this.cut)) {
        this.held = true;
        return;
      }
      this.served.push(this.db.page(m.loc).base);
    }
    return super.receive(link, m);
  }
}
async function fixture(t, oldHeight, newHeight) {
  const net = await cluster(2);
  const source = new PausedSource(net.dir(1));
  t.after(async () => {
    source.stop();
    await net.close();
  });
  const original = seed(net, oldHeight);
  const payer = generateKeyPairSync("ml-dsa-87").privateKey;
  source.db.accept(build(source.db.head, addr(pubkey(payer)), [], startTime));
  const first = payment(payer, C, 123, 0);
  source.db.accept(build(source.db.head, A, [first], startTime + 3 * SPACING));
  if (newHeight > 64) {
    extend(source.db, 64, A);
    source.db.accept(
      build(
        source.db.head,
        A,
        [payment(payer, C, 456, 1)],
        startTime + 64 * 3 * SPACING,
      ),
    );
  }
  extend(source.db, newHeight, A);
  await source.start();
  const start = () => net.start(2, { smallHeap: true });
  async function interrupt(cut) {
    source.cut = cut;
    source.held = false;
    await start();
    await until(() => source.held, "pause fork at " + cut, 45000);
    const state = await net.status(2);
    assert.equal(state.stats.errors, 0, state.lastError);
    assert.deepEqual(await net.rpc(2, "audit"), original);
    assert.equal((await net.rpc(2, "balance", { address: C })).balance, 0);
    assert.equal(
      (await net.rpc(2, "receipt", { id: txid(first) })).state,
      "unknown",
    );
    await net.stop(2, "SIGKILL");
    await until(() => source.links.size === 0, "peer disconnected");
    return state;
  }
  async function finish() {
    source.cut = Infinity;
    await start();
    const state = await until(
      async () => {
        const s = await net.status(2);
        return s.head.id === source.db.head.id && s;
      },
      "winning branch",
      60000,
    );
    assert.equal(state.stats.errors, 0, state.lastError);
    assert.equal(source.stats.errors, 0, source.lastError);
    assert.deepEqual(await net.rpc(2, "audit"), source.db.audit());
    const file = join(net.tmp, "winning.jsonl");
    run("export", net.dir(2), file);
    const replay = JSON.parse(
      execFileSync(
        "python3",
        [join(import.meta.dirname, "..", "verify.py"), file],
        { encoding: "utf8", timeout: 60000 },
      ),
    );
    assert.equal(replay.hash, state.head.id);
    assert.equal(replay.work, state.head.work);
    assert.equal(replay.supply, state.head.supply);
    assert.equal(replay.transactions, source.db.audit().transactions);
    for (const [a, account] of Object.entries(replay.accounts))
      assert.deepEqual(account, source.db.balance(a));
    if (newHeight > 64) {
      assert.equal(replay.transactions, 2);
      assert.equal(replay.accounts[C].balance, 579);
      assert.equal(
        (await net.rpc(2, "receipt", { id: txid(first) })).state,
        "confirmed",
      );
    } else {
      assert.equal(replay.transactions, 0);
      assert.equal(
        (await net.rpc(2, "receipt", { id: txid(first) })).state,
        "unknown",
      );
    }
    await net.stop(2);
    const db = new Ledger(join(net.dir(2), "ledger.sqlite"));
    try {
      assert.equal(db.branchHint("node1"), undefined);
      assert.equal(
        db.stmt("SELECT COUNT(*) AS n FROM branch_progress").get().n,
        0,
      );
      assert.deepEqual(db.audit(), source.db.audit());
    } finally {
      db.close();
    }
    return state;
  }
  return { net, source, original, interrupt, finish };
}

test("three restarts continue the competing fork as the source grows", async (t) => {
  const { source, original, interrupt, finish } = await fixture(t, 112, 144);
  const samples = [];
  for (const cut of [32, 64, 96]) {
    const s = await interrupt(cut);
    assert.equal(s.head.id, original.head.id);
    assert.equal(s.stats.branchResumes, cut === 32 ? 0 : 1);
    assert.equal(s.stats.received, 32);
    assert.equal(s.stats.pages, 16);
    samples.push(s.resources);
    extend(source.db, source.db.head.height + 2, A);
  }
  const end = await finish();
  assert.equal(end.stats.branchResumes, 1);
  assert.equal(end.stats.received, 54);
  assert.equal(end.stats.detached, 112);
  assert.equal(source.first.length, 4);
  for (const [i, h] of [32, 64, 96].entries())
    assert.equal(source.first[i + 1][0], source.db.at(h));
  assert.equal(source.served.length, 75);
  assert.equal(new Set(source.served).size, 75);
  samples.push(end.resources);
  t.diagnostic(
    JSON.stringify({
      fork: 150,
      detached: 112,
      downloads: source.served.length,
      samples,
    }),
  );
});

test("replaced upstream fork falls back to the live locator and clears the old hint", async (t) => {
  const { net, source, original, interrupt, finish } = await fixture(t, 24, 32);
  await interrupt(12);
  const saved = source.db.at(12);
  const cache = new Ledger(join(net.dir(2), "ledger.sqlite"));
  try {
    assert.equal(cache.branchHint("node1"), saved);
    assert.equal(cache.branchHint("node3"), undefined);
    assert.deepEqual(cache.audit(), original);
  } finally {
    cache.close();
  }
  // Upstream adopts an unrelated stronger fork while the follower is offline.
  const alternate = new Ledger(":memory:");
  try {
    extend(alternate, 38, C);
    for (let n = 1; n <= 38; n++)
      source.db.accept(alternate.row(alternate.at(n)).body);
  } finally {
    alternate.close();
  }
  const end = await finish();
  assert.equal(source.first[1][0], saved);
  assert.equal(source.first[1][1], original.head.id);
  assert.equal(end.stats.branchFallbacks, 1);
  assert.equal(end.stats.branchResumes, 0);
  assert.equal(end.stats.received, 38);
});

test("a predecessor from another peer unblocks a deferred payment without a repeated announcement", async (t) => {
  const net = await cluster(3, "line");
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const sender = addr(pubkey(key));
  const early = payment(key, B, 10, 0),
    later = payment(key, C, 25, 1);
  class SingleNotice extends Peer {
    notices = 0;
    requests = 0;
    announce(link, pool) {
      if (link.ready && !this.notices) {
        this.notices++;
        super.announce(link, [txid(later)]);
      }
    }
    receive(link, m) {
      if (m.kind === "want") this.requests++;
      return super.receive(link, m);
    }
  }
  const left = new SingleNotice(net.dir(1)),
    middle = new Peer(net.dir(2)),
    right = new Peer(net.dir(3));
  t.after(async () => {
    for (const p of [left, middle, right]) p.stop();
    await net.close();
  });
  const first = build(left.db.head, sender);
  for (const p of [left, middle, right]) p.db.accept(first);
  left.db.submit(early);
  left.db.submit(later);
  right.db.submit(early);
  await left.start();
  await middle.start();
  await until(() => middle.stats.nonceGaps === 1, "deferred nonce");
  assert.deepEqual(middle.db.inventory(), []);
  await right.start();
  await until(
    () => middle.db.inventory().length === 2,
    "second link supplied predecessor",
    4500,
  );
  assert.deepEqual(middle.db.inventory(), [txid(early), txid(later)]);
  assert.equal(left.notices, 1);
  assert.equal(left.requests, 2);
  assert.equal(middle.stats.nonceGaps, 1);
  assert.equal(middle.stats.inventoryRetries, 0);
  assert.equal(middle.db.account(sender).spendable, 50 * UNIT - 35);
  assert.equal(middle.stats.errors, 0);
});

function framed(value) {
  const data = encode(value),
    prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(data.length);
  return Buffer.concat([prefix, data]);
}

test("stream decoding survives every byte split, UTF-8 and coalesced frames", () => {
  const messages = [
    { kind: "state", label: "同步" },
    { kind: "get", loc: [] },
    { kind: "page", blocks: [] },
  ];
  const wire = Buffer.concat(messages.map(framed));
  for (let split = 0; split <= wire.length; split++) {
    const stream = new EventEmitter(),
      seen = [],
      lost = [];
    listenFrames(
      stream,
      (m) => seen.push(m),
      assert.fail,
      (n) => lost.push(n),
    );
    stream.emit("data", wire.subarray(0, split));
    stream.emit("data", wire.subarray(split));
    stream.emit("close");
    assert.deepEqual(seen, messages);
    assert.deepEqual(lost, []);
  }
  const stream = new EventEmitter(),
    seen = [],
    lost = [];
  listenFrames(
    stream,
    (m) => seen.push(m),
    assert.fail,
    (n) => lost.push(n),
  );
  const tail = framed({ kind: "page", blocks: [] }).subarray(0, 4);
  for (const byte of Buffer.concat([wire, tail]))
    stream.emit("data", Buffer.of(byte));
  stream.emit("close");
  assert.deepEqual(seen, messages);
  assert.deepEqual(lost, [4]);
});

test("interrupted TLS length and signed page are discarded before a complete retry", async (t) => {
  const net = await cluster(2);
  class CutSource extends Peer {
    cuts = [];
    held = null;
    receive(link, m) {
      if (m.kind !== "get") return super.receive(link, m);
      const { id, height, work } = this.db.head;
      const frame = framed({
        kind: "page",
        ...this.db.page(m.loc),
        head: { id, height, work },
      });
      if (this.cuts.length === 2) {
        this.held = { link, m, size: frame.length };
        return;
      }
      // The second cut includes the entire first block and part of the second.
      const size = this.cuts.length ? Math.floor(frame.length * 0.75) : 2;
      this.cuts.push(size);
      link.socket.end(frame.subarray(0, size));
    }
    resume() {
      super.receive(this.held.link, this.held.m);
    }
  }
  const source = new CutSource(net.dir(1));
  t.after(async () => {
    source.stop();
    await net.close();
  });
  const key = generateKeyPairSync("ml-dsa-87").privateKey,
    payer = addr(pubkey(key));
  const first = build(source.db.head, payer, [], startTime);
  source.db.accept(first);
  const local = new Ledger(join(net.dir(2), "ledger.sqlite"));
  let initial;
  try {
    local.accept(first);
    initial = local.audit();
  } finally {
    local.close();
  }
  for (let n = 0; n < 2; n++) {
    const txs = Array.from({ length: MAX_TX }, (_, j) =>
      payment(key, C, 10, n * MAX_TX + j),
    );
    source.db.accept(
      build(source.db.head, A, txs, startTime + (n + 1) * SPACING),
    );
  }
  await source.start();
  await net.start(2, { smallHeap: true });
  await until(() => source.held, "retry after two partial frames");
  const { stats } = await net.status(2);
  assert.ok(source.held.size > 900000);
  assert.equal(stats.partialFrames, 2);
  assert.equal(stats.partialBytes, source.cuts[0] + source.cuts[1]);
  assert.equal(stats.received, 0);
  assert.equal(stats.pages, 0);
  assert.deepEqual(await net.rpc(2, "audit"), initial);
  assert.equal((await net.rpc(2, "balance", { address: C })).balance, 0);
  source.resume();
  const end = await until(async () => {
    const s = await net.status(2);
    return s.head.id === source.db.head.id && s;
  }, "complete signed page");
  assert.equal(end.stats.reconnects, 2);
  assert.equal(end.stats.partialFrames, 2);
  assert.equal(end.stats.pages, 1);
  assert.equal(end.stats.received, 2);
  assert.equal(end.stats.errors, 0, end.lastError);
  assert.equal(source.stats.errors, 0, source.lastError);
  assert.deepEqual(await net.rpc(2, "audit"), source.db.audit());
  assert.equal((await net.rpc(2, "balance", { address: C })).balance, 640);
  assert.equal((await net.rpc(2, "balance", { address: payer })).nonce, 64);
  t.diagnostic(
    JSON.stringify({
      signedPage: source.held.size,
      cuts: source.cuts,
      discarded: stats.partialBytes,
      resources: end.resources,
    }),
  );
});

test("eight long branch switches preserve a contiguous full queue within the fixture disk budget", async (t) => {
  const net = await cluster(2);
  const peer = new Peer(net.dir(1)),
    db = peer.db;
  t.after(async () => {
    peer.stop();
    await net.close();
  });
  const key = generateKeyPairSync("ml-dsa-87").privateKey,
    payer = addr(pubkey(key));
  db.accept(build(db.head, payer, [], startTime));
  const txs = Array.from({ length: MAX_POOL + 1 }, (_, n) =>
    payment(key, C, 10, n),
  );
  const ids = txs.map(txid);
  const tips = [db.head, db.head],
    switches = [];
  let peakBytes = 0;
  function grow(side, to) {
    while (tips[side].height < to) {
      const parent = tips[side];
      const block = build(
        parent,
        side === 0 ? A : B,
        side === 0 && parent.height === 1 ? [txs[0]] : [],
        startTime + parent.height * SPACING * 3,
      );
      tips[side] = header(block, parent);
      const before = performance.now();
      const result = db.accept(block);
      const ms = +(performance.now() - before).toFixed(2);
      if (result.detached) switches.push({ detached: result.detached, ms });
      peakBytes = Math.max(peakBytes, peer.resources().ledgerBytes);
      assert.ok(peakBytes < 64 * 1024 * 1024, "64 MiB fixture storage budget");
    }
    assert.equal(db.head.id, tips[side].id);
  }
  grow(0, 144);
  for (const tx of txs.slice(1)) assert.ok(db.submit(tx).added);
  assert.deepEqual(db.inventory(), ids.slice(1));
  for (let i = 1; i <= 8; i++) {
    const side = i % 2;
    grow(side, 144 + i);
    assert.equal(switches.length, i);
    assert.equal(switches.at(-1).detached, 142 + i);
    const confirmed = 1 - side;
    assert.equal(db.balance(C).balance, 10 * confirmed);
    assert.equal(db.balance(payer).nonce, confirmed);
    assert.equal(db.receipt(ids[0]).state, confirmed ? "confirmed" : "pending");
    // When nonce 0 returns, nonce 256 no longer fits. Offer it again only
    // after nonce 0 has been confirmed on the other branch.
    if (confirmed) {
      assert.deepEqual(db.inventory(), ids.slice(1, -1));
      assert.ok(db.submit(txs.at(-1)).added);
    } else assert.equal(db.receipt(ids.at(-1)).state, "unknown");
    assert.deepEqual(
      db.inventory(),
      ids.slice(confirmed, confirmed + MAX_POOL),
    );
    assert.deepEqual(
      db.template().txs.map(txid),
      ids.slice(confirmed, confirmed + MAX_TX),
    );
    assert.equal(
      db.account(payer).spendable,
      50 * UNIT - 10 * (MAX_POOL + confirmed),
    );
    assert.equal(db.audit().pending, MAX_POOL);
  }
  const audit = db.audit();
  peer.stop();
  const reopened = new Ledger(join(net.dir(1), "ledger.sqlite"));
  try {
    assert.deepEqual(reopened.audit(), audit);
    assert.deepEqual(reopened.inventory(), ids.slice(1));
  } finally {
    reopened.close();
  }
  t.diagnostic(JSON.stringify({ switches, peakBytes }));
});

test("a joining relay drains one pending announcement after delayed history and forwards it downstream", async (t) => {
  const net = await cluster(3);
  class SlowSource extends Peer {
    notices = 0;
    pages = 0;
    wants = [];
    held = null;
    announce(link, pool) {
      if (!link.ready) return;
      const ids = pool ?? this.db.inventory();
      // One initial tip and exactly one complete inventory during sync.
      if (!this.sentHead) {
        this.sentHead = true;
        return super.announce(link, []);
      }
      if (!this.notices && ids.length === 64) {
        this.notices++;
        super.announce(link, ids);
      }
    }
    respond(link, m) {
      setTimeout(() => {
        if (!this.stopFlag && !link.socket.destroyed) {
          this.pages++;
          super.receive(link, m);
        }
      }, 25);
    }
    receive(link, m) {
      if (m.kind === "get") {
        if (!this.held) {
          this.held = { link, m };
          return;
        }
        return this.respond(link, m);
      }
      if (m.kind === "want") this.wants.push(this.pages);
      super.receive(link, m);
    }
  }
  const source = new SlowSource(net.dir(1));
  t.after(async () => {
    source.stop();
    await net.close();
  });
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  for (const key of keys)
    source.db.accept(
      build(
        source.db.head,
        addr(pubkey(key)),
        [],
        startTime + source.db.head.height * SPACING * 3,
      ),
    );
  extend(source.db, 80, A);
  await source.start();
  await net.start(2, { smallHeap: true });
  await until(() => source.held, "held initial page");
  await net.start(3, { smallHeap: true });
  for (let n = 0; n < 16; n++) {
    const responses = await Promise.all(
      keys.map((key, i) =>
        net.rpc(1, "submit", { tx: payment(key, C, i + 1, n) }),
      ),
    );
    assert.ok(responses.every((r) => r.added));
  }
  await until(() => source.notices === 1, "single inventory");
  assert.equal((await net.status(2)).pending, 0);
  assert.deepEqual(source.wants, []);
  source.respond(source.held.link, source.held.m);
  await net.matched([1, 2, 3], 80, 30000);
  await until(
    async () =>
      (await net.status(2)).pending === 64 &&
      (await net.status(3)).pending === 64,
    "cached inventory after sync",
    6000,
  );
  assert.equal(source.pages, 40);
  assert.equal(source.notices, 1);
  assert.deepEqual(source.wants, [40, 40]);
  const expected = source.db.inventory().sort();
  for (const i of [2, 3]) {
    assert.deepEqual((await net.rpc(i, "pool")).sort(), expected);
    assert.deepEqual(await net.rpc(i, "audit"), source.db.audit());
    const state = await net.status(i);
    assert.equal(state.stats.errors, 0, state.lastError);
    assert.equal(state.stats.reconnects, 0);
  }
  assert.equal(source.stats.errors, 0, source.lastError);
});

test("a dense branch rolls back, yields a fair queue, and replays after restart", async (t) => {
  const net = await cluster(2);
  const file = join(net.dir(1), "ledger.sqlite");
  let db = new Ledger(file);
  t.after(async () => {
    db?.close();
    await net.close();
  });
  const keys = Array.from(
    { length: 2 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  function next(parent, miner, txs = []) {
    return build(parent, miner, txs, startTime + parent.height * 3 * SPACING);
  }
  for (const key of keys) db.accept(next(db.head, addr(pubkey(key))));
  const fork = db.head,
    ids = [];
  for (let n = 0; n < 32; n++) {
    const txs = Array.from({ length: MAX_TX }, (_, j) =>
      payment(keys[j % 2], C, 10, (n * MAX_TX + j) >> 1),
    );
    ids.push(...txs.map(txid));
    db.accept(next(db.head, A, txs));
  }
  const dense = db.head,
    original = db.audit();
  assert.equal(original.transactions, 1024);
  const alternate = keys.map((k) => payment(k, A, 5, 0));
  let side = fork,
    switchMs = 0,
    reads = 0;
  const row = db.row.bind(db);
  db.row = (id) => {
    reads++;
    return row(id);
  };
  for (let n = 0; n < 33; n++) {
    const block = next(side, B, n === 0 ? alternate : []);
    const start = performance.now();
    const result = db.accept(block);
    if (result.detached) {
      assert.equal(result.detached, 32);
      switchMs = performance.now() - start;
    }
    side = header(block, side);
    if (n === 0) {
      assert.equal(
        reads,
        0,
        "a losing child of a live ancestor needs no active block bodies",
      );
      assert.deepEqual(db.audit(), original);
      assert.throws(() => db.accept(next(side, B, [alternate[0]])), /nonce/);
      assert.deepEqual(db.audit(), original);
    }
  }
  assert.equal(db.head.id, side.id);
  assert.equal(db.balance(C).balance, 0);
  assert.equal(db.audit().pending, MAX_POOL);
  const expected = ids.slice(2, 2 + MAX_POOL);
  assert.deepEqual(db.inventory(), expected);
  db.close();
  db = null;
  db = new Ledger(file);
  assert.deepEqual(db.inventory(), expected);
  const saved = db.audit();
  // A candidate with the wrong nonce must roll back a full signed replay.
  assert.throws(() => db.accept(next(dense, A, [alternate[0]])), /nonce/);
  assert.deepEqual(db.audit(), saved);
  assert.deepEqual(db.inventory(), expected);
  let winner = dense,
    replayMs = 0;
  for (let n = 0; n < 2; n++) {
    const b = next(winner, A);
    const start = performance.now();
    const result = db.accept(b);
    if (result.detached) {
      assert.equal(result.detached, 33);
      replayMs = performance.now() - start;
    }
    winner = header(b, winner);
  }
  assert.ok(switchMs > 0 && replayMs > 0);
  assert.equal(db.head.id, winner.id);
  assert.deepEqual(db.inventory(), []);
  assert.equal(db.audit().transactions, 1024);
  assert.equal(db.balance(C).balance, 10240);
  for (const key of keys)
    assert.equal(db.balance(addr(pubkey(key))).nonce, 512);
  for (const tx of alternate)
    assert.equal(db.receipt(txid(tx)).state, "unknown");
  t.diagnostic(
    JSON.stringify({
      dense: 1024,
      switchMs: Math.round(switchMs),
      replayMs: Math.round(replayMs),
    }),
  );
});

function signedBranch(height) {
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const blocks = [];
  let tip = GENESIS;
  for (let i = 0; i < height; i++) {
    const miner = i < 4 ? addr(pubkey(keys[i])) : A;
    // Four consecutive nonces for each sender in every signed block.
    const txs =
      i < 4
        ? []
        : Array.from({ length: 16 }, (_, k) =>
            payment(keys[k % 4], C, 1, (i - 4) * 4 + Math.floor(k / 4)),
          );
    const block = build(tip, miner, txs, startTime + i * 3 * SPACING);
    tip = header(block, tip);
    blocks.push(block);
  }
  return { blocks, pending: payment(keys[0], C, 1, (height - 4) * 4) };
}

test("paired side pages match sequential validation, including a failed second block", (t) => {
  class Measured extends Ledger {
    pivots = 0;
    pivot(parent) {
      this.pivots++;
      return super.pivot(parent);
    }
  }
  const sequential = new Measured(":memory:"),
    paired = new Measured(":memory:");
  t.after(() => {
    sequential.close();
    paired.close();
  });
  const { blocks } = signedBranch(27);
  for (const db of [sequential, paired]) {
    extend(db, 25, B);
    db.pivots = 0;
  }
  const original = paired.audit();
  assert.equal(paired.stageSidePage([blocks[0]]), false);
  let seqMs = 0,
    pairMs = 0;
  for (let i = 0; i < 24; i += 2) {
    const pair = blocks.slice(i, i + 2);
    if (i === 4) {
      const first = header(pair[0], paired.meta(pair[0].prev));
      const wrong = build(first, A, [pair[0].txs[0]], pair[1].time);
      assert.throws(() => paired.stageSidePage([pair[0], wrong]), /nonce/);
      assert.equal(paired.meta(first.id), null);
      assert.deepEqual(paired.audit(), original);
      assert.equal(paired.balance(C).balance, 0);
      assert.equal(paired.pivots, 3);
    }
    let started = performance.now();
    const [a, b] = pair.map((block) => sequential.accept(block));
    seqMs += performance.now() - started;
    assert.equal(b.adopted, false);
    started = performance.now();
    const id = paired.stageSidePage(pair);
    pairMs += performance.now() - started;
    assert.equal(id, b.id);
    assert.equal(paired.stageSidePage(pair), false);
    assert.deepEqual(paired.row(a.id), sequential.row(a.id));
    assert.deepEqual(paired.row(b.id), sequential.row(b.id));
    assert.deepEqual(paired.audit(), original);
  }
  assert.equal(sequential.pivots, 24);
  // The rejected page required one additional reconstruction before rollback.
  assert.equal(paired.pivots, 13);
  t.diagnostic(
    JSON.stringify({
      parentPivots: [sequential.pivots, paired.pivots - 1],
      signedPayments: 320,
      sequentialMs: Math.round(seqMs),
      pairedMs: Math.round(pairMs),
    }),
  );
  assert.equal(paired.stageSidePage(blocks.slice(24, 26)), false);
  for (const b of blocks.slice(24))
    assert.deepEqual(paired.accept(b), sequential.accept(b));
  assert.deepEqual(paired.audit(), sequential.audit());
  assert.equal(paired.balance(C).balance, 368);
  assert.equal(paired.head.height, 27);
});

test("a responsive peer serves a signed fork while another loses a page, then the pending payment returns", async (t) => {
  const net = await cluster(3);
  class Interrupted extends Peer {
    held = false;
    receive(link, m) {
      if (m.kind === "get" && !this.held) {
        this.held = true;
        return;
      }
      return super.receive(link, m);
    }
  }
  class Paced extends Peer {
    receive(link, m) {
      if (m.kind !== "get") return super.receive(link, m);
      setTimeout(() => {
        if (!this.stopFlag && !link.socket.destroyed) super.receive(link, m);
      }, 35);
    }
  }
  const slow = new Interrupted(net.dir(1)),
    healthy = new Paced(net.dir(3));
  t.after(async () => {
    slow.stop();
    healthy.stop();
    await net.close();
  });
  const { blocks, pending } = signedBranch(28);
  for (const block of blocks) {
    slow.db.accept(block);
    healthy.db.accept(block);
  }
  slow.db.submit(pending);
  seed(net, 25);
  await slow.start();
  await net.start(2, { smallHeap: true });
  await until(() => slow.held, "first unanswered history request");
  const started = performance.now();
  await healthy.start();
  const times = [];
  let state;
  do {
    const before = performance.now();
    state = await net.status(2);
    times.push(performance.now() - before);
    assert.equal(state.stats.errors, 0, state.lastError);
    assert.ok(performance.now() - started < 30000, "secondary peer stalled");
    if (state.head.id === healthy.db.head.id) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (true);
  const ms = performance.now() - started;
  assert.equal(
    state.stats.pageTimeouts,
    0,
    "must advance before the lost request times out",
  );
  assert.equal(state.stats.reorgs, 1);
  assert.equal(state.stats.detached, 25);
  assert.equal(state.stats.stagedPairs, 12);
  assert.equal(state.stats.received, 28);
  assert.equal(state.stats.pages, 14);
  assert.equal(state.peers.length, 2);
  assert.equal(state.pending, 0);
  assert.deepEqual(await net.rpc(2, "audit"), healthy.db.audit());
  const end = await until(
    async () => {
      const s = await net.status(2);
      return (
        s.stats.pageTimeouts === 1 &&
        s.pending === 1 &&
        s.peers.length === 2 &&
        s
      );
    },
    "recover lost request and pending inventory",
    30000,
  );
  assert.ok(end.stats.reconnects >= 1);
  assert.equal(end.stats.errors, 0, end.lastError);
  assert.equal(end.head.id, healthy.db.head.id);
  assert.equal(end.stats.received, 28);
  assert.deepEqual(await net.rpc(2, "pool"), [txid(pending)]);
  await until(
    () => healthy.db.inventory()[0] === txid(pending),
    "forward to healthy peer",
  );
  assert.equal(healthy.stats.errors + slow.stats.errors, 0);
  assert.deepEqual(await net.rpc(2, "audit"), slow.db.audit());
  t.diagnostic(
    JSON.stringify({
      pairedPages: state.stats.stagedPairs,
      alternateMs: Math.round(ms),
      statusSamples: times.length,
      maxStatusMs: Math.ceil(Math.max(...times)),
      pageTimeouts: end.stats.pageTimeouts,
      reconnects: end.stats.reconnects,
      peakKiB: end.resources.peakKiB,
      ledgerBytes: end.resources.ledgerBytes,
    }),
  );
});

test("paged exports reject a displaced branch during reads and at final commit", async (t) => {
  const net = await cluster(3, "line");
  const ids = [1, 2, 3],
    old = 128,
    winning = 160;
  const start = (i) => net.start(i, { smallHeap: true });
  // Stop only the disposable reader, while its response is still in the
  // serving peer's command handler. The live peer keeps syncing over TLS.
  class Exporter extends Peer {
    pages = [];
    command(m) {
      const result = super.command(m);
      if (m.cmd === "export-page") {
        this.pages.push(result.length);
        this.onPage?.(m.after + result.length);
      }
      return result;
    }
  }
  const main = new Exporter(net.dir(1)),
    readers = [];
  t.after(async () => {
    for (const r of readers)
      if (r.child.exitCode === null) r.child.kill("SIGKILL");
    await Promise.all(readers.map((r) => r.done));
    main.stop();
    await net.close();
  });
  const reader = (name) => {
    const file = join(net.tmp, name);
    let child;
    const done = new Promise((resolve) => {
      child = execFile(
        process.execPath,
        [cli, "export", net.dir(1), file],
        { timeout: 60000, killSignal: "SIGKILL" },
        (error, stdout, stderr) => resolve({ error, stdout, stderr }),
      );
    });
    const r = { file, done, child };
    readers.push(r);
    return r;
  };
  const keys = ids
    .concat(4)
    .map(() => generateKeyPairSync("ml-dsa-87").privateKey);
  const append = (miner, txs = []) => {
    const db = main.db;
    const result = db.accept(
      build(db.head, miner, txs, startTime + db.head.height * 3 * SPACING),
    );
    main.accepted(result);
    main.broadcast();
  };
  await main.start();
  for (const key of keys) append(addr(pubkey(key)));
  extend(main.db, 16, A);
  await start(2);
  await start(3);
  await net.matched(ids, 16, 45000);
  const witness = join(net.tmp, "common.json");
  run("checkpoint", net.dir(3), witness);
  await net.stop(2, "SIGKILL");
  await net.stop(3);
  extend(main.db, old - 2, A);
  for (let n = 0; n < 16; n++) {
    await Promise.all(
      keys.map((k, i) => net.rpc(1, "submit", { tx: payment(k, C, i + 1, n) })),
    );
  }
  for (let j = 0; j < 2; j++) append(A, main.db.template().txs);
  assert.equal(main.db.audit().transactions, 64);
  const former = main.db.head.id;
  const upstream = new Ledger(join(net.dir(3), "ledger.sqlite"));
  try {
    extend(upstream, winning, B);
  } finally {
    upstream.close();
  }
  await start(3);
  const hold = async (name, height) => {
    let stopped = false;
    const r = reader(name);
    main.onPage = (end) => {
      if (end === height) {
        stopped = r.child.kill("SIGSTOP");
        main.onPage = null;
      }
    };
    await until(
      () => stopped || r.child.exitCode !== null,
      "pause export at " + height,
      15000,
    );
    assert.ok(stopped);
    assert.ok(!existsSync(r.file));
    return r;
  };
  const halfway = await hold("mid.jsonl", 64);
  const last = await hold("last.jsonl", old);
  const started = performance.now();
  await start(2);
  await net.matched(ids, winning, 60000);
  const recoveryMs = Math.round(performance.now() - started);
  assert.notEqual(main.db.at(old), former);
  assert.throws(() => main.db.exportPage(64, old, former), /Chain changed/);
  assert.throws(
    () => main.db.exportPage(old, old, former),
    /Invalid export range/,
  );
  for (const r of [halfway, last]) {
    r.child.kill("SIGCONT");
    const { error, stdout, stderr } = await r.done;
    assert.equal(error?.code, 1, stderr);
    assert.equal(stdout, "");
    assert.match(stderr, /Chain changed during export/);
    assert.ok(!existsSync(r.file));
  }
  assert.ok(!readdirSync(net.tmp).some((f) => f.endsWith(".partial")));
  await until(
    async () =>
      (await Promise.all(ids.map(net.status))).every((s) => s.pending === 64),
    "all detached transfers",
    60000,
  );
  await net.mine(3, B);
  await net.matched(ids, winning + 1, 45000);
  await net.mine(3, B);
  await net.matched(ids, winning + 2, 45000);
  const tip = join(net.tmp, "tip.json");
  const point = run("checkpoint", net.dir(2), tip);
  // Appending a block leaves the chosen prefix valid.
  main.pages = [];
  main.onPage = () => {
    main.onPage = null;
    append(A);
  };
  const retry = reader("mid.jsonl");
  const result = await retry.done;
  assert.ifError(result.error);
  assert.deepEqual(JSON.parse(result.stdout), {
    height: point.height,
    hash: point.hash,
  });
  const states = await net.matched(ids, winning + 3, 45000);
  assert.equal(statSync(retry.file).mode & 0o777, 0o600);
  assert.ok(main.pages.every((n) => n > 0 && n <= 64));
  assert.equal(
    main.pages.reduce((a, b) => a + b, 0),
    point.height,
  );
  assert.ok(main.pages.length <= 4);
  const replay = JSON.parse(
    execFileSync(
      "python3",
      [
        join(import.meta.dirname, "..", "verify.py"),
        retry.file,
        "--checkpoint",
        witness,
        "--tip",
        tip,
      ],
      { timeout: 30000, encoding: "utf8" },
    ),
  );
  assert.deepEqual(replay.checkedHeights, [16, 162]);
  assert.equal(replay.transactions, 64);
  assert.equal(replay.accounts[C].balance, 160);
  for (const k of keys)
    assert.equal(replay.accounts[addr(pubkey(k))].nonce, 16);
  for (const i of [2, 3])
    assert.deepEqual(await net.rpc(i, "audit"), main.db.audit());
  t.diagnostic(
    JSON.stringify({
      old,
      winning,
      recoveryMs,
      exportPages: main.pages,
      final: states[0].head.height,
      peakKiB: states.map((s) => s.resources.peakKiB),
    }),
  );
});

test("restored relay reuses a signed prefix after the upstream replaces the end of a staged fork", async (t) => {
  const net = await cluster(3, "line");
  let source, relay;
  t.after(async () => {
    relay?.stop();
    source?.stop();
    await net.close();
  });
  const fs = (await import("node:fs")).default;
  const { syncBuiltinESMExports } = await import("node:module");
  const dir = net.dir(2),
    file = join(dir, "ledger.sqlite");
  source = new PausedSource(net.dir(1));
  relay = new Peer(dir);
  extend(relay.db, 112, B);
  relay.db.backup(join(net.dir(3), "ledger.sqlite"));
  const old = relay.db.audit();
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = keys.map((k) => addr(pubkey(k)));
  const txs = Array.from({ length: 8 }, (_, n) =>
    keys.map((k, j) => payment(k, C, j + 1, n)),
  ).flat();
  const db = source.db;
  for (let i = 0; i < 4; i++)
    db.accept(build(db.head, miners[i], [], startTime + i * 3 * SPACING));
  extend(db, 63, A);
  db.accept(build(db.head, A, txs, startTime + 63 * 3 * SPACING));
  const common = db.head;
  extend(db, 144, A);
  source.cut = 96;
  const saved = db.at(96);
  await source.start();
  await relay.start();
  await until(() => source.held, "pause after 96 competing blocks", 45000);
  assert.equal(relay.db.branchHint("node1"), saved);
  assert.deepEqual(relay.db.audit(), old);
  assert.equal(relay.db.balance(C).balance, 0);

  // Two real verification workers. Simulate a competing disk allocation
  // only at the source's final space check, without filling the host.
  assert.equal(statSync(dir).dev, statSync(net.dir(1)).dev);
  const real = fs.statfsSync;
  let checks = 0;
  const probe = t.mock.method(fs, "statfsSync", (path, options) => {
    const info = real(path, options);
    if (path === net.dir(1) && ++checks === 2) return { ...info, bavail: 0n };
    return info;
  });
  syncBuiltinESMExports();
  let copy;
  try {
    const tasks = [
      source.command({ cmd: "backup" }),
      relay.command({ cmd: "backup" }),
    ];
    assert.ok(source.backupWorker && relay.backupWorker);
    const [a, b] = await Promise.allSettled(tasks);
    assert.equal(a.status, "rejected");
    assert.match(a.reason.message, /Insufficient disk space/);
    assert.equal(b.status, "fulfilled", b.reason?.message);
    copy = b.value;
  } finally {
    probe.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(source.command({ cmd: "backup-space" }).stages, 0);
  assert.ok(!readdirSync(net.dir(1)).some((n) => n.startsWith("backup-")));
  const retry = await source.command({ cmd: "backup" });
  assert.equal(retry.hash, db.head.id);
  assert.equal(copy.hash, old.head.id);
  relay.stop();
  await until(() => source.links.size === 0, "relay stopped");
  // Move only the closed disposable fixture aside. Restore with an empty target.
  fs.renameSync(file, join(net.tmp, "original.sqlite"));
  assert.deepEqual(run("restore", dir, join(dir, copy.name), copy.sha256), old);
  let parent = common;
  for (let h = 65; h <= 150; h++) {
    const block = build(parent, B, [], startTime + (h - 1) * 3 * SPACING);
    parent = db.meta(db.accept(block).id);
  }
  assert.equal(db.head.id, parent.id);
  assert.equal(db.at(64), common.id);
  assert.notEqual(db.at(96), saved);
  source.cut = Infinity;
  source.served.length = 0;
  const started = performance.now();
  await net.start(2, { smallHeap: true });
  await net.start(3, { smallHeap: true });
  const states = await net.matched([1, 2, 3], 150, 60000);
  const elapsedMs = Math.round(performance.now() - started);
  const loc = source.first[1];
  assert.equal(loc[0], saved);
  assert.equal(loc.at(-1), GENESIS.id);
  assert.ok(loc.length <= 64);
  assert.equal(new Set(loc).size, loc.length);
  t.diagnostic(
    JSON.stringify({
      firstBase: db.meta(source.served[0]).height,
      pages: source.served.length,
      elapsedMs,
      peakKiB: states.map((s) => s.resources.peakKiB),
    }),
  );
  assert.equal(source.served[0], common.id);
  assert.equal(source.served.length, 43);
  assert.equal(states[1].stats.branchFallbacks, 1);
  assert.equal(states[1].stats.received, 86);
  assert.equal(states[1].stats.detached, 112);
  for (const s of states) assert.equal(s.stats.errors, 0);
  for (const i of [2, 3])
    assert.deepEqual(await net.rpc(i, "audit"), db.audit());
  const tip = join(net.tmp, "checkpoint.json"),
    history = join(net.tmp, "replay.jsonl");
  run("checkpoint", net.dir(2), tip);
  run("export", net.dir(3), history);
  const replay = JSON.parse(
    execFileSync(
      "python3",
      [join(import.meta.dirname, "..", "verify.py"), history, "--tip", tip],
      { timeout: 60000, encoding: "utf8" },
    ),
  );
  assert.equal(replay.hash, db.head.id);
  assert.equal(replay.transactions, 32);
  assert.equal(replay.accounts[C].balance, 80);
  for (const miner of miners) assert.equal(replay.accounts[miner].nonce, 8);
});

test("reconnect samples at most 128 parents and keeps the live fallback order", (t) => {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  extend(db, 160, A);
  const live = db.locator();
  const branch = new Map();
  let parent = db.meta(db.at(8));
  for (let h = 9; h <= 140; h++) {
    const block = build(parent, B, [], startTime + (h - 1) * 3 * SPACING);
    parent = db.meta(db.accept(block).id);
    branch.set(h, parent.id);
  }
  // An old common point must not preempt a closer match on the live chain.
  const short = db.resumeLocator(branch.get(12));
  assert.deepEqual(short, [
    branch.get(12),
    live[0],
    branch.get(11),
    branch.get(10),
    branch.get(9),
    ...live.slice(1),
  ]);
  const long = db.resumeLocator(branch.get(140));
  assert.ok(long.includes(branch.get(12)));
  assert.ok(!long.includes(branch.get(11)));
  assert.equal(long.length, live.length + 15);
  assert.deepEqual(
    long.filter((id) => live.includes(id)),
    live,
  );
  assert.equal(long.at(-1), GENESIS.id);
  assert.equal(db.head.id, live[0]);
});

test("a live competing download offers the same bounded anchors after two source changes", (t) => {
  const relay = new Ledger(":memory:"),
    upstream = new Ledger(":memory:");
  t.after(() => {
    relay.close();
    upstream.close();
  });
  extend(relay, 112, B);
  extend(upstream, 132, A);
  let frame;
  const link = {
    name: "node1",
    socket: {
      write: (b) => {
        frame = JSON.parse(b.subarray(4));
      },
    },
  };
  const get = (start) => {
    Peer.prototype.requestPage.call({ db: relay }, link, start);
    assert.equal(frame.kind, "get");
    assert.deepEqual(frame.loc, link.request.loc);
    assert.equal(link.request.hint, undefined);
    assert.ok(frame.loc.length <= 64);
    assert.equal(frame.loc.at(-1), GENESIS.id);
    return frame.loc;
  };
  assert.deepEqual(get(relay.head.id), relay.locator());
  let downloaded = 0;
  for (const [cut, fork, end, miner] of [
    [96, 64, 144, C],
    [104, 88, 156, B],
  ]) {
    while (downloaded < cut) {
      const id = upstream.at(++downloaded);
      relay.accept(upstream.row(id).body);
    }
    const start = upstream.at(cut);
    relay.rememberPage(link.name, start);
    const loc = get(start);
    assert.equal(loc[0], start);
    assert.equal(loc[1], relay.head.id);
    let parent = upstream.meta(upstream.at(fork));
    for (let i = fork + 1; i <= end; i++) {
      const b = build(parent, miner, [], startTime + (i - 1) * 3 * SPACING);
      parent = upstream.meta(upstream.accept(b).id);
    }
    assert.equal(upstream.page(loc).base, upstream.at(fork));
    downloaded = fork;
  }
  assert.equal(relay.head.height, 112);
});

test("negotiated anchor probes fall back once and never replace the reconnect locator", (t) => {
  const db = new Ledger(":memory:"),
    remote = new Ledger(":memory:");
  t.after(() => {
    db.close();
    remote.close();
  });
  extend(db, 40, A);
  extend(remote, 48, B);
  for (let n = 1; n <= 24; n++) db.accept(remote.row(remote.at(n)).body);
  const anchor = remote.at(24),
    full = db.resumeLocator(anchor);
  db.rememberPage("node1", anchor);
  const frames = [];
  const link = {
    name: "node1",
    ready: true,
    socket: { write: (b) => frames.push(JSON.parse(b.subarray(4))) },
  };
  const relay = Object.assign(Object.create(Peer.prototype), {
    db,
    stats: { probeMisses: 0, probes: 0 },
  });
  const source = Object.assign(Object.create(Peer.prototype), { db: remote });
  const get = (start) => {
    relay.requestPage(link, start);
    const msg = frames.shift();
    assert.deepEqual(msg.loc, link.request.loc);
    return msg;
  };
  // A peer without the capability still gets the original full locator.
  assert.deepEqual(get(anchor), { kind: "get", loc: full });
  link.anchorProbe = true;
  assert.deepEqual(get(), { kind: "get", loc: full });
  assert.deepEqual(get(db.head.id), {
    kind: "get",
    loc: [db.head.id],
    probe: true,
  });
  const probe = get(anchor);
  assert.deepEqual(probe, { kind: "get", loc: [anchor], probe: true });
  assert.ok(encode(probe).length < 200);
  source.receive(link, probe);
  const page = frames.shift();
  assert.equal(page.base, anchor);
  assert.equal(page.blocks.length, 2);
  assert.throws(
    () => relay.receive(link, { kind: "miss", anchor: A }),
    /unexpected miss/,
  );
  const other = new Ledger(":memory:");
  t.after(() => other.close());
  extend(other, 50, C);
  source.db = other;
  assert.throws(() => other.page([anchor]), /no common block/);
  source.receive(link, probe);
  const miss = frames.shift();
  assert.deepEqual(miss, { kind: "miss", anchor });
  relay.receive(link, miss);
  assert.deepEqual(frames.shift(), { kind: "get", loc: full });
  assert.throws(() => relay.receive(link, miss), /unexpected miss/);
  assert.equal(relay.stats.probeMisses, 1);
  assert.equal(db.head.height, 40);
  assert.equal(db.branchHint("node1"), anchor);
  assert.equal(frames.length, 0);
});

test("initial duplicate page narrows a wide live gap with bounded samples and older fallbacks", (t) => {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  extend(db, 264, A);
  const old = db.locator(),
    base = db.at(1),
    anchor = db.at(3);
  assert.deepEqual(old.slice(-3), [db.at(129), base, GENESIS.id]);
  const side = db.accept(
    build(db.meta(db.at(128)), B, [], startTime + 128 * SPACING * 3),
  ).id;
  const before = db.audit();
  const loc = db.refineLocator(old, base, anchor);
  assert.equal(loc.length, 34);
  assert.deepEqual(loc.slice(-3), [anchor, base, GENESIS.id]);
  assert.equal(new Set(loc).size, loc.length);
  const covered = db.refineLocator(old, base, anchor, true);
  assert.equal(covered.length, 64);
  assert.deepEqual(
    covered.filter((id) => loc.includes(id)),
    loc,
  );
  const expanded = covered.map((id) => db.meta(id).height);
  assert.equal(expanded[0], 264);
  assert.equal(expanded.at(-1), 0);
  for (let i = 1; i < expanded.length; i++) {
    const gap = expanded[i - 1] - expanded[i];
    assert.ok(gap >= 1 && gap <= 9);
  }
  assert.equal(
    db.refineLocator([db.at(129), base, side, GENESIS.id], base, anchor, true),
    null,
  );
  const heights = loc.map((id) => db.meta(id).height);
  for (let fork = 3; fork < 129; fork++) {
    const selected = heights.find((h) => h <= fork);
    assert.ok(selected >= fork - 3 && selected >= 3);
  }
  assert.equal(db.refineLocator(old, db.at(263), db.at(264)), null);
  assert.equal(db.refineLocator(old, base, db.at(129)), null);
  const stale = [...old];
  stale[stale.length - 3] = side;
  assert.equal(db.refineLocator(stale, base, anchor), null);
  const dense = Array.from({ length: 64 }, (_, i) =>
    db.at(i === 0 ? 264 : 63 - i),
  );
  assert.equal(db.refineLocator(dense, db.at(62), db.at(64)), null);
  assert.deepEqual(db.audit(), before);
});

test(
  "fork moves above, below or through the initial match during refinement",
  checkMovingFork,
);

test(
  "two upstream reversals and an abrupt stop during correction",
  checkReversals,
);

test(
  "signed blocks at skipped fork heights use spare lookup slots",
  checkHeavyFork,
);
