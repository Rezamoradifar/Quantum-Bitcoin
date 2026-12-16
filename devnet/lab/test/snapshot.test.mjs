/** Linux loopback recovery drill. Only disposable child processes are interrupted. */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { spawnSync, execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { Ledger, openNodeLedger, restoreLedger } from "../ledger.mjs";
import {
  addr,
  pubkey,
  clock,
  SPACING,
  build,
  payment,
  txid,
} from "../protocol.mjs";
import { cluster, cli, run, until } from "./cluster.mjs";
import { Peer } from "../peer.mjs";

test("interrupted backups and restores preserve the selected branch and ordered queue", async (t) => {
  const net = await cluster(3, "line");
  t.after(net.close);
  const ids = [1, 2, 3],
    start = (i) => net.start(i, { smallHeap: true });
  const keys = ids
    .concat(4)
    .map(() => generateKeyPairSync("ml-dsa-87").privateKey);
  const miners = keys.map((k) => addr(pubkey(k)));
  const recipient = "d".repeat(64);
  const ledger = (i) => join(net.dir(i), "ledger.sqlite");
  const source = new Ledger(ledger(1));
  try {
    const first = clock() - 130 * SPACING * 3;
    for (let i = 0; i < 128; i++)
      source.accept(
        build(source.head, miners[i % 4], [], first + i * SPACING * 3),
      );
  } finally {
    source.close();
  }
  await start(1);
  const send = async (n) =>
    Promise.all(
      keys.map((k, j) =>
        net.rpc(1, "submit", { tx: payment(k, recipient, j + 1, n) }),
      ),
    );
  for (let n = 0; n < 8; n++) await send(n);
  await net.mine(1, miners[0]);
  const earlier = run("backup", net.dir(1));
  const previous = join(net.dir(1), earlier.name);
  for (let n = 8; n < 24; n++) await send(n);
  const queue = await net.rpc(1, "pool"),
    audit = await net.rpc(1, "audit");
  assert.equal(queue.length, 64);
  assert.equal(audit.transactions, 32);
  assert.equal(audit.head.id, earlier.hash);
  await net.stop(1, "SIGKILL");

  // Test-only preload puts the crash on a precise side of the filesystem
  // commit, independent of host speed. No crash switch in the production CLI.
  const crash = (after, args) => {
    const hook = join(net.tmp, after ? "after.mjs" : "before.mjs");
    writeFileSync(
      hook,
      `
      import fs from "node:fs";
      import {syncBuiltinESMExports} from "node:module";
      const link=fs.linkSync;
      fs.linkSync=(src,dest)=>{
        if (!src.endsWith("/snapshot.partial")) throw Error("unexpected link");
        if (${after}) link(src,dest);
        process.kill(process.pid,"SIGKILL");
      };
      syncBuiltinESMExports();
    `,
    );
    const r = spawnSync(
      process.execPath,
      ["--max-old-space-size=64", "--import", hook, ...args],
      { timeout: 30000, encoding: "utf8" },
    );
    assert.ifError(r.error);
    assert.equal(r.signal, "SIGKILL", r.stderr);
  };
  const failed = join(net.dir(1), "interrupted.sqlite");
  crash(false, [
    "--input-type=module",
    "-e",
    `
    import {Ledger} from "${new URL("../ledger.mjs", import.meta.url).href}";
    const db=new Ledger(process.argv[1]);
    db.backup(process.argv[2]);
  `,
    ledger(1),
    failed,
  ]);
  assert.ok(!existsSync(failed));
  const abandoned = (i, prefix) =>
    readdirSync(net.dir(i)).filter((n) => n.startsWith(prefix));
  const stages = abandoned(1, ".qbx-backup-");
  assert.equal(stages.length, 1);
  const stage = join(net.dir(1), stages[0]);
  assert.equal(statSync(stage).mode & 0o777, 0o700);
  assert.throws(
    () => run("check-backup", join(stage, "snapshot.partial")),
    /standalone backup/,
  );
  await start(1);
  assert.deepEqual(await net.rpc(1, "pool"), queue);
  assert.deepEqual(await net.rpc(1, "audit"), audit);
  const backup = run("backup", net.dir(1)),
    file = join(net.dir(1), backup.name);
  const digest = (path) =>
    createHash("sha256").update(readFileSync(path)).digest("hex");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(digest(file), backup.sha256);
  const orphan = join(net.tmp, "ledger.sqlite-wal");
  writeFileSync(orphan, "preserve");
  assert.throws(() => openNodeLedger(net.tmp), /Missing ledger/);
  assert.throws(
    () => restoreLedger(net.tmp, file, backup.sha256),
    /destination must be empty/,
  );
  assert.equal(readFileSync(orphan, "utf8"), "preserve");
  assert.ok(!existsSync(join(net.tmp, "ledger.sqlite")));
  assert.notEqual(earlier.sha256, backup.sha256);
  assert.equal(earlier.hash, backup.hash);
  assert.deepEqual(run("check-backup", file, backup.sha256), audit);
  assert.throws(
    () => run("check-backup", file, earlier.sha256),
    /SHA-256 mismatch/,
  );
  assert.throws(
    () => run("restore", net.dir(2), previous, backup.sha256),
    /SHA-256 mismatch/,
  );
  assert.ok(!existsSync(ledger(2)));
  assert.deepEqual(abandoned(2, ".qbx-restore-"), []);
  await net.stop(1);
  const restore = (i) => ["restore", net.dir(i), file, backup.sha256];
  crash(false, [cli, ...restore(2)]);
  assert.ok(!existsSync(ledger(2)));
  assert.equal(abandoned(2, ".qbx-restore-").length, 1);
  const blocked = spawnSync(process.execPath, [cli, "serve", net.dir(2)], {
    timeout: 5000,
    encoding: "utf8",
  });
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /Interrupted restore/);
  assert.ok(!existsSync(ledger(2)));
  assert.deepEqual(run(...restore(2)), audit);
  crash(true, [cli, ...restore(3)]);
  for (const i of [2, 3]) {
    assert.equal(digest(ledger(i)), backup.sha256);
    assert.equal(statSync(ledger(i)).mode & 0o777, 0o600);
    assert.throws(() => run(...restore(i)), /destination must be empty/);
    await start(i);
    assert.deepEqual(await net.rpc(i, "pool"), queue);
    assert.deepEqual(await net.rpc(i, "audit"), audit);
  }
  await net.stop(2, "SIGKILL");
  await start(1);
  await net.mine(3, miners[1]);
  await net.mine(3, miners[2]);
  assert.equal((await net.status(1)).head.height, 129);
  const when = performance.now();
  await start(2);
  const states = await net.matched(ids, 131, 45000);
  const ms = Math.round(performance.now() - when);
  const final = await net.rpc(1, "audit");
  assert.equal(final.transactions, 96);
  assert.equal(final.pending, 0);
  for (const i of ids) {
    assert.deepEqual(await net.rpc(i, "audit"), final);
    assert.equal(
      (await net.rpc(i, "balance", { address: recipient })).balance,
      240,
    );
  }
  const tip = join(net.tmp, "tip.json"),
    history = join(net.tmp, "history.jsonl");
  run("checkpoint", net.dir(3), tip);
  run("export", net.dir(2), history);
  const replay = JSON.parse(
    execFileSync(
      "python3",
      [join(import.meta.dirname, "..", "verify.py"), history, "--tip", tip],
      { timeout: 30000, encoding: "utf8" },
    ),
  );
  assert.equal(replay.hash, final.head.id);
  assert.equal(replay.transactions, 96);
  for (const a of miners) assert.equal(replay.accounts[a].nonce, 24);
  assert.equal(digest(file), backup.sha256);
  assert.equal(digest(previous), earlier.sha256);
  t.diagnostic(
    JSON.stringify({
      snapshotBytes: statSync(file).size,
      rejoinMs: ms,
      ordered: queue.length,
      confirmed: final.transactions,
      peakKiB: states.map((s) => s.resources.peakKiB),
      ledgerBytes: states.map((s) => s.resources.ledgerBytes),
    }),
  );
});

test("live backup keeps its original queue and a restored relay reconciles overlapping branches", async (t) => {
  const net = await cluster(4, "line");
  let relay;
  t.after(async () => {
    relay?.stop();
    await net.close();
  });
  const ids = [1, 2, 3, 4],
    ledger = (i) => join(net.dir(i), "ledger.sqlite");
  const start = (i) => net.start(i, { smallHeap: true });
  const keys = ids.map(() => generateKeyPairSync("ml-dsa-87").privateKey);
  const miners = keys.map((k) => addr(pubkey(k)));
  const destination = "a".repeat(64),
    alternate = "c".repeat(64);
  const round = (n, to = destination) =>
    keys.map((key, i) => payment(key, to, i + 1, n));
  const history = 128,
    base = 128,
    interval = SPACING * 3;
  const old = Array.from({ length: 32 }, (_, i) => round(base + i)).flat();
  const first = clock() - 150 * interval;
  const seed = new Ledger(ledger(1));
  try {
    for (let i = 0; i < history; i++) {
      const txs =
        i >= 4 && i < 20
          ? Array.from({ length: 8 }, (_, j) => round((i - 4) * 8 + j)).flat()
          : [];
      seed.accept(build(seed.head, miners[i % 4], txs, first + i * interval));
    }
    seed.backup(ledger(4));
    seed.accept(
      build(seed.head, miners[0], old.slice(0, 32), first + 128 * interval),
    );
    for (const tx of old.slice(32, 96)) seed.submit(tx);
    seed.backup(ledger(2));
  } finally {
    seed.close();
  }
  // The competing side confirms 16 queued transfers unchanged and spends
  // the next 16 nonces differently. The final 32 remain spendable.
  const winner = new Ledger(ledger(4));
  try {
    const payments = [
      ...old.slice(0, 48),
      ...Array.from({ length: 4 }, (_, j) =>
        round(base + 12 + j, alternate),
      ).flat(),
    ];
    for (let i = 0; i < 5; i++)
      winner.accept(
        build(
          winner.head,
          miners[3],
          payments.slice(i * 32, i * 32 + 32),
          first + (128 + i) * interval,
        ),
      );
  } finally {
    winner.close();
  }
  relay = new Peer(net.dir(2));
  await relay.start();
  await start(1);
  await until(
    async () => (await net.status(1)).peers.length === 1,
    "initial relay connection",
  );
  const before = relay.db.audit();
  const queue = relay.db.inventory();
  assert.equal(before.head.height, 129);
  assert.deepEqual(queue, old.slice(32, 96).map(txid));
  const started = performance.now();
  const task = relay.command({ cmd: "backup" });
  const captureMs = Math.round(performance.now() - started);
  assert.ok(relay.backupWorker);
  await assert.rejects(relay.command({ cmd: "backup" }), /already running/);
  const samples = [];
  let completedDuring = 0;
  const sample = async () => {
    const now = performance.now();
    const status = await net.status(2);
    samples.push(Math.round(performance.now() - now));
    assert.equal(status.stats.errors, 0);
    if (relay.backupWorker) completedDuring++;
  };
  const traffic = async () => {
    // Immediately advance the live ledger while the captured copy is checked.
    const { parent, txs } = relay.db.template();
    relay.command({ cmd: "publish", block: build(parent, miners[1], txs) });
    await net.matched([1, 2], 130, 45000);
    for (let i = 96; i < 128; i += 4) {
      await Promise.all(
        old.slice(i, i + 4).map((tx) => net.rpc(1, "submit", { tx })),
      );
      await sample();
    }
    await until(
      () => relay.db.inventory().length === 64,
      "relay pending traffic",
      45000,
    );
  };
  const [backup] = await Promise.all([task, traffic(), sample()]);
  const file = join(net.dir(2), backup.name);
  assert.equal(backup.hash, before.head.id);
  assert.equal(backup.height, 129);
  assert.equal(relay.db.head.height, 130);
  assert.deepEqual(run("check-backup", file, backup.sha256), before);
  assert.equal(relay.backupWorker, null);
  const aborted = relay.command({ cmd: "backup" });
  relay.stop();
  await assert.rejects(aborted, /Backup verification/);
  assert.equal(
    readdirSync(net.dir(2)).filter((n) => n.startsWith("backup-")).length,
    1,
  );
  assert.ok(!readdirSync(net.dir(2)).some((n) => n.startsWith(".qbx-backup-")));
  await net.stop(1);
  assert.deepEqual(run("restore", net.dir(3), file, backup.sha256), before);
  await start(3);
  assert.deepEqual(await net.rpc(3, "pool"), queue);
  await start(4);
  const group = async (nodes, end) => {
    const expected = old.slice(64, end).map(txid).sort();
    await until(
      async () =>
        (await Promise.all(nodes.map((i) => net.rpc(i, "pool")))).every(
          (pool) =>
            pool.length === expected.length &&
            pool.sort().every((id, j) => id === expected[j]),
        ),
      "valid pending IDs",
      60000,
    );
  };
  await net.matched([3, 4], 133, 60000);
  await group([3, 4], 96);
  for (const [index, state] of [
    [32, "confirmed"],
    [48, "unknown"],
    [64, "pending"],
  ]) {
    assert.equal(
      (await net.rpc(3, "receipt", { id: txid(old[index]) })).state,
      state,
    );
  }
  await start(1);
  await start(2);
  await net.matched(ids, 133, 60000);
  await group(ids, 128);
  for (const height of [134, 135]) {
    await net.mine(4, miners[3]);
    await net.matched(ids, height, 60000);
  }
  const audits = await Promise.all(ids.map((i) => net.rpc(i, "audit")));
  for (const audit of audits) assert.deepEqual(audit, audits[0]);
  assert.equal(audits[0].pending, 0);
  assert.equal(audits[0].transactions, 640);
  const tip = join(net.tmp, "tip.json"),
    historyFile = join(net.tmp, "recovered.jsonl");
  run("checkpoint", net.dir(4), tip);
  run("export", net.dir(3), historyFile);
  const replay = JSON.parse(
    execFileSync(
      "python3",
      [join(import.meta.dirname, "..", "verify.py"), historyFile, "--tip", tip],
      { timeout: 60000, encoding: "utf8" },
    ),
  );
  assert.equal(replay.hash, audits[0].head.id);
  assert.equal(replay.accounts[destination].balance, 1560);
  assert.equal(replay.accounts[alternate].balance, 40);
  for (const miner of miners) assert.equal(replay.accounts[miner].nonce, 160);
  const states = await Promise.all(ids.map(net.status));
  assert.ok(states.every((s) => s.stats.errors === 0));
  t.diagnostic(
    JSON.stringify({
      captureMs,
      samples,
      completedDuring,
      peakKiB: states.map((s) => s.resources.peakKiB),
      confirmed: replay.transactions,
    }),
  );
});

test("snapshot space checks reject low capacity before staging and before publication", async (t) => {
  const net = await cluster(2);
  t.after(net.close);
  const fs = (await import("node:fs")).default;
  const { syncBuiltinESMExports } = await import("node:module");
  const original = fs.statfsSync;
  const db = new Ledger(join(net.dir(1), "ledger.sqlite"));
  const file = join(net.tmp, "previous.sqlite"),
    next = join(net.dir(1), "retry.sqlite");
  let free = 0n,
    samples = [];
  const probe = t.mock.method(fs, "statfsSync", (dir, options) => {
    if (![net.dir(1), net.dir(2)].includes(dir)) return original(dir, options);
    assert.equal(options.bigint, true);
    return {
      frsize: 4096n,
      bsize: 8192n,
      bavail: samples.shift() ?? free,
      bfree: 999999999n,
    };
  });
  syncBuiltinESMExports();
  try {
    const prior = db.backup(file);
    const space = () => db.backupSpace(net.dir(1));
    const low = space();
    assert.equal(low.enoughSpace, false);
    assert.equal(low.reserveBytes, String(16 * 1024 * 1024));
    assert.equal(low.availableBytes, "0");
    assert.ok(BigInt(low.copyBytes) > 0n);
    const blocks = (BigInt(low.copyBytes) + 4095n) / 4096n + 4096n;
    const restoreBlocks = (BigInt(statSync(file).size) + 4095n) / 4096n + 4096n;
    assert.equal(BigInt(low.requiredBytes), blocks * 4096n);
    const before = [1, 2].map((i) => readdirSync(net.dir(i)));
    for (const [operation, limit] of [
      [() => db.backup(next), blocks],
      [() => restoreLedger(net.dir(2), file, prior.sha256), restoreBlocks],
    ]) {
      for (const sequence of [[limit - 1n], [limit, 4095n]]) {
        samples = sequence;
        assert.throws(operation, /Insufficient disk space/);
        assert.equal(samples.length, 0);
        assert.deepEqual(
          [1, 2].map((i) => readdirSync(net.dir(i))),
          before,
        );
        assert.equal(
          createHash("sha256").update(readFileSync(file)).digest("hex"),
          prior.sha256,
        );
      }
    }
    free = 2n ** 54n + 1n;
    assert.equal(space().availableBytes, String(free * 4096n));
    free = blocks;
    assert.equal(space().enoughSpace, true);
    samples = [blocks, 4096n, restoreBlocks, 4096n];
    const retry = db.backup(next);
    assert.deepEqual(restoreLedger(net.dir(2), file, prior.sha256), db.audit());
    assert.equal(samples.length, 0);
    assert.equal(retry.hash, prior.hash);
    assert.equal(space().stages, 0);
  } finally {
    probe.mock.restore();
    syncBuiltinESMExports();
    db.close();
  }
});

test("relay loss during verification preserves the last backup and recovers four concurrent senders", async (t) => {
  const net = await cluster(3, "line");
  t.after(net.close);
  const ids = [1, 2, 3],
    start = (i) => net.start(i, { smallHeap: true });
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = keys.map((k) => addr(pubkey(k))),
    destination = "f".repeat(64);
  const round = (n) => keys.map((k, j) => payment(k, destination, j + 1, n));
  const ledger = (i) => join(net.dir(i), "ledger.sqlite");
  const seed = new Ledger(ledger(1));
  try {
    const first = clock() - 260 * 3 * SPACING;
    for (let i = 0; i < 256; i++) {
      const txs =
        i >= 4 && i < 20
          ? Array.from({ length: 8 }, (_, j) => round((i - 4) * 8 + j)).flat()
          : [];
      seed.accept(
        build(seed.head, miners[i % 4], txs, first + i * SPACING * 3),
      );
    }
    for (const i of [2, 3]) seed.backup(ledger(i));
  } finally {
    seed.close();
  }
  await Promise.all(ids.map(start));
  await net.matched(ids, 256, 45000);
  await until(
    async () => (await net.status(2)).peers.length === 2,
    "relay ready",
  );
  const submit = async (from, to) => {
    for (let n = from; n < to; n++)
      await Promise.all(round(n).map((tx) => net.rpc(1, "submit", { tx })));
  };
  const sharedPool = async () => {
    const expected = (await net.rpc(1, "pool")).sort();
    assert.equal(expected.length, 64);
    await until(
      async () =>
        (await Promise.all(ids.map((i) => net.rpc(i, "pool")))).every(
          (pool) =>
            pool.length === expected.length &&
            pool.sort().every((id, j) => id === expected[j]),
        ),
      "shared queue",
      45000,
    );
  };
  await submit(128, 144);
  await sharedPool();
  const dir = net.dir(2),
    space = () => run("backup-space", dir);
  const initial = space();
  assert.ok(initial.enoughSpace);
  assert.equal(initial.stages, 0);
  assert.equal(initial.verifying, false);
  const prior = run("backup", dir);
  const old = await net.rpc(2, "audit");
  const received = net.rpc(2, "backup").then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  await until(async () => {
    const s = await net.rpc(2, "backup-space");
    return s.verifying && s.stages === 1;
  }, "relay verification");
  await net.stop(2, "SIGKILL");
  assert.ok((await received).error);
  const retained = readdirSync(dir).filter((n) => n.startsWith(".qbx-backup-"));
  assert.equal(retained.length, 1);
  const stage = join(dir, retained[0]);
  assert.equal(statSync(stage).mode & 0o777, 0o700);
  assert.ok(existsSync(join(stage, "snapshot.partial")));
  assert.deepEqual(
    readdirSync(dir).filter((n) => n.startsWith("backup-")),
    [prior.name],
  );
  assert.deepEqual(
    run("check-backup", join(dir, prior.name), prior.sha256),
    old,
  );
  await net.mine(1, miners[0]);
  await submit(144, 152);
  assert.equal((await net.status(3)).head.height, 256);
  await start(2);
  await net.matched(ids, 257, 60000);
  await sharedPool();
  for (const height of [258, 259]) {
    await net.mine(1, miners[0]);
    await net.matched(ids, height, 45000);
  }
  const audits = await Promise.all(ids.map((i) => net.rpc(i, "audit")));
  for (const audit of audits) assert.deepEqual(audit, audits[0]);
  assert.equal(audits[0].transactions, 608);
  assert.equal(audits[0].pending, 0);
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const now = performance.now();
    const copy = await net.rpc(2, "backup");
    const elapsedMs = Math.round(performance.now() - now);
    assert.equal(copy.hash, audits[0].head.id);
    assert.equal(
      copy.sha256,
      createHash("sha256")
        .update(readFileSync(join(dir, copy.name)))
        .digest("hex"),
    );
    const { rss, peakKiB } = (await net.status(2)).resources;
    samples.push({ elapsedMs, rss, peakKiB });
  }
  assert.equal(space().stages, 1);
  assert.equal(space().verifying, false);
  assert.ok(existsSync(join(stage, "snapshot.partial")));
  assert.equal(
    readdirSync(dir).filter((n) => n.startsWith("backup-")).length,
    4,
  );
  const tip = join(net.tmp, "tip.json"),
    history = join(net.tmp, "history.jsonl");
  run("checkpoint", net.dir(1), tip);
  run("export", net.dir(3), history);
  const replay = JSON.parse(
    execFileSync(
      "python3",
      [join(import.meta.dirname, "..", "verify.py"), history, "--tip", tip],
      { timeout: 60000, encoding: "utf8" },
    ),
  );
  assert.equal(replay.hash, audits[0].head.id);
  assert.equal(replay.accounts[destination].balance, 1520);
  for (const miner of miners) assert.equal(replay.accounts[miner].nonce, 152);
  t.diagnostic(
    JSON.stringify({
      retainedStages: 1,
      copyBytes: initial.copyBytes,
      samples,
      confirmed: replay.transactions,
    }),
  );
});
