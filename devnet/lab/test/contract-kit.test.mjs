import test from "node:test";
import assert from "node:assert/strict";
import { setEnvironmentData } from "node:worker_threads";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { draft, quote, scenario, simulate, fixtureId } from "../contract-kit.mjs";
setEnvironmentData("qbx-devnet", 7);
const { CHAIN, addr, pubkey, actionTx, clock, FUTURE } = await import("../protocol.mjs");
const { cluster, run, until } = await import("./cluster.mjs");

test("VM1 templates are deterministic, use fresh data and obey their limits", () => {
  const counter = scenario("capped");
  const original = structuredClone(counter);
  const a = simulate(counter);
  assert.equal(a.contract.data.slots[0],35);
  assert.equal(a.account.balance,a.steps[0].balance - a.steps[1].fee - a.steps[2].fee);
  assert.deepEqual(counter,original);
  assert.deepEqual(a,simulate(counter));
  a.contract.data.code[0] = 123;
  assert.equal(draft("capped").action[2][0],"OWNER");
  assert.deepEqual(simulate(scenario("register")).contract.data.slots.slice(0,3),[10,102,2]);
  const vest = simulate(scenario("vesting"));
  assert.equal(vest.contract.balance,70);
  assert.equal(vest.contract.data.slots[0],30);
  assert.equal(vest.account.balance,100000 - vest.fees - 70);
  const bad = scenario("capped");
  bad.actions.push(["call",fixtureId,966,35]);
  const failed = simulate(bad);
  assert.equal(failed.ok,false);
  assert.equal(failed.steps.at(-1).reason,"contract assertion");
  assert.deepEqual(failed.account,simulate(original).account);
  assert.deepEqual(failed.contract,simulate(original).contract);
  assert.equal(failed.fees,a.fees);
});

test("VM1 preflight discards a late failure and tracks refunds to another issuer", () => {
  const input = scenario("capped");
  input.actions = [["deploy","Refund",["A","REFUND","B","SET0","B","ASSERT"]],["fund",fixtureId,90]];
  const {contract} = simulate(input);
  const call = {network:input.network, sender:"b".repeat(64), nonce:19, balance:4000, height:177,
    contract, actions:[["call",fixtureId,10,0]]};
  const failed = simulate(call);
  assert.equal(failed.ok,false);
  assert.equal(failed.creditedToOtherIssuer,0);
  assert.deepEqual(failed.contract,contract);
  assert.deepEqual(failed.account,{nonce:19,balance:4000});
  call.actions[0][3] = 1;
  const success = simulate(call);
  assert.equal(success.ok,true);
  assert.equal(success.contract.balance,80);
  assert.equal(success.creditedToOtherIssuer,10);
  assert.equal(success.account.balance,4000-success.fees);
  assert.equal(contract.balance,90);
  assert.throws(() => simulate({...call,network:"QBX-devnet-v6"}));
  assert.throws(() => simulate({...call,actions:[["call","e".repeat(64),10,1]]}));
  assert.throws(() => simulate({...call,actions:[["call",fixtureId,0,2**53]]}));
  assert.throws(() => simulate({...call,actions:Array(65).fill(["call",fixtureId,0,1])}));
  assert.throws(() => simulate({...call,contract:{...contract, data:{...contract.data,code:["RESET"]}}}));
});

test("unsigned requests match the Core 0.7 CLI quote and refuse overwrite", t => {
  const temp = mkdtempSync(join(tmpdir(),"qbx-vm1-"));
  t.after(() => rmSync(temp,{recursive:true,force:true}));
  const cli = join(import.meta.dirname,"../contract-kit.mjs");
  const kit = (...args) => JSON.parse(execFileSync(process.execPath,[cli,...args],
    {encoding:"utf8",timeout:10000}));
  for (const name of ["capped","register","vesting"]) {
    const file = join(temp, name+".json");
    const request = kit("draft",name,file);
    assert.deepEqual(quote(request),run("quote",file));
    assert.deepEqual(request,draft(name,CHAIN));
    assert.equal(spawnSync(process.execPath,[cli,"draft","register",file]).status,1);
    assert.deepEqual(JSON.parse(readFileSync(file,"utf8")),request);
    const data = kit("scenario",name);
    const testFile = file+".fixture";
    writeFileSync(testFile,JSON.stringify(data));
    assert.deepEqual(kit("simulate",testFile),kit("demo",name));
    data.balance = 0;
    writeFileSync(testFile,JSON.stringify(data));
    assert.equal(spawnSync(process.execPath,[cli,"simulate",testFile]).status,2);
    data.network = "QBX-devnet-v6";
    writeFileSync(testFile,JSON.stringify(data));
    assert.equal(spawnSync(process.execPath,[cli,"simulate",testFile]).status,1);
  }
});

test("two local peers reproduce the SDK fees, nonces, slots and confirmed contract state", async () => {
  const net = await cluster(2);
  try {
    await net.start(1);
    await net.start(2);
    const key = generateKeyPairSync("ml-dsa-87").privateKey;
    const sender = addr(pubkey(key));
    await net.mine(1,sender);
    await net.matched([1,2],1);
    const balance = async () => {
      const {balance,nonce} = await net.rpc(2,"balance",{address:sender});
      return {balance,nonce};
    };
    const input = {...scenario("register",CHAIN), sender, ...await balance(), height:2};
    const predicted = simulate(input);
    let id;
    for (const [index,action] of input.actions.entries()) {
      if (index) action[1] = id;
      const tx = actionTx(key,action,index);
      assert.equal(predicted.steps[index].fee,tx.fee);
      const receipt = await net.rpc(1,"submit",{tx});
      assert.ok(receipt.added);
      if (!index) id = receipt.id;
      const previous = (await net.status(1)).head.time;
      await until(() => previous < clock() + FUTURE, "next eligible timestamp", 5000);
      await net.mine(1,"c".repeat(64));
      await net.matched([1,2],index+2);
      assert.equal((await balance()).balance,predicted.steps[index].balance);
    }
    const current = async () => (await net.rpc(2,"state",{prefix:"asset:"+id})).entries[0];
    const contract = await current();
    assert.deepEqual(contract,{...predicted.contract,key:"asset:"+id});
    assert.deepEqual(await balance(),predicted.account);
    const actual = {network:CHAIN, contract, sender, ...await balance(), height:5,
      actions:[["call",id,99,1]]};
    assert.equal(simulate(actual).ok,false);
    await assert.rejects(net.rpc(1,"submit",{tx:actionTx(key,actual.actions[0],actual.nonce)}),/assertion/);
    assert.deepEqual(await current(),contract);
    assert.deepEqual(await balance(),predicted.account);
    assert.equal((await net.rpc(2,"audit")).transactions,3);
  } finally { await net.close(); }
});
