import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { consensus, prefer, supply } from "../review/candidate.mjs";
import { adjust, compare } from "../review/difficulty.mjs";

const report = compare();
const histories = profile => Object.fromEntries(profile.histories.map(h=>[h.scenario,h]));

test("Offline comparison is exact, has no activation and matches all v2 adjustments",()=>{
  assert.deepEqual(report,JSON.parse(readFileSync("review/difficulty.json","utf8")));
  assert.equal(report.mainnetReady,false);
  const parent=consensus();
  for(const vector of parent.adjustments) {
    assert.equal(adjust("v2",BigInt("0x"+vector.t),BigInt(vector.elapsed)),BigInt("0x"+vector.next));
  }
  for(const {rules} of report.options) {
    assert.equal(rules.parentSHA256,parent.sha256);
    assert.equal(rules.activation,null);
    assert.equal(rules.productionTarget,null);
    const cap=1n<<BigInt(rules.maxPower), min=1n<<256n;
    const goal=BigInt(rules.blocks*10);
    const run=(target,span)=>adjust(rules.name,target,span);
    assert.equal(run(min,0n),min);
    assert.equal(run(cap,3n*goal),cap);
    assert.equal(run(cap-1n,goal/2n-1n),cap/2n-1n);
    assert.equal(run(min,goal*2n+1n),2n*min);
    for(const [target,span] of [[cap+1n,goal],[min-1n,goal],[min,-1n],[min,1n<<53n],[min,1],[0,goal]]) {
      assert.throws(()=>run(target,span),RangeError);
    }
  }
  assert.throws(()=>adjust("constructor",1n<<488n,1n),RangeError);
});

test("Low work rates expose the cost of each limit and the remaining floor",()=>{
  for(const profile of report.options) {
    const {name,blocks}=profile.rules;
    const h=histories(profile), baseline=name==="v2";
    assert.equal(profile.minWork,baseline?"1048576":"262144");
    assert.equal(h.steady.onTime,1920/blocks);
    for(const k of ["steady","fast","sixteenth","recovery"]) assert.equal(+h[k].last,blocks*10);
    for(const k of Object.values(h)) assert.equal(k.issued,String(supply(1920n)));
    assert.equal(+h.thirtySecond.last,blocks*(baseline?20:10));
    assert.equal(+h.sixtyFourth.last,blocks*(baseline?40:10));
    assert.equal(+h.belowLimit.last,blocks*(baseline?80:20));
    assert.equal(h.belowLimit.firstGoal,null);
    assert.deepEqual(h.sixtyFourth.firstGoal,baseline?null:{
      blocksBefore:blocks*6,secondsBefore:String(blocks*1260)
    });
  }
});

test("One-hour pause and alternating rates distinguish lag from convergence",()=>{
  for(const profile of report.options) {
    const {blocks}=profile.rules, h=histories(profile);
    assert.equal(+h.pause.peak,3600+10*blocks);
    assert.equal(h.pause.onTime,1920/blocks-2);
    assert.equal(+h.pause.last,10*blocks);
    const periodic=h["flip"+blocks];
    assert.equal(periodic.onTime,0);
    assert.equal(+periodic.last,blocks*2.5);
    assert.equal(+periodic.peak,blocks*20);
    if(blocks>30) assert.equal(h.flip30.onTime,1920/blocks-1);
  }
});

test("Each profile replays its own fork work from the shared parent",()=>{
  for(const profile of report.options) {
    const {longer,shorter,selected}=profile.fork;
    assert.equal(selected,"shorter");
    assert.ok(shorter.height<longer.height && BigInt(shorter.work)>BigInt(longer.work));
    assert.equal(BigInt(longer.work),240n*BigInt(profile.minWork));
    assert.equal(BigInt(shorter.issued),supply(BigInt(shorter.height)));
    const a={...shorter,work:BigInt(shorter.work)}, b={...longer,work:BigInt(longer.work)};
    assert.ok(prefer(a,b) && !prefer(b,a));
    assert.ok(prefer({...b,work:a.work},a));
  }
});

test("Independent arithmetic checks every trace, fork and review flag",()=>{
  const verify=data=>spawnSync("python3",["-B","review/difficulty.py","-"],{
    input:JSON.stringify(data),encoding:"utf8"
  });
  const result=verify(report);
  assert.equal(result.status,0,result.stderr);
  for(const edit of [
    x=>x.mainnetReady=true,
    x=>x.options[1].rules.activation=100,
    x=>x.options[2].histories[4].trace="0".repeat(64),
    x=>x.options[3].fork.shorter.next="1",
    x=>x.options[0].histories.reverse()
  ]) {
    const copy=structuredClone(report);
    edit(copy);
    assert.equal(verify(copy).status,1);
  }
});
