import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtempSync, rmSync} from "node:fs";
import {buildSync} from "esbuild";
import {execFileSync} from "node:child_process";

test("white paper models every subsidy era and each Core release profile", t => {
  const temp=mkdtempSync(join(tmpdir(),"qbx-paper-"));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const outfile=join(temp,"paper.cjs");
  buildSync({entryPoints:["app/CorePaper.jsx"],outfile,bundle:true,jsx:"automatic",
    platform:"node",format:"cjs",define:{"process.env.NODE_ENV":'"production"'}});
  const {schedule,paperProfiles}=createRequire(import.meta.url)(outfile);
  assert.equal(paperProfiles.length,4);
  assert.equal(schedule.length,34);
  assert.equal(schedule.at(-1).total,2099999997690000n);
  assert.equal(schedule.at(-1).reward,0n);
  for(const [profile,seconds,maxTx,kib,future] of paperProfiles) for(const version of ["6","7"]) {
    const spec=JSON.parse(execFileSync(process.execPath,["lab/release-check.mjs","spec",version],
      {encoding:"utf8",timeout:20000,env:{...process.env,QBX_PROFILE:profile}}));
    assert.deepEqual([spec.spacingSeconds,spec.maxTx,spec.maxBytes,spec.futureSeconds],
      [seconds,maxTx,kib*1024,future]);
    assert.equal(spec.firstZeroRewardHeight,schedule.at(-1).start);
    assert.deepEqual(spec.eras,schedule.slice(0,-1).map(({start,end,reward})=>({
      first:start,last:end,rewardAtoms:String(reward)
    })));
    assert.equal(spec.scheduledAtoms,String(schedule.at(-1).total));
    assert.equal(spec.mainnetReady,false);
  }
});
