import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  block, supply, proposal, decimal, consensus, proof, work, retarget, prefer,
  timeStatus, anchor, advance, charge, settlement,
} from "../review/candidate.mjs";
import { subsidy, UNIT, CAP, PERIOD } from "../lab/protocol.mjs";
import { feeFor } from "../lab/vm.mjs";

test("proposed ten-second subsidy preserves each original era and all 60-block groups",()=>{
  let total=0n;
  for(let era=0;era<33;era++){
    const start=BigInt(era*PERIOD)*60n, rate=BigInt(subsidy(era*PERIOD+1));
    assert.equal(supply(start),total);
    let sum=0n;
    for(let i=1n;i<=60n;i++){
      const delta=block(start+i).subsidy;
      assert.ok(delta===rate/60n || delta===(rate+59n)/60n);
      sum+=delta;
      assert.equal(sum,rate*i/60n);
      assert.equal(block(start+i+60n*BigInt(PERIOD-1)).subsidy,delta);
    }
    assert.equal(sum,rate);
    total+=BigInt(PERIOD)*rate;
    assert.equal(supply(start+60n*BigInt(PERIOD)),total);
  }
  assert.equal(BigInt(CAP)-total,2310000n);
  assert.equal(decimal(total),"20999999.9769");
});
test("exact allocation, year-one timing and fee-only era are independent of test balances",()=>{
  const terminal=415800000n;
  assert.equal(supply(0n),0n);
  assert.deepEqual([1n,2n,3n].map(h=>block(h).subsidy),[83333333n,83333333n,83333334n]);
  assert.equal(supply(60n),50n*BigInt(UNIT));
  assert.equal(decimal(supply(3153600n)),"2628000");
  assert.equal(block(terminal).subsidy,1n);
  const fee=BigInt(feeFor(["pay","a".repeat(64),UNIT]));
  assert.equal(fee,268n);
  const b=block(terminal+1n,fee);
  assert.equal(b.producer,fee);
  assert.equal(b.subsidy,0n);
  assert.equal(b.issued,supply(terminal));
  assert.equal(b.issued,supply(10n**20n));
  for (const bad of [2.4,1,-1n,"2"]) assert.throws(()=>block(bad));
  assert.throws(()=>block(10n,-2n));
  assert.throws(()=>block(0n,1n));
});
test("the published model matches the review source, contains no live identity and cannot activate",()=>{
  const data=JSON.parse(readFileSync("review/issuance-proposal.json","utf8"));
  assert.deepEqual(data,proposal());
  assert.equal(createHash("sha256").update(JSON.stringify(data.rules)).digest("hex"),data.sha256);
  for(const name of ["activation","genesis","networkId"]) assert.equal(data.rules[name],null);
  assert.equal(data.rules.mainnetReady,false);
  assert.equal(data.rules.carryOverFromTestnets,false);
  assert.equal(data.rules.initialAllocationAtoms,"0");
  assert.equal(data.boundaries.length,33);
  assert.equal(data.rules.blocksPerEra,"12600000");
});

const low = 2n ** 256n, start = 2n ** 488n, high = 2n ** 492n;
const hex = n => n.toString(16).padStart(128, "0");

test("v2 pins the prior economic model, actual VM bytes and no production identity", () => {
  const d = consensus(), v1 = proposal();
  assert.deepEqual(JSON.parse(readFileSync("review/consensus-proposal-v2.json")), d);
  assert.equal(d.sha256, createHash("sha256").update(JSON.stringify(d.rules)).digest("hex"));
  assert.equal(d.rules.parentRulesSHA256, v1.sha256);
  assert.equal(d.rules.status, "review-only");
  assert.equal(d.rules.mainnetReady, false);
  assert.equal(d.rules.productionKeys, 0);
  for (const key of ["activation", "genesis", "productionTarget", "networkId"]) assert.equal(d.rules[key], null);
  const digest = createHash("sha256").update(readFileSync("lab/vm.mjs")).digest("hex");
  assert.equal(d.rules.execution.vmSHA256, digest);
  assert.deepEqual(d.vectors, v1.vectors);
  assert.deepEqual(d.boundaries, v1.boundaries);
  assert.ok(readFileSync("review/LAUNCH-CANDIDATE.md", "utf8").includes(d.sha256));
});

test("full-width proof comparison, non-power-of-two targets and work bounds", () => {
  for (const t of [low, low+1n, start, start+1n, high]) {
    assert.ok(proof(hex(t-1n), t));
    assert.ok(!proof(hex(t), t));
    assert.ok(!proof(hex(t+1n), t));
    assert.ok(work(t)*t <= 2n**512n);
    assert.ok((work(t)+1n)*t > 2n**512n);
  }
  assert.equal(work(start), 2n**24n);
  assert.equal(work(low), 2n**256n);
  for (const t of [0n, low-1n, high+1n, Number(start), String(start)]) assert.throws(() => work(t));
  for (const id of ["1", "f".repeat(129), "A".repeat(128), "q".repeat(128), null])
    assert.throws(() => proof(id, start));
});

test("retarget uses the full parent window and a single floored ratio", () => {
  assert.equal(retarget(start, 599n), start / 2n);
  assert.equal(retarget(start+1n, 600n), start / 2n);
  assert.equal(retarget(start, 601n), start * 601n / 1200n);
  assert.equal(retarget(start+1n, 1200n), start+1n);
  assert.equal(retarget(start+1n, 2399n), (start+1n)*2399n / 1200n);
  assert.equal(retarget(start, 2401n), start * 2n);
  assert.equal(retarget(high, 2400n), high);
  assert.equal(retarget(low, 600n), low);
  assert.throws(() => retarget(start, -1n));
  let p = anchor(10000n);
  for (let h=1n; h<=241n; h++) {
    const time = p.time + (h <= 120n ? 5n : 20n);
    const t = h <= 120n || h === 241n ? start : start / 2n;
    p = advance(p, {height:h, time, t, id:hex(h)}, time);
    assert.equal(p.next, h < 120n || h >= 240n ? start : start/2n);
    if (h === 120n || h === 240n) assert.equal(p.start, p.time);
  }
  assert.equal(p.work, 121n * work(start) + 120n * work(start/2n));
});

test("clock deferral can be retried while invalid heights, targets and times fail", () => {
  const p = Object.freeze(anchor(2000n));
  const child = {height:1n, time:2006n, t:start, id:hex(1n)};
  assert.equal(timeStatus(2000n,2000n,2000n), "invalid");
  assert.equal(timeStatus(2000n,2005n,2000n), "accept");
  assert.throws(() => advance(p, child, 2000n), /defer/);
  const clean = advance(p, child, 2001n);
  assert.equal(clean.height, 1n);
  assert.equal(p.height, 0n);
  for (const bad of [{height:2n}, {t:start+1n}, {time:2000n},
    {time:2n**53n}, {id:hex(start)}, {time:2001}])
    assert.throws(() => advance(p, {...child, ...bad}, 2001n));
  assert.throws(() => advance({...p, start:2001n}, child, 2001n), /window/);
  assert.throws(() => timeStatus(2000n,2001n,-1n));
});

test("a stronger shorter branch wins, equal work selects smaller digest, equality remains stable", () => {
  const {forks, paths} = consensus();
  assert.deepEqual(forks.map(f => f.preferA), [true,false,true,false,false]);
  const [a,b] = paths.slice(1,3).map(p => p.checkpoints.at(-1));
  assert.ok(BigInt(a.height)<BigInt(b.height));
  assert.ok(BigInt(a.work)>BigInt(b.work));
  const tip = {work:2n**512n, id:hex(10n)};
  assert.ok(prefer(tip, {work:tip.work-1n, id:hex(9n)}));
  assert.ok(prefer(tip, {...tip, id:hex(11n)}));
  assert.ok(!prefer(tip, tip));
  assert.throws(() => prefer(tip, {...tip, work:-1n}));
});

test("the 17 action fees transfer to the producer once and create zero extra supply", () => {
  const {charges} = consensus();
  assert.equal(new Set(charges.map(c=>c.action[0])).size, 17);
  let feeTotal = 0n;
  for (const {action, bytes, fee, debit} of charges) {
    const tag=action[0];
    const expected=100+2*bytes+({token:1000,collection:1000,deploy:1000,call:640}[tag] ?? 0);
    assert.equal(expected, Number(fee));
    assert.equal(Number(debit), expected + (["fund","buy","pay"].includes(tag) ? action[2] : 0));
    feeTotal += BigInt(fee);
  }
  const h=415800001n;
  const payout=settlement(h, charges.map(c=>c.action), 250000);
  assert.equal(payout.fees, feeTotal);
  assert.equal(payout.producer, feeTotal);
  assert.equal(payout.issued, supply(h-1n));
  assert.equal(settlement(h, [], 700).producer, 0n);
  assert.throws(() => charge(["pay","a".repeat(64),CAP]), /debit/);
});

test("review limits include the last byte, action slot and block slot", () => {
  const code=Array.from({length:32}, () => [1111111,"SET4"]).flat();
  const action=["deploy","x".repeat(17),code];
  assert.equal(charge(action).bytes, 512);
  assert.throws(() => charge(["deploy","x".repeat(18),code]), /action size/);
  assert.throws(() => charge(["deploy","X",["ADD"]]), /stack underflow/);
  const full = Array(64).fill(action);
  assert.equal(settlement(1n,full,983040).fees,64n*2124n);
  assert.throws(() => settlement(1n,full,983041), /limits/);
  assert.throws(() => settlement(1n,[...full,action],983040), /limits/);
  assert.throws(() => settlement(0n,[action],15500), /genesis/);
});

test("independent Python calculations accept fresh vectors and reject altered rule or result", () => {
  const run = d => spawnSync("python3", ["-B","review/verify-candidate.py","-"], {
    encoding:"utf8", input:JSON.stringify(d), timeout:10000,
  });
  const clean=run(consensus());
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /PASS/);
  for (const change of [
    d=>d.rules.mainnetReady=true,
    d=>d.adjustments[7].next=hex(start),
    d=>d.paths[0].checkpoints[1].work="1",
    d=>d.proofs[1].pass=true,
    d=>d.times[4].status="accept",
    d=>d.vectors[2].producer="0",
    d=>d.charges[0].fee="10",
    d=>d.forks[2].preferA=false,
  ]) {
    const d=consensus();
    change(d);
    const result=run(d);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Mismatch/);
  }
});
