import test from "node:test";
import assert from "node:assert/strict";
import { setEnvironmentData } from "node:worker_threads";
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
setEnvironmentData("qbx-devnet", 7);
const { CHAIN, CAP, addr, pubkey, actionTx, txid, build, clock } = await import("../protocol.mjs");
const { Ledger } = await import("../ledger.mjs");
const { rehearse, draftStep, example, matchReceipts } = await import("../asset-kit.mjs");
const kit = join(import.meta.dirname, "../asset-kit.mjs");
const run = (...args) => JSON.parse(execFileSync(process.execPath, [kit, ...args],
  {encoding: "utf8", timeout: 10000}));
const status = (...args) => spawnSync(process.execPath, [kit, ...args], {timeout: 10000}).status;
const tmp = t => {
  const dir = mkdtempSync(join(tmpdir(), "qbx-asset-kit-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return dir;
};
const lookup = (report, key) => report.entries.find(e => e.key === key)?.data;
const extend = (plan, sender, ...actions) =>
  plan.steps.push(...actions.map(action => ({sender, action})));

test("13-step mixed plan preserves inputs, tracks costs and emits readable references", () => {
  const plan = example();
  const copy = structuredClone(plan);
  const [issuer, buyer] = plan.accounts.map(a => a.address);
  const r = rehearse(plan);
  assert.deepEqual(plan, copy);
  assert.deepEqual(r, rehearse(plan));
  assert.equal(r.steps.length, 13);
  assert.equal(r.fees, 7768);
  assert.equal(r.steps[6].debit, 900 + r.steps[6].fee);
  assert.equal(r.accounts.reduce((sum, a) => sum + a.balance, r.fees), 200000);
  assert.equal(lookup(r,"asset:@1").supply, 9990);
  assert.equal(lookup(r,"units:@1:" + issuer), 9670);
  assert.equal(lookup(r,"units:@1:" + buyer), 320);
  assert.equal(lookup(r,"allow:@1:" + issuer + ":" + buyer), 20);
  assert.equal(lookup(r,"nft:@8:1").owner, buyer);
  assert.equal(lookup(r,"asset:@12").slots[0], 25);
  assert.equal(r.entries.some(e => e.key.startsWith("offer:")), false);
  extend(plan, buyer, ["list", "@8", 1, 125]);
  const locked = rehearse(plan);
  assert.equal(lookup(locked,"nft:@8:1").listing, "@14");
  assert.equal(lookup(locked,"offer:@14").asset, "@8");
  extend(plan, buyer, ["cancel","@14"], ["delegate","@8",1,issuer]);
  extend(plan, issuer, ["move","@8",1,issuer], ["pay",buyer,12], ["fund","@12",130]);
  const moved = rehearse(plan);
  assert.equal(moved.ok, true);
  assert.equal(lookup(moved,"nft:@8:1").owner, issuer);
  assert.equal(lookup(moved,"nft:@8:1").delegate, null);
  assert.equal(moved.entries.find(e => e.key === "asset:@12").balance,130);
});

test("reverted purchase, duplicate mint, wrong allowance and late VM error roll back one step", () => {
  for (const [index, field, value, reason] of [
    [6, 2, 901, "offer price"], [3, 4, 101, "allowance"], [12, 2, 1001, "contract assertion"],
  ]) {
    const plan = example();
    const prefix = rehearse({...plan, steps: plan.steps.slice(0,index)});
    plan.steps[index].action[field] = value;
    const r = rehearse(plan);
    assert.equal(r.ok, false);
    assert.equal(r.steps.length, index + 1);
    assert.equal(r.steps.at(-1).reason, reason);
    assert.equal(r.fees, prefix.fees);
    assert.deepEqual(r.accounts, prefix.accounts);
    assert.deepEqual(r.entries, prefix.entries);
    assert.throws(() => draftStep(plan,1), /plan reverted/);
  }
  const plan = example();
  plan.steps.push(plan.steps[8]);
  assert.equal(rehearse(plan).steps.at(-1).reason, "mint denied");
});

test("rejects foreign networks, unsafe quantities, extra fields, raw IDs and invalid step links", () => {
  for (const amend of [
    p => {p.network = "QBX-devnet-v6";}, p => {p.accounts.push(p.accounts[0]);},
    p => {p.accounts[0].balance = CAP;}, p => {p.accounts[0].nonce = 2 ** 53;},
    p => {p.steps[0].sender = "c".repeat(64);}, p => {p.height = Number.MAX_SAFE_INTEGER;},
    p => {p.steps = Array(65).fill(p.steps[0]);}, p => {p.steps[1].action[1] = "@2";},
    p => {p.steps[1].action[1] = "@01";}, p => {p.steps[1].action[1] = "0".repeat(64);},
    p => {p.steps[1].fee = 0;}, p => {p.steps[1].action[2] = "@1";},
    p => {p.steps[8].action[4] = "not-a-digest";},
  ]) {
    const plan = example();
    amend(plan);
    assert.throws(() => rehearse(plan));
  }
  assert.throws(() => draftStep(example(), 2), /receipt count/);
  assert.throws(() => draftStep(example(), 0), /step/);
});

test("unsigned draft CLI, metadata digest, rejection codes and no overwrite across profiles", t => {
  const dir = tmp(t), file = join(dir, "plan.json"), out = join(dir, "request.json");
  const plan = run("example",file);
  assert.deepEqual(run("demo"), run("check", file));
  const request = run("draft", file, "1", out);
  assert.deepEqual(request, {network: CHAIN, action: plan.steps[0].action});
  assert.equal(status("draft", file, "1", out), 1);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), request);
  assert.equal(status("draft", file, "2", out + ".missing"), 1);
  writeFileSync(file, "Orbit #1");
  assert.equal(run("digest", file).digest, plan.steps[8].action[4]);
  writeFileSync(file, Buffer.alloc(65537));
  assert.equal(status("check", file), 1);
  plan.accounts[0].balance = 0;
  writeFileSync(file, JSON.stringify(plan));
  assert.equal(status("check", file), 2);
  for (const profile of ["standard", "capacity", "rapid", "velocity"]) {
    const env = {...process.env,QBX_PROFILE:profile};
    const result = JSON.parse(execFileSync(process.execPath, [kit, "demo"], {env,timeout:10000}));
    assert.equal(result.network,"QBX-devnet-v7" + (profile === "standard" ? "" : "-" + profile));
    assert.equal(result.ok,true);
    if (result.network !== CHAIN)
      assert.equal(spawnSync(process.execPath,[kit,"check",file],{env,timeout:10000}).status,1);
  }
});

test("real Core ledger matches every simulated step, signed dependency, holding and total", t => {
  const dir = tmp(t), planFile = join(dir,"plan.json"), draftFile = join(dir,"unsigned.json");
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  const keys = new Map(Array.from({length: 2}, () => {
    const key = generateKeyPairSync("ml-dsa-87").privateKey;
    return [addr(pubkey(key)), key];
  }));
  const addresses = [...keys.keys()];
  const plan = example(...addresses);
  const producer = "c".repeat(64);
  const nextBlock = who => db.accept(build(db.head, who, db.template().txs, clock() - 300));
  for (const a of plan.accounts) {
    nextBlock(a.address);
    a.balance = db.balance(a.address).balance;
  }
  writeFileSync(planFile, JSON.stringify(plan));
  const predicted = rehearse(plan), receipts = [];
  for (const row of predicted.steps) {
    const request = draftStep(plan, row.number, receipts);
    if (row.number === 11) {
      assert.deepEqual(run("draft",planFile,"11",draftFile,dir), request);
      const quote = JSON.parse(execFileSync(process.execPath, [
        join(import.meta.dirname, "../qbx7.mjs"),"quote",draftFile,
      ], {timeout:10000}));
      assert.equal(quote.fee, row.fee);
      assert.equal(quote.debit, row.debit);
      assert.deepEqual(request.action, ["buy",receipts[9].id,1500]);
    }
    const tx = actionTx(keys.get(row.sender), request.action, row.nonce);
    assert.equal(tx.fee, row.fee);
    const {id} = db.submit(tx);
    nextBlock(producer);
    assert.equal(db.head.height, row.height);
    assert.deepEqual(db.balance(row.sender), {balance: row.balanceAfter, nonce: row.nonce + 1});
    receipts.push(db.receipt(id));
    writeFileSync(join(dir,row.number + ".json"), JSON.stringify(receipts.at(-1)));
  }
  assert.equal(db.audit().transactions, 13);
  assert.equal(db.audit().pending, 0);
  for (const {address,...account} of predicted.accounts) assert.deepEqual(db.balance(address),account);
  assert.equal(db.contractState().entries.length, predicted.entries.length);
  for (const {key,...entry} of predicted.entries) {
    const actualKey = key.replace(/@(\d+)/, (_, n) => receipts[Number(n)-1].id);
    assert.deepEqual(db.entry("@" + actualKey), entry);
  }
  const matched = matchReceipts(plan, receipts);
  assert.deepEqual(run("match",planFile,dir), matched);
  assert.deepEqual(matched.ids, receipts.map(r => r.id));
  const first = receipts[0];
  const changed = actionTx(keys.get(addresses[0]), ["token","Orbit","ORB",2,1234], 0);
  for (const patch of [
    {state:"pending"}, {id:"0".repeat(64)}, {height:first.height+1}, {confirmations:0},
    {tx:{...first.tx, sig:"0".repeat(first.tx.sig.length)}}, {tx:changed,id:txid(changed)},
  ]) assert.throws(() => draftStep(plan,2,[{...first,...patch}]));
});
