import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";
import { createClient } from "../client.mjs";

const v7 = existsSync(new URL("../qbx7.mjs", import.meta.url));
setEnvironmentData("qbx-devnet", v7 ? 7 : 6);
const { Ledger } = await import("../ledger.mjs");
const { cluster } = await import("./cluster.mjs");
const { startApi } = await import("../api.mjs");
const { addr, pubkey, actionTx, checkedAddress, clock, build, txid, blockId, CHAIN } =
  await import("../protocol.mjs");
const key = generateKeyPairSync("ml-dsa-87").privateKey;
const a = addr(pubkey(key)), b = "b".repeat(64), miner = "c".repeat(64);
const digest = "d".repeat(64);

if (!v7) {
  test("Core 0.6 keeps portfolio commands and API disabled", async t => {
    const net = await cluster();
    t.after(() => net.close());
    await net.start(1);
    const api = await startApi(net.dir(1));
    try {
      await assert.rejects(net.rpc(1, "portfolio", { address: a }), /0.7 required/);
      await assert.rejects(createClient(api.origin).portfolio(a), { status: 404 });
    } finally { await api.close(); }
  });
} else {
  test("confirmed tokens, offers, NFT locks and separate vaults follow the winning branch", t => {
    const db = new Ledger(":memory:");
    t.after(() => db.close());
    const time = clock() - 300;
    const commit = txs => db.accept(build(db.head, miner, txs, time));
    db.accept(build(db.head, a, [], time));
    const submit = action => db.submit(actionTx(key, action, db.account(a).next)).id;
    const token = submit(["token", "Orion", "ORI", 3, 5000]);
    const art = submit(["collection", "Orbit", "ORB", 3]);
    const vm = submit(["deploy", "Counter", ["GET0", "A", "ADD", "SET0"]]);
    submit(["mint", art, 17, a, digest]);
    submit(["mint", art, 18, b, digest]);
    submit(["fund", vm, 150]);
    submit(["call", vm, 2, 0]);
    submit(["approve", token, b, 0, 100]);
    submit(["delegate", art, 17, b]);
    assert.deepEqual(db.portfolio(a).entries, []);
    commit(db.template().txs);
    const stable = db.portfolio(a);
    assert.equal(stable.entries.length, 3);
    assert.equal(stable.entries.find(x => x.id === art).delegate, b);
    assert.deepEqual(stable.entries.find(x => x.id === vm),
      { kind: "QBX-VM1", id: vm, name: "Counter", calls: 1, slots: [2,0,0,0,0,0,0,0], funds: 150 });
    assert.equal(stable.balance, db.balance(a).balance);
    assert.deepEqual(db.portfolio(b).entries.map(x => x.serial), [18]);
    const parent = db.head;
    const sell = submit(["sell", token, 1000, 800]);
    const list = submit(["list", art, 17, 100]);
    submit(["transfer", token, b, 2000]);
    submit(["burn", token, 500]);
    assert.deepEqual(db.portfolio(a), stable);
    commit(db.template().txs);
    const rows = db.portfolio(a).entries;
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.find(x => x.kind === "QBX-20"),
      {kind:"QBX-20", id:token, name:"Orion", symbol:"ORI", decimals:3, units:1500});
    assert.deepEqual(rows.find(x => x.kind === "QBX-20-offer"),
      {kind:"QBX-20-offer", id:token, name:"Orion", symbol:"ORI", decimals:3,
        units:1000, listing:sell, price:800});
    assert.deepEqual(rows.find(x => x.id === art),
      {kind:"QBX-721", id:art, name:"Orbit", symbol:"ORB", serial:17, digest, listing:list, delegate:null});
    assert.equal(db.portfolio(b).entries.find(x => x.id === token).units, 2000);
    const fork = db.accept(build(parent, b, [], time));
    db.accept(build(db.meta(fork.id), b, [], time));
    assert.deepEqual(db.portfolio(a).entries, stable.entries);
    assert.equal(db.portfolio(b).entries.length, 1);
    assert.equal(db.audit().pending, 4);
    commit(db.template().txs);
    assert.deepEqual(db.portfolio(a).entries, rows);
    submit(["cancel", sell]);
    submit(["cancel", list]);
    submit(["move", art, 17, b]);
    commit(db.template().txs);
    assert.equal(db.portfolio(a).entries.length, 2);
    assert.equal(db.portfolio(a).entries.find(x => x.id === token).units, 2500);
    assert.deepEqual(db.portfolio(b).entries.filter(x => x.kind === "QBX-721").map(x => x.serial), [17,18]);
    db.audit();
  });

  test("73 NFTs page correctly across upgrades, restarts and a same-height switch", t => {
    const root = mkdtempSync(join(tmpdir(), "qbx-portfolio-"));
    const file = join(root, "fixture.sqlite");
    let db = new Ledger(file);
    t.after(() => { db.close(); rmSync(root, {recursive:true, force:true}); });
    const time = clock() - 300;
    db.accept(build(db.head, a, [], time));
    const first = actionTx(key, ["collection", "Pebbles", "PEB", 80], 0);
    const art = txid(first);
    const txs = [first, ...Array.from({ length: 76 }, (_, n) =>
      actionTx(key, ["mint", art, n+1, n < 73 ? b : a, digest], n+1))];
    while (txs.length) db.accept(build(db.head, miner, txs.splice(0, 24), time));
    const base = db.head;
    const branches = [build(base, a, [], time), build(base, b, [], time)];
    if (blockId(branches[0]) < blockId(branches[1])) branches.reverse();
    db.accept(branches[0]);
    function readAll() {
      const serials = [];
      let cursor = null;
      for (const size of [24,24,24,1]) {
        const p = db.portfolio(b, cursor);
        assert.equal(p.entries.length, size);
        assert.equal(p.hash, db.head.id);
        serials.push(...p.entries.map(x => x.serial));
        cursor = p.next;
      }
      assert.equal(cursor, null);
      assert.deepEqual(serials.sort((x,y) => x-y), Array.from({length:73}, (_,i) => i+1));
    }
    readAll();
    const before = db.portfolio(b);
    assert.throws(() => db.portfolio(a, before.next), /invalid_cursor/);
    assert.throws(() => db.portfolio(b, before.next + "A"), /invalid_cursor/);
    assert.throws(() => db.portfolio(b, ""), /invalid_cursor/);
    // A previous kit had the same state rows and no owner index.
    db.db.exec("DROP INDEX holdings_by_owner");
    db.close();
    db = new Ledger(file, true);
    readAll();
    db.close();
    db = new Ledger(file);
    readAll();
    assert.ok(db.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='holdings_by_owner'").get());
    assert.deepEqual(db.portfolio(b), before);
    db.accept(branches[1]);
    assert.equal(db.head.height, before.height);
    assert.notEqual(db.head.id, before.hash);
    assert.throws(() => db.portfolio(b, before.next), /stale_cursor/);
    readAll();
  });

  test("local CLI, SDK and HTTP agree across two nodes with tip-bound pages", async t => {
    const net = await cluster();
    t.after(() => net.close());
    await net.start(1);
    await net.start(2);
    const api = await startApi(net.dir(2));
    try {
      const client = createClient(api.origin);
      const cli = (...args) => JSON.parse(execFileSync(process.execPath,
        ["portfolio.mjs", net.dir(1), ...args],
        { cwd:new URL("../", import.meta.url), encoding:"utf8", timeout:15000 }));
      await net.mine(1, a);
      const make = actionTx(key, ["collection", "Leaves", "LF", 30], 0);
      const id = txid(make);
      const txs = [make, ...Array.from({length:25}, (_,i) =>
        actionTx(key, ["mint", id, i + 1, b, digest], i + 1))];
      for (const tx of txs) await net.rpc(1, "submit", {tx});
      await net.mine(1, miner);
      await net.matched([1,2], 2);
      const page = await client.portfolio(checkedAddress(b));
      assert.equal(page.network, CHAIN);
      assert.equal(page.entries.length, 24);
      assert.equal(page.address, b);
      assert.equal(page.checked, checkedAddress(b));
      assert.deepEqual(page, cli(b));
      assert.deepEqual(page, await net.rpc(1, "portfolio", { address:b }));
      const last = await client.portfolio(b, page.next);
      assert.equal(last.entries.length, 1);
      assert.equal(last.next, null);
      assert.deepEqual(last, cli(checkedAddress(b), page.next));
      assert.throws(() => client.portfolio(b, "?query"), /invalid_cursor/);
      await assert.rejects(client.portfolio(a, page.next), {status:400, message:"invalid_cursor"});
      await assert.rejects(client.portfolio(checkedAddress(b).replace("qbx7","qbx6")), {status:400});
      await net.mine(1, miner);
      await net.matched([1,2], 3);
      await assert.rejects(client.portfolio(b, page.next), {status:409, message:"stale_cursor"});
      assert.equal((await client.portfolio(b)).height, 3);
    } finally { await api.close(); }
  });
}
