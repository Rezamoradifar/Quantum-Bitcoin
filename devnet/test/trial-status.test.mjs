import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

function check(state, code, label) {
  const root=mkdtempSync(join(tmpdir(),"qbx-observe-"));
  try {
    writeFileSync(join(root,"status.json"),JSON.stringify(state));
    const a=spawnSync("python3",["-B","test/trial-status.py",root],{encoding:"utf8",timeout:6000});
    assert.equal(a.status,code,a.stderr);
    const report=JSON.parse(a.stdout);
    assert.deepEqual(report.verifiedHours,[]);
    assert.equal(report.state,label);
    return report;
  } finally {rmSync(root,{recursive:true,force:true})}
}

const snap={format:2,network:"QBX-devnet-v7",mode:"72h",stage:"running",event:"heartbeat",
  round:0,probes:33,elapsedMs:991745,maxProbeGapMs:30169,passedHours:[],
  sha256:readFileSync("public/QBX-Core-0.7.0.sha256","utf8").split(" ")[0]};

test("a recent heartbeat alone cannot pass a time milestone",()=>{
  check({...snap,updated:new Date().toISOString()},2,"recent-heartbeat");
});
test("stale 41 and 42 snapshots are interrupted even when marked running",()=>{
  const past=new Date(Date.now()-125000).toISOString();
  for(const format of [undefined,2])check({...snap,format,updated:past},3,"interrupted");
});
test("a missing journal, future timestamp or wrong kit cannot pass",()=>{
  const updated=new Date().toISOString();
  check({...snap,updated,stage:"passed",event:"complete",passedHours:[24,72]},4,"unverified");
  check({...snap,updated:new Date(Date.now()+60000).toISOString()},4,"unverified");
  check({...snap,updated,sha256:"0".repeat(64)},4,"unverified");
});

test("release 42 is labelled separately and its kit must match its network",()=>{
  const state={...snap,updated:new Date().toISOString(),
    sha256:"74ca2fd64b87debaf8f6f90d83651e6be5b16043a993e39465dd40cd0aea2036"};
  const report=check(state,2,"recent-heartbeat");
  assert.equal(report.currentKit,snap.sha256===state.sha256);
  if (!report.currentKit) assert.equal(report.release,42);
  check({...state,network:"QBX-devnet-v6"},4,"unverified");
  check({...state,round:24,passedHours:[24]},4,"unverified");
  check({...state,round:72,stage:"interrupted",passedHours:[24,72]},4,"unverified");
});
