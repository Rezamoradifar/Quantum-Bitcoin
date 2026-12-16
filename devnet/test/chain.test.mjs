import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import {
  apply,
  genesis,
  template,
  format,
  units,
  blank,
  replay,
  reward,
  mine,
  UNIT,
  CAP,
  PERIOD,
  nextBits,
  now,
  blockId,
  NETWORK,
} from "../core/network.mjs";
import { openVault, createVault, sign } from "../core/vault.mjs";
import { commit, read, head } from "../core/store.mjs";
function database() {
  const sql = new DatabaseSync(":memory:");
  for (const f of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    sql.exec(readFileSync("drizzle/" + f, "utf8"));
  return {
    prepare(s) {
      const stmt = sql.prepare(s);
      let vals = [];
      return {
        bind(...v) {
          vals = v;
          return this;
        },
        first() {
          return stmt.get(...vals);
        },
        all() {
          return { results: stmt.all(...vals) };
        },
        run() {
          stmt.run(...vals);
        },
      };
    },
    batch(ss) {
      sql.exec("BEGIN");
      try {
        for (const s of ss) s.run();
        sql.exec("COMMIT");
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
const pass = crypto.randomUUID(),
  v = await createVault(pass),
  pair = await openVault(v, pass),
  a = v.address,
  b = "b".repeat(64),
  c = "c".repeat(64);
const start = await mine({ ...template(genesis(), a), time: now() - 80 });
const first = replay([start]);
const tx = sign(pair, b, 123456789, 0),
  second = await mine(template(first.tip, c, tx));
test("exact unit parsing, halving and supply", () => {
  assert.equal(format(units("1.23456789")), "1.23456789");
  for (const x of [
    "0",
    "3e-8",
    "-1",
    "1.000000009",
    "21000000.00000001",
    "1,0",
  ])
    assert.throws(() => units(x));
  assert.equal(reward(PERIOD), 50 * UNIT);
  assert.equal(reward(PERIOD + 1), 25 * UNIT);
  assert.equal(units("21000000"), CAP);
  const issued = Array.from(
    { length: 64 },
    (_, i) => reward(i * PERIOD + 1) * PERIOD,
  ).reduce((a, b) => a + b);
  assert.ok(issued <= CAP && issued > CAP - UNIT);
});
test("encrypted backup roundtrip, wrong password and data integrity", async () => {
  assert.ok(!JSON.stringify(v).includes(pass));
  await assert.rejects(openVault(v, crypto.randomUUID()));
  await assert.rejects(openVault({ ...v, address: b }, pass));
  const again = await openVault(JSON.parse(JSON.stringify(v)), pass);
  assert.deepEqual(pair.publicKey, again.publicKey);
  again.secretKey.fill(0);
});
test("valid signed spend and separate mining reward", () => {
  const { tip, accounts } = replay([start, second]);
  assert.equal(tip.supply, 100 * UNIT);
  assert.equal(accounts.get(a).balance, 50 * UNIT - tx.amount);
  assert.equal(accounts.get(b).balance, tx.amount);
  assert.equal(accounts.get(c).balance, 50 * UNIT);
  assert.equal(accounts.get(a).nonce, 1);
});
test("replay, overspend, tampering, network isolation", async () => {
  const state = replay([start, second]);
  const duplicate = await mine(template(state.tip, c, tx));
  assert.throws(() => apply(duplicate, state.tip, state.accounts), /nonce/);
  for (const [t, re] of [
    [sign(pair, b, 51 * UNIT, 0), /balance/],
    [{ ...tx, amount: 1 }, /signature/],
    [{ ...tx, chain: "other" }, /transfer/],
    [{ ...tx, sig: "0".repeat(9254) }, /signature/],
  ]) {
    const block = await mine(template(first.tip, c, t));
    assert.throws(() => apply(block, first.tip, first.accounts), re);
  }
  assert.equal(first.accounts.get(a).nonce, 0);
});
test("header proof, previous block, timestamp and difficulty", () => {
  let n = 0;
  while (blockId({ ...start, nonce: n }).startsWith("000")) n++;
  assert.throws(() => replay([{ ...start, nonce: n }]), /proof/);
  assert.throws(() => replay([{ ...start, time: now() + 130 }]), /timestamp/);
  assert.throws(() => replay([{ ...start, bits: 1 }]), /difficulty/);
  assert.throws(() => replay([{ ...start, prev: "1".repeat(128) }]), /Stale/);
  assert.equal(nextBits(16, { time: 300, bits: 12 }, 0), 13);
  assert.equal(nextBits(16, { time: 21000, bits: 12 }, 0), 11);
  assert.equal(nextBits(16, { time: 300, bits: 16 }, 0), 16);
});
test("database batch conflict, search, persistence, export", async () => {
  const db = database();
  assert.deepEqual(await head(db), genesis());
  const race = await Promise.allSettled([commit(db, start), commit(db, start)]);
  assert.equal(race.filter((t) => t.status === "fulfilled").length, 1);
  const result = await commit(db, second);
  const data = await read(
    db,
    new URLSearchParams({ q: result.txid, account: a }),
  );
  assert.equal(data.account.nonce, 1);
  assert.equal(data.block.tx.amount, tx.amount);
  const byHash = await read(db, new URLSearchParams({ q: result.hash }));
  assert.equal(byHash.block.height, 2);
  const wallet = await read(db, new URLSearchParams({ q: b }));
  assert.equal(wallet.lookup.balance, tx.amount);
  const history = await read(db, new URLSearchParams({ after: "0" }));
  assert.deepEqual(replay(history.blocks).tip, data.tip);
  await assert.rejects(commit(db, second), /Stale/);
  assert.equal((await head(db)).height, 2);
});
test("16-block adjustment with consecutive valid proofs", async () => {
  const db = database(),
    blocks = [];
  for (let i = 0; i < 17; i++) {
    const h = await head(db);
    const block = await mine({ ...template(h, a), time: start.time + i });
    blocks.push(block);
    await commit(db, block);
  }
  assert.equal(blocks[16].bits, 13);
  assert.deepEqual(await head(db), replay(blocks).tip);
  const page = await read(db, new URLSearchParams());
  assert.equal(page.rows.length, 10);
  assert.ok(page.more);
  const previous = await read(
    db,
    new URLSearchParams({ before: String(page.rows.at(-1).height) }),
  );
  assert.equal(previous.rows.length, 7);
});
test.after(() => pair.secretKey.fill(0));

test("address roles, chart series and checked receipts agree with the committed blocks", async () => {
  const { activity, receipt, pageCsv } = await import("../core/station.mjs");
  const db = database();
  await commit(db, start);
  await commit(db, second);
  const lookup = (params) => read(db, new URLSearchParams(params));
  for (const [q, role, heights] of [
    [a, "mined", [1]],
    [a, "sent", [2]],
    [b, "received", [2]],
    [c, "mined", [2]],
    [b, "sent", []],
    [c, "received", []],
    [a, "all", [2, 1]],
  ]) {
    const page = await lookup({ q, role });
    assert.deepEqual(
      page.rows.map((r) => r.height),
      heights,
    );
    assert.equal(page.lookup.address, q);
  }
  const live = await lookup({ view: "live" });
  assert.equal(live.rows[0].hash, live.tip.hash);
  assert.equal(live.rows.length, 2);
  assert.equal(live.overview.latest[0].txid, live.rows[0].txid);
  assert.equal(activity(live.rows, 16).volume, "1.23456789");
  const check = await lookup({ view: "live", known: live.tip.hash });
  assert.equal(check.unchanged, true);
  assert.equal(check.rows, undefined);
  const updated = await lookup({ view: "live", known: live.rows[1].hash });
  assert.deepEqual(updated, live);
  const series = await lookup({ view: "metrics" });
  const stats = activity(series.samples, 16);
  assert.equal(stats.bars.length, 2);
  assert.equal(stats.count, 1);
  assert.equal(stats.volume, "1.23456789");
  assert.equal(stats.average, second.time - start.time);
  const page = await lookup({ q: "2" });
  const r = page.rows[0];
  assert.equal(receipt(r, page.block, page.tip).amountQBX, "1.23456789");
  for (const bad of [
    { sender: b },
    { recipient: a },
    { amount: 1 },
    { txid: "1".repeat(64) },
    { hash: "a".repeat(128) },
  ])
    assert.throws(() => receipt({ ...r, ...bad }, page.block, page.tip));
  const initial = await lookup({ q: "1" });
  assert.equal(
    receipt(initial.rows[0], initial.block, initial.tip).amountQBX,
    null,
  );
  assert.equal(pageCsv([r]).split("\r\n").length, 3);
  assert.match(pageCsv([r], true), /转账 QBX/);
  assert.match(pageCsv([r]), /1\.23456789/);
});

test("explorer totals, rankings and unambiguous account and transaction lookups", async () => {
  const db = database();
  const view = (params) => read(db, new URLSearchParams(params));
  const empty = await view({ view: "overview" });
  assert.deepEqual(empty.overview, {
    transfers: 0,
    blocksDay: 0,
    transfersDay: 0,
    dayVolume: "0",
    addresses: 0,
    latest: [],
  });
  await commit(db, start);
  const { txid } = await commit(db, second);
  const { overview } = await view({ view: "overview" });
  assert.deepEqual(
    { ...overview, latest: overview.latest.map((r) => r.txid) },
    {
      transfers: 1,
      blocksDay: 2,
      transfersDay: 1,
      dayVolume: "123456789",
      addresses: 3,
      latest: [txid],
    },
  );
  const leaders = await view({ view: "leaders" });
  assert.deepEqual(
    leaders.accounts.map((r) => r.address),
    [c, a, b],
  );
  assert.deepEqual(
    leaders.miners.map((r) => r.address),
    [a, c].sort(),
  );
  const lookup = (q, kind = "address", role = "all") =>
    view({ q, kind, role, summary: "1" });
  assert.deepEqual((await lookup(a, "address", "sent")).lookup.stats, {
    events: 2,
    earliest: 1,
    latest: 2,
    mined: 1,
    outgoing: 1,
    incoming: 0,
    sent: "123456789",
    received: "0",
  });
  assert.equal((await lookup(b)).lookup.stats.received, "123456789");
  assert.equal((await lookup(txid)).lookup.balance, 0);
  assert.equal((await lookup(txid, "tx")).block.height, 2);
  assert.equal((await lookup(a, "tx")).lookup, undefined);
  assert.deepEqual((await lookup(a, "tx")).rows, []);
  assert.equal((await view({ q: txid })).block.height, 2);
  assert.equal((await view({ q: overview.latest[0].hash })).block.height, 2);
});
test("24-hour overview excludes old transfers and keeps lifetime totals", async () => {
  const db = database();
  const old = await mine({ ...template(genesis(), a), time: now() - 100000 });
  const previous = await mine({
    ...template(replay([old]).tip, c, tx),
    time: now() - 99000,
  });
  await commit(db, old);
  await commit(db, previous);
  const { overview } = await read(
    db,
    new URLSearchParams({ view: "overview" }),
  );
  assert.equal(overview.transfers, 1);
  assert.equal(overview.latest.length, 1);
  assert.equal(overview.blocksDay, 0);
  assert.equal(overview.transfersDay, 0);
  assert.equal(overview.dayVolume, "0");
});

test("live snapshot keeps the selected tip when a new block lands during the read", async () => {
  const db = database();
  await commit(db, start);
  let advanced = false;
  const concurrent = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      if (sql.includes("AS blocksDay")) {
        const get = stmt.first;
        stmt.first = async () => {
          const result = get();
          if (!advanced) {
            advanced = true;
            await commit(db, second);
          }
          return result;
        };
      }
      return stmt;
    },
  };
  const page = await read(concurrent, new URLSearchParams("view=live"));
  assert.equal(advanced, true);
  assert.equal(page.tip.height, 1);
  assert.equal(page.rows.length, 1);
  assert.equal(page.overview.addresses, 1);
  assert.equal(page.overview.transfers, 0);
  const updated = await read(db, new URLSearchParams({ view: "live", known: page.tip.hash }));
  assert.equal(updated.tip.height, 2);
  assert.equal(updated.overview.addresses, 3);
  assert.equal(updated.overview.transfers, 1);
});

test("live API caps history at 65 rows while retaining all 64 block intervals", async () => {
  const { graphData, distribution } = await import("../core/pulse.mjs");
  const db = database();
  const interval = 1300;
  const end = now() - 10;
  let prior = genesis();
  for (let height = 1; height <= 81; height++) {
    const block = await mine({
      ...template(prior, height % 2 ? a : b),
      time: end - (81 - height) * interval,
    });
    await commit(db, block);
    prior = await head(db);
  }
  const live = await read(db, new URLSearchParams("view=live"));
  assert.equal(live.tip.height, 81);
  assert.equal(live.rows.length, 65);
  assert.equal(live.rows.at(-1).height, 17);
  assert.equal(live.overview.blocksDay, 67);
  assert.equal(live.overview.addresses, 2);
  const points = graphData(live.rows, "interval", 64);
  assert.equal(points.length, 64);
  assert.ok(points.every((p) => p.value === interval));
  assert.deepEqual(distribution(live.rows, 64).map((s) => s.blocks), [32, 32]);
  const same = await read(db, new URLSearchParams({ view: "live", known: prior.hash }));
  assert.equal(same.unchanged, true);
  assert.equal(same.rows, undefined);
});

test("live cache respects database identity, rolling second, mutation, tip and known reads", async t => {
  const db = database();
  await commit(db, start);
  const ts = (start.time + 86400 - 1) * 1000;
  t.mock.timers.enable({apis:["Date"], now:ts});
  let scans = 0, heads = 0;
  const counted = {prepare(sql) {
    if (sql.includes("AS blocksDay")) scans++;
    if (sql.includes("work,supply FROM blocks ORDER BY")) heads++;
    return db.prepare(sql);
  }};
  const full = new URLSearchParams("view=live");
  const x = await read(counted,full);
  assert.equal(x.overview.blocksDay,1);
  x.rows[0].height = 987;
  x.overview.blocksDay = 987;
  const y = await read(counted,full);
  assert.equal(y.rows[0].height,1);
  assert.equal(y.overview.blocksDay,1);
  assert.equal(scans,1);
  assert.equal(heads,2);
  await read({...counted},full);
  assert.equal(scans,2);
  t.mock.timers.tick(1000);
  assert.equal((await read(counted,full)).overview.blocksDay,0);
  assert.equal(scans,3);
  await commit(db,second);
  const changed = await read(counted,new URLSearchParams({view:"live",known:y.tip.hash}));
  assert.equal(changed.tip.height,2);
  assert.equal(changed.overview.transfers,1);
  assert.equal(scans,4);
  const same = await read(counted,new URLSearchParams({view:"live",known:changed.tip.hash}));
  assert.ok(same.unchanged);
  assert.equal(same.rows,undefined);
  assert.equal(scans,4);
});
