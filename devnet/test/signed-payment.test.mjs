import { test } from "node:test";
import assert from "node:assert/strict";
import { createVault,openVault,sign } from "../core/vault.mjs";
import { NETWORK } from "../core/network.mjs";
import { inspectSigned,checkedSubmission } from "../core/signed-payment.mjs";
const pass=crypto.randomUUID(), wallet=await createVault(pass);
const pair=await openVault(wallet,pass);
const tx=sign(pair,"e".repeat(64),100,1);
pair.secretKey.fill(0);
const blob=x=>new Blob([JSON.stringify(x)]);
const account={address:wallet.address,balance:102,nonce:1};
test("local verification precedes any address lookup, no secret or signed bytes sent on read",async()=>{
  let reads=0;
  async function lookup(query,body) {
    reads++;
    assert.equal(body,undefined);
    assert.deepEqual(query,{account:wallet.address});
    return {account,network:NETWORK};
  }
  for(const file of [blob({...tx,nonce:2}),blob({...tx,chain:"QBX-devnet-v7"}),blob(wallet),
    blob({...tx,amount:2}),blob({...tx,extra:1}),new Blob(['{"amount":1,',JSON.stringify(tx).slice(1)]),new Blob(["x".repeat(16385)])])
    await assert.rejects(inspectSigned(file,lookup));
  assert.equal(reads,0);
  const review=await inspectSigned(blob(tx),lookup);
  assert.equal(reads,1);
  assert.deepEqual(checkedSubmission(review,account),tx);
});
test("review requires fresh state and matching ID, sender, amount and unexpired confirmation",async()=>{
  const item=await inspectSigned(blob(tx),async()=>({network:NETWORK,account}));
  assert.throws(()=>checkedSubmission(item,{...account,balance:99}),/balance/);
  assert.throws(()=>checkedSubmission(item,{...account,nonce:2}),/nonce/);
  for(const patch of [{id:"x"},{from:"0".repeat(64)},{amount:1},{expires:Infinity},{network:"test"}])
    assert.throws(()=>checkedSubmission({...item,...patch},account));
  assert.throws(()=>checkedSubmission(item,account,item.expires));
  assert.throws(()=>checkedSubmission(item,account,item.expires-120001));
});
