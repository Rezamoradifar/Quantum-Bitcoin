import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { statSync, readFileSync, writeFileSync } from "node:fs";
import { addr, pubkey, payment, txid, UNIT } from "../protocol.mjs";
import { cluster, until, run } from "./cluster.mjs";
const key = generateKeyPairSync("ml-dsa-87").privateKey,
  A = addr(pubkey(key)),
  B = "b".repeat(64),
  C = "c".repeat(64);
const all = [1, 2, 3];
test("three OS processes discover authorized peers and use TLS 1.3", async (t) => {
  const net = await cluster(3, "discovery");
  t.after(net.close);
  for (const i of all) await net.start(i);
  const ready = await until(async () => {
    const states = await Promise.all(all.map(net.status));
    return (
      states.every(
        (s) =>
          s.peers.length === 2 && s.peers.every((p) => p.tls === "TLSv1.3"),
      ) && states
    );
  }, "peer discovery");
  assert.ok(ready.some((s) => s.stats.discovered > 0));
  await net.mine(2, A);
  await net.matched(all, 1);
  await net.stop(2, "SIGKILL");
  await net.mine(3, B);
  await net.matched([1, 3], 2);
  await net.start(2);
  await net.matched(all, 2);
});
test("multi-hop relay, pending recovery, partition, two-way synchronization and reorg", async (t) => {
  const net = await cluster();
  t.after(net.close);
  const { start, stop, rpc, status, mine, matched, dir } = net;
  for (const i of all) await start(i);
  const r = run("mine", dir(1), A);
  assert.ok(r.adopted);
  const first = await matched(all, 1);
  assert.deepEqual(
    first.map((s) => s.peers.length),
    [1, 2, 1],
  );
  assert.equal(first[0].peers[0].id, "node2");
  const x = payment(key, B, UNIT, 0),
    id = txid(x);
  assert.equal((await rpc(1, "submit", { tx: x })).id, id);
  await until(
    async () => (await rpc(3, "receipt", { id })).state === "pending",
    "multi-hop gossip",
  );
  await stop(2, "SIGKILL");
  await start(2);
  assert.equal((await rpc(2, "receipt", { id })).state, "pending");
  await mine(3, C);
  await matched(all, 2);
  assert.equal((await rpc(1, "receipt", { id })).state, "confirmed");
  await stop(2, "SIGKILL");
  await until(
    async () =>
      (await status(1)).peers.length === 0 &&
      (await status(3)).peers.length === 0,
    "partition",
  );
  const y = payment(key, B, 777, 1),
    yid = txid(y);
  await rpc(1, "submit", { tx: y });
  for (let i = 0; i < 5; i++) await mine(1, A);
  for (let i = 0; i < 9; i++) await mine(3, C);
  assert.equal((await status(1)).head.height, 7);
  const stronger = (await status(3)).head;
  assert.equal((await rpc(1, "receipt", { id: yid })).state, "confirmed");
  await start(2);
  const synced = await matched(all, 11);
  assert.equal(synced[0].head.id, stronger.id);
  assert.ok(synced[0].stats.detached >= 5);
  assert.ok(synced[0].stats.pages >= 5);
  await until(
    async () => (await rpc(3, "receipt", { id: yid })).state === "pending",
    "detached payment gossip",
  );
  assert.equal((await rpc(1, "balance", { address: B })).balance, UNIT);
  await mine(3, C);
  await matched(all, 12);
  const ledgers = await Promise.all(all.map((i) => rpc(i, "audit")));
  for (const derived of ledgers) assert.deepEqual(derived, ledgers[0]);
  assert.equal(ledgers[0].transactions, 2);
  assert.equal(ledgers[0].pending, 0);
  assert.equal(run("balance", dir(1), B).balance, UNIT + 777);
  const snap = run("backup", dir(3));
  assert.deepEqual(run("check-backup", join(dir(3), snap.name)), ledgers[0]);
  await stop(1, "SIGKILL");
  await start(1);
  assert.deepEqual(await rpc(1, "audit"), ledgers[0]);
});
test("full pages, late join, CLI chain export and separate Python verification", async (t) => {
  const net = await cluster(2);
  t.after(net.close);
  await net.start(1);
  await net.mine(1, A);
  for (let n = 0; n < 65; n++)
    await net.rpc(1, "submit", { tx: payment(key, B, 10, n) });
  await net.start(2);
  await net.matched([1, 2], 1);
  await until(
    async () => (await net.status(2)).pending === 65,
    "inventory batches",
  );
  await net.stop(2);
  for (let i = 0; i < 3; i++) await net.mine(1, C);
  await net.start(2);
  const states = await net.matched([1, 2], 4);
  assert.equal(states[1].pending, 0);
  assert.ok(states[1].stats.pages >= 2);
  assert.equal(states[1].stats.errors, 0);
  const file = join(net.tmp, "chain.jsonl"),
    ex = run("export", net.dir(2), file);
  assert.equal(ex.hash, states[0].head.id);
  assert.ok(statSync(file).size > 900000);
  const result = JSON.parse(
    execFileSync(
      "python3",
      [join(import.meta.dirname, "..", "verify.py"), file],
      { encoding: "utf8", timeout: 60000 },
    ),
  );
  assert.equal(result.hash, ex.hash);
  assert.equal(result.transactions, 65);
  assert.equal(result.supply, 200 * UNIT);
  assert.equal(result.accounts[B].balance, 650);
});

test("real terminal creates an encrypted test wallet and sends a payment without echo", async (t) => {
  const net = await cluster(2);
  t.after(net.close);
  await net.start(1);
  await net.start(2);
  const path = join(net.tmp, "wallet.qwallet");
  const { sender, tx } = JSON.parse(
    execFileSync(
      "python3",
      [
        join(import.meta.dirname, "terminal.py"),
        process.execPath,
        join(import.meta.dirname, "..", "qbx6.mjs"),
        net.dir(1),
        path,
      ],
      { encoding: "utf8", timeout: 35000 },
    ),
  );
  await until(
    async () => (await net.rpc(2, "receipt", { id: tx })).state === "pending",
    "wallet relay",
  );
  run("mine", net.dir(2), C);
  await net.matched([1, 2], 2);
  assert.equal(run("balance", net.dir(1), "a".repeat(64)).balance, 125000001);
  assert.equal(
    run("balance", net.dir(2), sender).balance,
    50 * UNIT - 125000001,
  );
  assert.equal(run("receipt", net.dir(1), tx).confirmations, 1);
});

test("verified backup restores into a fresh node without replacing existing state", async (t) => {
  const net = await cluster(2);
  t.after(net.close);
  await net.start(1);
  await net.mine(1, A);
  await net.rpc(1, "submit", { tx: payment(key, B, 29, 0) });
  const snap = run("backup", net.dir(1)),
    file = join(net.dir(1), snap.name);
  const before = await net.rpc(1, "audit");
  assert.deepEqual(run("restore", net.dir(2), file), before);
  assert.throws(
    () => run("restore", net.dir(2), file),
    /destination must be empty/,
  );
  await net.start(2);
  assert.deepEqual(await net.rpc(2, "audit"), before);
  await net.mine(2, B);
  await net.matched([1, 2], 2);
  assert.equal((await net.rpc(1, "audit")).transactions, 1);
});

test("five nodes converge after concurrent proposals and two rounds of rolling restarts", async (t) => {
  const net = await cluster(5, "discovery");
  t.after(net.close);
  const ids = [1, 2, 3, 4, 5];
  await Promise.all(ids.map(net.start));
  const full = () =>
    until(
      async () =>
        (await Promise.all(ids.map(net.status))).every(
          (x) => x.peers.length === 4,
        ),
      "five node mesh",
      30000,
    );
  await full();
  await net.mine(2, A);
  await net.matched(ids, 1);
  const tx = payment(key, B, 500, 0);
  await net.rpc(5, "submit", { tx });
  await until(
    async () =>
      (await Promise.all(ids.map(net.status))).every((s) => s.pending === 1),
    "payment across mesh",
  );
  const templates = await Promise.all(
    [1, 5].map((i) => net.rpc(i, "template")),
  );
  const { build } = await import("../protocol.mjs");
  const blocks = templates.map(({ parent, txs }, i) =>
    build(parent, [B, C][i], txs),
  );
  const mined = await Promise.allSettled(
    blocks.map((block, i) => net.rpc([1, 5][i], "publish", { block })),
  );
  assert.ok(mined.some((r) => r.status === "fulfilled"));
  await net.matched(ids, 2);
  let height = 2;
  for (const i of [1, 5]) {
    await net.stop(i, "SIGKILL");
    await net.mine(3, B);
    height++;
    await net.matched(
      ids.filter((k) => k !== i),
      height,
    );
    await net.start(i);
    await full();
    await net.matched(ids, height);
  }
  for (const i of ids) {
    const receipt = await net.rpc(i, "receipt", { id: txid(tx) });
    assert.equal(receipt.confirmations, 3);
    assert.equal((await net.rpc(i, "audit")).transactions, 1);
  }
});

test("burst inventory has a bounded batch and block publication supersedes it", async (t) => {
  const { Peer } = await import("../peer.mjs");
  const net = await cluster(2);
  t.after(net.close);
  const peer = new Peer(net.dir(1));
  try {
    peer.command({
      cmd: "publish",
      block: (await import("../protocol.mjs")).build(peer.db.head, A),
    });
    const submit = (nonce) =>
      peer.command({ cmd: "submit", tx: payment(key, B, 1, nonce) });
    for (let i = 0; i < 8; i++) submit(i);
    assert.equal(peer.stats.inventoryMerged, 7);
    await until(() => peer.stats.inventoryBatches === 1, "inventory timer");
    submit(8);
    const { parent, txs } = peer.db.template();
    const { build } = await import("../protocol.mjs");
    peer.command({ cmd: "publish", block: build(parent, C, txs) });
    assert.equal(peer.inventoryTimer, null);
    assert.equal(peer.db.audit().transactions, 9);
  } finally {
    peer.stop();
  }
});

test("four concurrent senders recover through a delayed relay and an offline relay", async (t) => {
  const net = await cluster();
  t.after(net.close);
  for (const i of all) await net.start(i);
  const senders = Array.from({ length: 4 }, (_, i) => {
    const sk = generateKeyPairSync("ml-dsa-87").privateKey;
    return {
      sk,
      address: addr(pubkey(sk)),
      peer: i % 2 ? 3 : 1,
      amount: i + 1,
    };
  });
  for (const sender of senders) await net.mine(2, sender.address);
  await net.matched(all, 4);
  const receipts = [];
  async function burst(first, last) {
    for (let nonce = first; nonce < last; nonce++) {
      const batch = await Promise.all(
        senders.map(({ peer, sk, amount }) =>
          net.rpc(peer, "submit", { tx: payment(sk, B, amount, nonce) }),
        ),
      );
      for (const r of batch) {
        assert.ok(r.added);
        receipts.push(r.id);
      }
    }
  }
  async function samePool() {
    const expected = [...receipts].sort();
    await until(async () => {
      const pools = await Promise.all(all.map((i) => net.rpc(i, "pool")));
      return pools.every(
        (ids) =>
          ids.length === expected.length &&
          ids.sort().every((id, i) => id === expected[i]),
      );
    }, "same pending IDs across three nodes");
  }
  await net.paused(2, async () => {
    await burst(0, 5);
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const i of [1, 3]) assert.equal((await net.status(i)).pending, 10);
  });
  await samePool();
  await net.stop(2, "SIGKILL");
  await burst(5, 12);
  await net.start(2);
  await samePool();
  assert.equal(new Set(receipts).size, 48);
  await net.mine(1, C);
  await net.matched(all, 5);
  await net.mine(3, C);
  await net.matched(all, 6);
  for (const i of all) {
    const state = await net.rpc(i, "audit");
    assert.equal(state.transactions, 48);
    assert.equal(state.pending, 0);
    assert.equal((await net.rpc(i, "balance", { address: B })).balance, 120);
    for (const sender of senders) {
      const account = await net.rpc(i, "balance", { address: sender.address });
      assert.equal(account.nonce, 12);
      assert.equal(account.balance, 50 * UNIT - 12 * sender.amount);
    }
    assert.equal((await net.status(i)).stats.errors, 0);
  }
});

test("report identifies disconnected peers and a restarted follower recovers 256 blocks", async (t) => {
  const net = await cluster(3, "line");
  t.after(net.close);
  const { Ledger } = await import("../ledger.mjs");
  const { build, clock, SPACING } = await import("../protocol.mjs");
  const db = new Ledger(join(net.dir(1), "ledger.sqlite"));
  try {
    const start = clock() - 260 * SPACING;
    for (let i = 0; i < 256; i++)
      db.accept(build(db.head, A, [], start + i * SPACING));
  } finally {
    db.close();
  }
  await net.start(1);
  await net.start(3);
  const report = () => run("report", join(net.tmp, "nodes"));
  const first = report();
  assert.equal(first.network, "QBX-devnet-v6");
  assert.deepEqual(
    first.nodes.map((n) => n.height),
    [256, undefined, 0],
  );
  assert.deepEqual(first.nodes[1], { name: "node2", online: false });
  assert.doesNotMatch(
    JSON.stringify(first),
    /127\.0\.0\.1|BEGIN |pem|lastError|control|sqlite|config/,
  );
  await net.start(2);
  await until(
    async () => (await net.status(3)).head.height > 0,
    "follower begins",
  );
  await net.stop(3, "SIGKILL");
  await net.matched([1, 2], 256, 45000);
  await net.start(3);
  await net.matched(all, 256, 45000);
  const sample = report();
  assert.equal(new Set(sample.nodes.map((n) => n.hash)).size, 1);
  for (const n of sample.nodes) {
    assert.equal(n.height, 256);
    assert.ok(n.online && n.rss > 0 && n.peakKiB > 0 && n.ledgerBytes > 0);
    assert.ok(!n.peers.includes(n.name));
    assert.deepEqual(
      Object.keys(n).sort(),
      "errors hash height ledgerBytes name online peakKiB peers pending reconnects rss uptime".split(
        " ",
      ),
    );
  }
  assert.deepEqual(await net.rpc(3, "audit"), await net.rpc(1, "audit"));
  t.diagnostic(
    JSON.stringify({
      history: 256,
      samples: sample.nodes.map((n) => [n.name, n.peakKiB, n.ledgerBytes]),
    }),
  );
});

test("partial inventory reply recovers the first nonce and deferred payment without a new block", async (t) => {
  const { Peer } = await import("../peer.mjs");
  const { build } = await import("../protocol.mjs");
  const net = await cluster(2);
  class Partial extends Peer {
    batches = [];
    receive(link, m) {
      if (m.kind === "want") {
        this.batches.push(m.ids);
        if (this.batches.length === 1)
          return super.receive(link, { ...m, ids: m.ids.slice(1) });
      }
      return super.receive(link, m);
    }
  }
  const main = new Partial(net.dir(1)),
    follower = new Peer(net.dir(2));
  t.after(async () => {
    main.stop();
    follower.stop();
    await net.close();
  });
  main.command({ cmd: "publish", block: build(main.db.head, A) });
  const ids = [0, 1].map(
    (n) => main.command({ cmd: "submit", tx: payment(key, B, 10, n) }).id,
  );
  await main.start();
  await follower.start();
  await until(
    () => follower.db.inventory().length === 2,
    "recovered predecessor",
  );
  assert.deepEqual(follower.db.inventory(), ids);
  assert.deepEqual(main.batches, [ids, [ids[0]], [ids[1]]]);
  assert.equal(follower.stats.nonceGaps, 1);
  assert.equal(follower.stats.inventoryRetries, 1);
  assert.equal(follower.stats.errors, 0);
  assert.equal(follower.db.head.height, 1);
  assert.equal(follower.db.account(A).spendable, 50 * UNIT - 20);
});
test("empty responses stop after three retries and a withheld response reconnects once", async (t) => {
  const { Peer } = await import("../peer.mjs");
  const { build } = await import("../protocol.mjs");
  const net = await cluster(2);
  class Delayed extends Peer {
    mode = "empty";
    requests = 0;
    receive(link, m) {
      if (m.kind === "want") {
        this.requests++;
        if (this.mode === "empty")
          return super.receive(link, { ...m, ids: [] });
        if (this.mode === "pause") {
          this.mode = "ready";
          return;
        }
      }
      return super.receive(link, m);
    }
  }
  const leader = new Delayed(net.dir(1)),
    follower = new Peer(net.dir(2));
  t.after(async () => {
    leader.stop();
    follower.stop();
    await net.close();
  });
  leader.command({ cmd: "publish", block: build(leader.db.head, A) });
  const first = leader.command({ cmd: "submit", tx: payment(key, B, 25, 0) });
  await leader.start();
  await follower.start();
  await until(
    () => follower.stats.inventoryExhausted === 1,
    "bounded inventory retries",
  );
  for (let i = 0; i < 5; i++) leader.broadcast();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(leader.requests, 4);
  assert.equal(follower.stats.inventoryRetries, 3);
  assert.equal(follower.db.inventory().length, 0);
  leader.mode = "pause";
  const { parent, txs } = leader.db.template();
  leader.command({ cmd: "publish", block: build(parent, C, txs) });
  await until(() => follower.db.head.height === 2, "new tip");
  const second = leader.command({ cmd: "submit", tx: payment(key, C, 11, 1) });
  await until(
    () => follower.db.inventory().includes(second.id),
    "timeout and reconnect",
    30000,
  );
  assert.equal(follower.stats.inventoryTimeouts, 1);
  assert.equal(follower.stats.reconnects, 1);
  assert.equal(follower.stats.errors, 0);
  assert.equal(follower.db.receipt(first.id).state, "confirmed");
  assert.deepEqual(follower.db.inventory(), [second.id]);
  assert.equal(leader.requests, 6);
});

test("interrupted 1024-block relay resumes from durable history with small V8 heaps", async (t) => {
  const { Peer } = await import("../peer.mjs");
  const { build, clock, SPACING } = await import("../protocol.mjs");
  const net = await cluster(3, "line");
  // Hold a single page at a known boundary. This makes the interruption
  // deterministic even on machines where a complete sync takes only seconds.
  const height = 1024,
    cut = 256;
  class Source extends Peer {
    hold = true;
    receive(link, m) {
      if (this.hold && m.kind === "get" && m.loc[0] === this.db.at(cut)) return;
      return super.receive(link, m);
    }
  }
  const main = new Source(net.dir(1));
  t.after(async () => {
    main.stop();
    await net.close();
  });
  const senders = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = senders.map((k) => addr(pubkey(k)));
  const interval = SPACING * 3,
    t0 = clock() - height * interval;
  for (let i = 1; i <= height; i++) {
    const j = i / 8 - 1;
    const txs =
      i % 8 === 0 ? [payment(senders[j % 4], B, 10, Math.floor(j / 4))] : [];
    main.db.accept(
      build(main.db.head, miners[(i - 1) % 4], txs, t0 + i * interval),
    );
  }
  const target = main.db.audit();
  assert.equal(target.transactions, 128);
  const start = (id) => net.start(id, { smallHeap: true });
  await main.start();
  await start(3);
  await start(2);
  const initial = await net.matched([2, 3], cut, 45000);
  assert.equal(initial[1].head.id, main.db.at(cut));
  await net.stop(2, "SIGKILL");
  await until(
    async () => (await net.status(3)).peers.length === 0,
    "relay down",
  );
  await net.stop(3, "SIGKILL");
  await start(3);
  assert.deepEqual((await net.status(3)).head, initial[1].head);
  main.hold = false;
  const started = performance.now();
  await start(2);
  const states = await net.matched([2, 3], height, 90000);
  const elapsed = Math.round(performance.now() - started);
  assert.equal(main.stats.errors, 0, main.lastError);
  for (const s of states) {
    assert.equal(s.head.id, target.head.id);
    assert.equal(s.stats.received, height - cut);
    assert.equal(s.stats.errors, 0, s.lastError);
    assert.ok(s.resources.peakKiB > 0 && s.resources.ledgerBytes > 0);
  }
  for (const id of [2, 3]) {
    assert.deepEqual(await net.rpc(id, "audit"), target);
    assert.equal((await net.rpc(id, "balance", { address: B })).balance, 1280);
    for (const address of miners)
      assert.equal((await net.rpc(id, "balance", { address })).nonce, 32);
  }
  t.diagnostic(
    JSON.stringify({
      history: height,
      cut,
      transactions: 128,
      resumeMs: elapsed,
      oldSpaceMiB: 64,
      initial: initial.map((s) => s.resources),
      final: states.map((s) => s.resources),
    }),
  );
});

test("read-only explorer follows four senders across two disconnected branch changes", async (t) => {
  const net = await cluster();
  t.after(net.close);
  const root = join(net.dir(1), "..");
  const keys = all
    .concat(4)
    .map(() => generateKeyPairSync("ml-dsa-87").privateKey);
  const capture = () => run("inspect", root);
  for (const i of all) await net.start(i);
  for (const k of keys) await net.mine(1, addr(pubkey(k)));
  let height = 4;
  await net.matched(all, height);
  const durations = [];
  for (let round = 0; round < 2; round++) {
    await net.stop(2, "SIGKILL");
    await until(
      async () =>
        !(await net.status(1)).peers.length &&
        !(await net.status(3)).peers.length,
      "relay offline",
    );
    const txs = keys.map((k, i) => payment(k, B, i + 1, round)),
      ids = txs.map(txid);
    await Promise.all(txs.map((tx) => net.rpc(1, "submit", { tx })));
    const pending = capture();
    assert.deepEqual(pending.pending.map((t) => t.id).sort(), [...ids].sort());
    assert.ok(pending.pending.every((t) => t.seen === 1));
    assert.equal(pending.report.nodes[1].online, false);
    await net.mine(1, A);
    await net.mine(3, C);
    await net.mine(3, C);
    const before = capture();
    assert.equal(before.blocks[0].height, height + 1);
    assert.deepEqual([...before.blocks[0].ids].sort(), [...ids].sort());
    assert.equal(before.pending.length, 0);
    const began = Date.now();
    await net.start(2);
    height += 2;
    await net.matched(all, height);
    const recovered = await until(() => {
      const view = capture();
      return (
        view.pending.length === 4 &&
        view.pending.every((row) => row.seen === 3) &&
        view
      );
    }, "all detached transfers visible");
    assert.ok(
      recovered.blocks.every((block) =>
        block.ids.every((id) => !ids.includes(id)),
      ),
    );
    assert.equal(recovered.blocks[0].hash, recovered.report.nodes[0].hash);
    assert.ok(!JSON.stringify(recovered).includes(txs[0].pub));
    assert.ok(!JSON.stringify(recovered).includes(net.tmp));
    const recoveryMs = Date.now() - began;
    await net.mine(3, C);
    await net.matched(all, ++height);
    const start = performance.now();
    const final = capture();
    durations.push({
      round,
      recoveryMs,
      captureMs: Math.round(performance.now() - start),
      ledgerBytes: final.report.nodes.map((n) => n.ledgerBytes),
    });
    assert.equal(final.pending.length, 0);
    assert.deepEqual([...final.blocks[0].ids].sort(), [...ids].sort());
    assert.ok(final.report.nodes.every((n) => n.hash === final.blocks[0].hash));
    const audits = await Promise.all(all.map((i) => net.rpc(i, "audit")));
    assert.deepEqual(audits[0], audits[1]);
    assert.deepEqual(audits[1], audits[2]);
    assert.equal(audits[0].transactions, 4 * (round + 1));
  }
  t.diagnostic(JSON.stringify(durations));
});

test("independent checkpoints distinguish three forks after two relay outages", async (t) => {
  const net = await cluster(5, "line");
  t.after(net.close);
  const ids = [1, 2, 3, 4, 5];
  const keys = ids
    .slice(0, 4)
    .map(() => generateKeyPairSync("ml-dsa-87").privateKey);
  const start = (i) => net.start(i, { smallHeap: true });
  for (const i of ids) await start(i);
  const file = (name) => join(net.tmp, name);
  const capture = (i, name, ...height) => {
    const path = file(name);
    const point = run("checkpoint", net.dir(i), path, ...height);
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), point);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    return point;
  };
  capture(2, "genesis");
  for (const k of keys) await net.mine(1, addr(pubkey(k)));
  await net.matched(ids, 4, 60000);
  const ancestor = capture(3, "ancestor");
  assert.throws(() => run("checkpoint", net.dir(1), file("genesis")));
  for (const h of ["-1", "3.5", "1e0", "5", "9007199254740992"]) {
    assert.throws(() => run("checkpoint", net.dir(3), file("bad"), h));
    assert.throws(() => statSync(file("bad")), { code: "ENOENT" });
  }
  await Promise.all([2, 4].map((i) => net.stop(i, "SIGKILL")));
  for (let n = 0; n < 8; n++) {
    await Promise.all(
      keys.map((k, j) => net.rpc(1, "submit", { tx: payment(k, B, j + 1, n) })),
    );
  }
  await net.mine(1, A);
  const lost = capture(1, "lost");
  await net.mine(3, B);
  const other = capture(3, "other");
  for (let n = 0; n < 4; n++) await net.mine(5, C);
  const winner = capture(5, "winner", "5");
  assert.equal(new Set([lost.hash, other.hash, winner.hash]).size, 3);
  assert.equal(winner.height, 5);
  await start(4);
  await net.matched([3, 4, 5], 8, 60000);
  await start(2);
  await net.matched(ids, 8, 60000);
  await until(
    async () =>
      (await Promise.all(ids.map(net.status))).every((s) => s.pending === 32),
    "detached payments",
    60000,
  );
  await net.paused(2, async () => {
    await net.mine(5, C);
    await net.matched([3, 4, 5], 9, 60000);
    assert.equal((await net.status(1)).head.height, 8);
  });
  const states = await net.matched(ids, 9, 60000);
  const tip = capture(4, "tip");
  assert.equal(tip.hash, states[0].head.id);
  assert.deepEqual(capture(1, "common", "4"), ancestor);
  assert.deepEqual(capture(3, "recovered", "5"), winner);
  const audits = await Promise.all(ids.map((i) => net.rpc(i, "audit")));
  for (const a of audits) assert.deepEqual(a, audits[0]);
  const history = file("history.jsonl");
  run("export", net.dir(2), history);
  const verify = (...args) => {
    const result = spawnSync(
      "python3",
      [join(import.meta.dirname, "..", "verify.py"), history, ...args],
      { encoding: "utf8", timeout: 30000 },
    );
    assert.ifError(result.error);
    return result;
  };
  const ok = verify(
    "--checkpoint",
    file("winner"),
    "--checkpoint",
    file("ancestor"),
    "--checkpoint",
    file("genesis"),
    "--tip",
    file("tip"),
  );
  assert.equal(ok.status, 0, ok.stderr);
  const replay = JSON.parse(ok.stdout);
  assert.deepEqual(replay.checkedHeights, [0, 4, 5, 9]);
  assert.equal(replay.tipPinned, true);
  assert.equal(replay.hash, tip.hash);
  assert.equal(replay.transactions, 32);
  assert.equal(replay.accounts[B].balance, 80);
  const reject = (reason, ...args) => {
    const r = verify(...args);
    assert.ok(r.status > 0);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, reason);
  };
  for (const branch of ["lost", "other"])
    reject(
      /checkpoint mismatch/,
      "--checkpoint",
      file(branch),
      "--tip",
      file("tip"),
    );
  reject(/tip height mismatch/, "--tip", file("ancestor"));
  reject(
    /conflicting checkpoints/,
    "--checkpoint",
    file("winner"),
    "--checkpoint",
    file("lost"),
  );
  const invalid = (data, reason) => {
    writeFileSync(file("bad"), data);
    reject(reason, "--checkpoint", file("bad"));
  };
  for (const changes of [
    { network: "QBX-devnet-v5" },
    { height: true },
    { hash: "" },
    { format: "unknown" },
    { extra: 1 },
  ]) {
    invalid(JSON.stringify({ ...tip, ...changes }), /invalid checkpoint/);
  }
  invalid(JSON.stringify({ ...tip, height: 10 }), /checkpoint beyond export/);
  invalid(JSON.stringify({ ...tip, height: 0 }), /checkpoint mismatch/);
  invalid(JSON.stringify(tip).replace("{", '{"height":9,'), /duplicate field/);
  invalid(" ".repeat(1025), /checkpoint too large/);
  t.diagnostic(
    JSON.stringify({
      heights: replay.checkedHeights,
      peers: ids.length,
      transfers: replay.transactions,
      peakKiB: states.map((s) => s.resources.peakKiB),
    }),
  );
});
