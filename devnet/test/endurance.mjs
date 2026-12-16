/** Finite, foreground replay with repeated unclean shutdowns. No user data or external hosts.
 * node test/endurance.mjs [--contracts] [--package] [--extended | --minutes=10]
 * Extended keeps one observer alive, rotates four lagging nodes, and restarts
 * two additional peers together with confirmed copies of pending payments.
 * A finite 10 to 1440 minute trial spaces these same 400 blocks over the
 * requested window. It probes the stable peer at least every five seconds
 * during waits. Proofs, restarts and final independent replay add time. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { setEnvironmentData } from "node:worker_threads";

const version = process.argv.includes("--contracts") ? 7 : 6;
const packaged = process.argv.includes("--package");
const args = process.argv.slice(2);
const windowArgs = args.filter(x=>/^--minutes=[1-9][0-9]{1,3}$/.test(x));
assert.ok(args.every(a=>["--extended","--package","--contracts",...windowArgs].includes(a)));
assert.ok(windowArgs.length<=1 && !(windowArgs.length && args.includes("--extended")));
const minutes = windowArgs.length ? Number(windowArgs[0].slice(10)) : 0;
assert.ok(!windowArgs.length || (minutes>=10 && minutes<=1440));
const work = mkdtempSync(join(tmpdir(),"qbx-cycles-"));
const root = join(import.meta.dirname, "..");
const extended = minutes>0 || process.argv.includes("--extended");
const all = [1,2,3,4,5], rounds = extended ? 40 : 8, span = 10;
const started = performance.now();
const elapsed = () => Math.round(performance.now()-started);
let pairedRestarts=0, sha256=null, pacingMs=0;
process.env.QBX_TRANSPORT = "hybrid";
process.env.QBX_PROFILE = "standard";
setEnvironmentData("qbx-devnet", version);
let net;
try {
  let src = join(root, "lab");
  if (packaged) {
    const stem = "QBX-Core-0." + version + ".0";
    const path = join(root,"public",stem);
    sha256 = createHash("sha256").update(readFileSync(path+".zip")).digest("hex");
    assert.equal(sha256,
      readFileSync(path+".sha256","utf8").split(" ")[0]);
    execFileSync("python3", ["-m","zipfile","-e",path+".zip",work]);
    src = join(work,stem);
    execFileSync("sha256sum", ["--quiet","-c","SHA256SUMS"], {cwd:src});
  }
  const lib = path => import(pathToFileURL(join(src,path)).href);
  const {cluster,until,run} = await lib("test/cluster.mjs");
  const {UNIT,payment,pubkey,addr,txid,CHAIN,clock,FUTURE} = await lib("protocol.mjs");
  const keys = Array.from({length:4},()=>generateKeyPairSync("ml-dsa-87").privateKey);
  const sender = keys.map(k=>addr(pubkey(k)));
  const destination = "c".repeat(64), producer = "e".repeat(64);
  const spent = keys.map(()=>0), samples = [], sent = new Set();
  let paid = 0, fees = 0, height = 0;
  net = await cluster(all.length, "discovery");
  const {rpc,status,matched,start,stop,dir,mine} = net;
  for (const i of all) await start(i,{smallHeap:true});
  async function connected() {
    await until(async()=> (await Promise.all(all.map(status))).every(s =>
      s.peers.length === 4 && s.transport === "hybrid"),"full mesh",30000);
  }
  await connected();
  for (const address of sender) {
    await mine(1,address);
    await matched(all,++height);
  }
  let head=(await status(1)).head;
  const windowStart=performance.now();
  let idleProbes=0;
  async function pace(target) {
    // Check an unchanged tip and a complete set of pending IDs through long waits.
    const expected=await rpc(5,"pool");
    assert.equal(expected.length,keys.length);
    do {
      const ms=target-performance.now();
      if(ms>0) await wait(Math.min(5000,Math.ceil(ms)));
      const s=await status(5);
      assert.equal(s.head.id,head.id);
      assert.equal(s.stats.errors,0,s.lastError);
      assert.deepEqual(new Set(await rpc(5,"pool")),new Set(expected));
      idleProbes++;
    } while (performance.now()<target);
  }
  for (let r=0; r<rounds; r++) {
    const offline = extended ? (r % 4) + 1 : (r*2)%all.length + 1;
    const live = all.filter(i=>i!==offline);
    await stop(offline,"SIGKILL");
    for (let k=0;k<span;k++) {
      const n = r*span + k;
      const batch = keys.map((key,j)=>payment(key,destination,(j+1)*(n+1),n));
      await Promise.all(batch.map(async (tx,j)=>{
        const id=txid(tx), amount=(j+1)*(n+1), fee=tx.fee??0;
        const result = await rpc(live[j],"submit",{tx});
        assert.ok(result.added && result.id===id && !sent.has(id));
        sent.add(id);
        paid += amount;
        fees += fee;
        spent[j] += amount+fee;
      }));
      await until(async()=> (await Promise.all(live.map(status))).every(s=>s.pending===4),"pool convergence");
      if (extended && r%5===0 && k===span-1) {
        const expected = new Set(batch.map(txid));
        const poolMatches = async (id) => {
          const ids = await rpc(id,"pool");
          assert.deepEqual(new Set(ids),expected);
          assert.equal(ids.length,expected.size);
        };
        await Promise.all(live.map(poolMatches));
        const pair=live.filter(id => id!==5).slice(0,2);
        await Promise.all(pair.map(id=>stop(id,"SIGKILL")));
        await Promise.all(pair.map(id=>start(id,{smallHeap:true})));
        const recovered=await matched(live,height,45000);
        for (const state of recovered) assert.equal(state.stats.errors,0,state.lastError);
        await until(async()=>{
          await Promise.all(live.map(poolMatches));
          return true;
        },"unconfirmed IDs after paired restart");
        pairedRestarts++;
      }
      if(minutes) await pace(windowStart + (n+1)*minutes*60000/(rounds*span));
      const leader=live[k%live.length];
      // Fast, on-demand proofs still need strictly increasing timestamps. Pause
      // before reaching the validation limit. Never advance the node clock.
      const delay = head.time + 1 - (clock()+FUTURE-3);
      if (delay>0) {
        assert.ok(delay<=5,"host clock moved backwards");
        await wait(delay*1000);
        pacingMs += delay*1000;
      }
      await mine(leader,producer);
      head=(await matched(live,++height))[0].head;
      const block=await rpc(leader,"block",{height});
      assert.deepEqual(new Set(block.txs.map(txid)), new Set(batch.map(txid)));
    }
    const before=performance.now();
    await start(offline,{smallHeap:true});
    const states=await matched(all,height,45000);
    const rejoinMs=Math.round(performance.now()-before);
    await connected();
    for(const s of states) {
      assert.equal(s.pending,0);
      assert.equal(s.stats.errors,0,s.lastError);
    }
    for (const i of all) {
      const balance = address=>rpc(i,"balance",{address});
      assert.equal((await balance(destination)).balance,paid);
      assert.equal((await balance(producer)).balance,(height-4)*50*UNIT+fees);
      for(const [j,address] of sender.entries()) {
        const a=await balance(address);
        assert.equal(a.nonce,(r+1)*span);
        assert.equal(a.balance,50*UNIT-spent[j]);
      }
    }
    samples.push({height,offline,rejoinMs,elapsedMs:elapsed(),observerRssBytes:states[4].resources.rss,peakKiB:Math.max(...states.map(s=>s.resources.peakKiB)),
      maxLedgerBytes:Math.max(...states.map(s=>s.resources.ledgerBytes))});
    if (extended && (r+1)%5===0) console.error(CHAIN, "round",r+1, "height",height, "elapsed ms",elapsed());
  }
  const windowMs=Math.floor(performance.now()-windowStart);
  assert.ok(windowMs>=minutes*60000);
  if(minutes) assert.ok(idleProbes>=rounds*span);
  assert.equal(pairedRestarts,extended ? 8 : 0);
  const audits=await Promise.all(all.map(i=>rpc(i,"audit")));
  for(const a of audits) assert.deepEqual(a,audits[0]);
  assert.equal(audits[0].transactions,rounds*span*keys.length);
  assert.equal(audits[0].transactions,sent.size);
  const history=join(work,"chain.jsonl"), pin=join(work,"pin.json");
  run("checkpoint",dir(2),pin);
  run("export",dir(5),history);
  const replay=JSON.parse(execFileSync("python3",[join(src,"verify.py"),...(version===7?["--contracts"]:[]),
    history,"--tip",pin],{encoding:"utf8",timeout:120000,env:{...process.env,PYTHONDONTWRITEBYTECODE:"1"}}));
  assert.equal(replay.hash,audits[0].head.id);
  assert.equal(replay.transactions,sent.size);
  console.log(JSON.stringify({chain:CHAIN,packaged,peers:all.length,senders:keys.length,
    height,transfers:sent.size,restarts:rounds+2*pairedRestarts,pairedRestarts,paid,fees,independent:true,extended,sha256,pacingMs,minutes,windowMs,idleProbes,elapsedMs:elapsed(),samples}));
} finally {
  try {await net?.close()} finally {rmSync(work,{recursive:true,force:true})}
}
