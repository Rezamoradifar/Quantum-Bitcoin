/**
 * Finite 24h / 72h local network trial. The 72h run checks both milestones.
 * node test/long-soak.mjs 7 72h /path/to/NEW-directory
 * "cycles" runs 72 disconnects with no hourly pacing.
 * "smoke" exercises the same recovery paths in seconds, never earns an hour milestone.
 * Prepare every synthetic block before starting the timer. No continuous miner.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, renameSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { setEnvironmentData } from "node:worker_threads";

const [version,mode,directory,...extra]=process.argv.slice(2);
assert.ok(["6","7"].includes(version) && ["smoke","cycles","24h","72h"].includes(mode) && directory && !extra.length,
  "Use / 用法: node test/long-soak.mjs <6|7> <smoke|cycles|24h|72h> NEW_FOLDER");
process.umask(0o077);
const out=resolve(directory);
mkdirSync(out,{mode:0o700});
const smoke=mode==="smoke", cycles=mode==="cycles";
const rounds=smoke ? 4 : cycles ? 72 : parseInt(mode,10);
const interval=cycles ? 0 : smoke ? 6000 : 3600000, step=smoke ? 1000 : 30000;
const temp=mkdtempSync(join(tmpdir(),"qbx-long-"));
const stem="QBX-Core-0."+version+".0", kit=join(temp,stem);
const path=join(import.meta.dirname,"../public",stem);
const hash=data=>createHash("sha256").update(data).digest("hex");
const state={format:2,mode,network:"QBX-devnet-v"+version,stage:"setup",requestedMs:rounds*interval,
  round:0,probes:0,elapsedMs:0,peakKiB:0,maxProbeGapMs:0,restarts:0,passedHours:[]};
function record(event) {
  state.updated=new Date().toISOString();
  const data=JSON.stringify({...state,event})+"\n";
  // Journal first, then replace the small read-only snapshot atomically.
  appendFileSync(join(out,"events.jsonl"),data);
  writeFileSync(join(out,"status.tmp"),data);
  renameSync(join(out,"status.tmp"),join(out,"status.json"));
  if(event!=="heartbeat")console.log(data.trim());
}
process.env.QBX_TRANSPORT="hybrid";
process.env.QBX_PROFILE="standard";
setEnvironmentData("qbx-devnet",Number(version));
let net,aborted=false;
const stopWait=new AbortController();
const abort=()=>{aborted=true;stopWait.abort()};
process.once("SIGTERM",abort);
process.once("SIGINT",abort);
try {
  const zip=readFileSync(path+".zip");
  state.sha256=hash(zip);
  assert.equal(readFileSync(path+".sha256","utf8").trim(),state.sha256+"  "+stem+".zip");
  const frozen=join(temp,stem+".zip");
  writeFileSync(frozen,zip);
  execFileSync("python3",["-B","-m","zipfile","-e",frozen,temp]);
  execFileSync("sha256sum",["--quiet","-c","SHA256SUMS"],{cwd:kit});
  const lib=f=>import(pathToFileURL(join(kit,f)).href);
  const {cluster,until,run}=await lib("test/cluster.mjs");
  const {CHAIN,GENESIS,UNIT,addr,pubkey,header,clock,payment,build,txid}=await lib("protocol.mjs");
  assert.equal(CHAIN,state.network);
  const dest="d".repeat(64), producer="e".repeat(64);
  // Fixed fixture with monotonically increasing historical timestamps.
  function fixture(){
    const keys=Array.from({length:3},()=>generateKeyPairSync("ml-dsa-87").privateKey);
    const senders=keys.map(k=>addr(pubkey(k)));
    const blocks=[],end=clock()-5;
    let parent=GENESIS;
    function next(miner,txs){
      const b=build(parent,miner,txs,end-(rounds+2-blocks.length)*600);
      parent=header(b,parent);
      blocks.push(b);
    }
    for(const a of senders)next(a,[]);
    for(let i=0;i<rounds;i++)next(producer,keys.map((k,j)=>payment(k,dest,(i+1)*(j+1),i)));
    return {blocks,senders};
  }
  const {blocks,senders}=fixture();
  const all=[1,2,3,4],last=4;
  net=await cluster(4,"discovery");
  const {rpc,status,start,stop,matched,dir}=net;
  for(const id of all)await start(id,{smallHeap:true});
  async function connected(){
    await until(async()=>(await Promise.all(all.map(status))).every(s=>s.peers.length===3&&
      s.transport==="hybrid"&&s.peers.every(p=>p.auth==="ml-dsa-87")),"mesh",45000);
  }
  await connected();
  for(let i=0;i<3;i++){
    await rpc(1,"publish",{block:blocks[i]});
    await matched(all,i+1,45000);
  }
  assert.ok(!aborted,"interrupted");
  const begin=performance.now();
  let probeAt=begin, wallAt=Date.now();
  function tick(){
    const now=performance.now(),wall=Date.now(),gap=Math.max(Math.ceil(now-probeAt),wall-wallAt);
    assert.ok(wall>=wallAt,"clock moved backwards");
    wallAt=wall;
    assert.ok(!aborted,"interrupted");
    state.maxProbeGapMs=Math.max(gap,state.maxProbeGapMs);
    assert.ok(gap<=120000,"coverage gap over two minutes");
    state.elapsedMs=Math.floor(now-begin);
    probeAt=now;
  }
  state.started=new Date().toISOString();
  state.stage="running";
  record("start");
  const spent=senders.map(()=>0);
  for(let i=0;i<rounds;i++){
    const block=blocks[3+i],ids=block.txs.map(txid).sort(),down=1+i%3;
    const live=all.filter(n=>n!==down);
    await Promise.all(block.txs.map(async (tx,j)=>{
      assert.equal((await rpc(live[j],"submit",{tx})).added,true);
      spent[j]+=(i+1)*(j+1)+(tx.fee??0);
    }));
    await until(async()=>(await Promise.all(all.map(id=>rpc(id,"pool")))).every(x=>x.length===3),"pending");
    const untilAt=begin+(i+1)*interval;
    let cut=false;
    do{
      const left=untilAt-performance.now();
      if(!cut && (cycles || left<interval/3)){
        await stop(down,"SIGKILL");
        cut=true;
      }
      await sleep(cycles ? 125 : Math.max(0,Math.min(step,Math.ceil(left))),undefined,{signal:stopWait.signal});
      await Promise.all((cut?live:all).map(async id=>{
        const s=await status(id);
        assert.equal(s.head.id,block.prev);
        assert.equal(s.stats.errors,0);
        assert.deepEqual((await rpc(id,"pool")).sort(),ids);
        state.peakKiB=Math.max(state.peakKiB,s.resources.peakKiB);
      }));
      tick();
      state.probes++;
      record("heartbeat");
    }while(performance.now()<untilAt);
    assert.ok(cut,"disconnect interval missed");
    await rpc(last,"publish",{block});
    await matched(live,block.height,45000);
    const before=performance.now();
    await start(down,{smallHeap:true});
    const states=await matched(all,block.height,45000);
    state.rejoinMs=Math.round(performance.now()-before);
    await connected();
    state.restarts++;
    for(const s of states)assert.ok(s.pending===0 && s.stats.errors===0);
    for(const id of all){
      assert.equal((await rpc(id,"balance",{address:dest})).balance,3*(i+1)*(i+2));
      for(const [j,address] of senders.entries()){
        const a=await rpc(id,"balance",{address});
        assert.equal(a.nonce,i+1);
        assert.equal(a.balance,50*UNIT-spent[j]);
      }
    }
    tick();
    Object.assign(state,{round:i+1,height:block.height,confirmed:3*(i+1)});
    if(i+1===24 || i+1===rounds){
      const [audit,...others]=await Promise.all(all.map(id=>rpc(id,"audit")));
      for(const a of others)assert.deepEqual(a,audit);
      const checkpoint=smoke?"smoke":cycles?"cycles-"+(i+1):(i+1)+"h";
      const data=join(out,checkpoint+".jsonl"),pin=join(out,checkpoint+".pin.json");
      run("checkpoint",dir(2),pin);
      run("export",dir(last),data);
      const independent=JSON.parse(execFileSync("python3",["-B",join(kit,"verify.py"),...(version==="7"?["--contracts"]:[]),data,"--tip",pin],{timeout:60000}));
      assert.equal(independent.hash,audit.head.id);
      assert.equal(independent.transactions,state.confirmed);
      tick();
      assert.ok(state.elapsedMs>=(i+1)*interval);
      if(!smoke && !cycles)state.passedHours.push(i+1);
      const artifacts={exportSha256:hash(readFileSync(data)),pinSha256:hash(readFileSync(pin))};
      writeFileSync(join(out,checkpoint+".json"),JSON.stringify({...state,...artifacts,checkpoint,tip:independent.hash,independent:true,stage:"checkpoint-passed"},null,2)+"\n",{flag:"wx"});
    }
    record("rejoined");
  }
  state.stage=smoke?"smoke-passed":cycles?"cycles-passed":"passed";
  record("complete");
} catch(e) {
  state.stage=aborted?"interrupted":"failed";
  record("stop");
  if(!aborted)throw e;
  process.exitCode=3;
} finally {
  try{await net?.close()}finally{rmSync(temp,{recursive:true,force:true})}
}
