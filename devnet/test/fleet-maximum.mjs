/** Full private roster on loopback. Run against the shipped ZIP only.
 * node test/fleet-maximum.mjs [--contracts] [--rapid | --velocity]
 * Creates independent temporary processes on one machine. No long-running miner. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";
import { pathToFileURL } from "node:url";

const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
process.env.QBX_TRANSPORT = "hybrid";
process.env.QBX_PROFILE = process.argv.includes("--velocity") ? "velocity" : process.argv.includes("--rapid") ? "rapid" : "capacity";
const tmp = mkdtempSync(join(tmpdir(),"qbx-maximum-"));
const stem = "QBX-Core-0." + version + ".0";
const file = join(import.meta.dirname,"../public",stem);
const kit = join(tmp,stem);
const moduleAt = path => import(pathToFileURL(join(kit,path)).href);
const roster = join(tmp,"roster");
const cli = (...args) => {
  const out = execFileSync(process.execPath,[join(kit,"fleet.mjs"),...args],{timeout:30000,encoding:"utf8"});
  const result = JSON.parse(out);
  assert.equal(result.passed,true);
  assert.equal(result.mainnet,false);
  return result;
};
let net;
try {
  assert.equal(createHash("sha256").update(readFileSync(file+".zip")).digest("hex"),
    readFileSync(file+".sha256","utf8").split(" ")[0]);
  execFileSync("python3",["-m","zipfile","-e",file+".zip",tmp],{timeout:15000});
  execFileSync("sha256sum",["--quiet","-c","SHA256SUMS"],{cwd:kit});
  const { cluster, until } = await moduleAt("test/cluster.mjs");
  const { CHAIN, MAX_TX, addr, pubkey, payment, clock, PROFILE } = await moduleAt("protocol.mjs");
  const all = Array.from({length:16},(_,i)=>i+1);
  const offline = [4,8,12,16];
  const rest = all.filter(i=>!offline.includes(i));
  const recipient = "b".repeat(64);
  const senders = rest.slice(0,8).map(i=>({i,key:generateKeyPairSync("ml-dsa-87").privateKey}));
  net = await cluster(all.length,"discovery");
  const { start, stop, dir, mine, matched, status, rpc } = net;
  async function connected(members,height) {
    await until(async () => {
      const states = await Promise.all(members.map(status));
      return states.every(s=>s.head.height === height && s.head.id === states[0].head.id &&
        s.peers.length === members.length-1 &&
        s.peers.every(p=>p.auth === "ml-dsa-87" && p.tls === "TLSv1.3" &&
          (p.direction === "in" || p.group === "X25519MLKEM768")));
    },"mesh of "+members.length,60000);
  }
  function capture(round,previous) {
    return all.map((i,n)=>{
      const name = join(tmp, round + "-" + i + ".json");
      cli("collect",dir(i),round,name,...(previous ? [previous[n]] : []));
      return name;
    });
  }
  for(const i of all) {
    const dst = join(roster,"node"+i);
    mkdirSync(dst,{recursive:true});
    copyFileSync(join(dir(i),"transport.pem"),join(dst,"transport.pem"));
    if(i===1) copyFileSync(join(dir(i),"config.json"),join(dst,"config.json"));
    await start(i,{smallHeap:true});
  }
  await connected(all,0);
  for(const {key} of senders) {
    // Eight immediate funding blocks would run past the faster networks' clock tolerance.
    if (PROFILE === "rapid" || PROFILE === "velocity") {
      const previous = (await status(1)).head.time;
      await until(() => clock() > previous, "next funding timestamp", 5000);
    }
    await mine(1,addr(pubkey(key)));
  }
  await matched(all,8,60000);
  async function checkHealth(stage) {
    const states = await Promise.all(all.map(status));
    const errors = states.filter(s=>s.stats.errors).map(s=>[s.node,s.stats.errors,s.lastError]);
    assert.deepEqual(errors,[],stage+" peer errors "+JSON.stringify(errors));
  }
  await checkHealth("initial");
  const before = capture("start_001");
  assert.equal(cli("compare",roster,"start_001",...before).verified,16);
  await Promise.all(offline.map(i=>stop(i,"SIGKILL")));
  await connected(rest,8);
  const ids = [];
  for(let n=0;n<8;n++) {
    const group = await Promise.all(senders.map(({i,key})=>rpc(i,"submit",{tx:payment(key,recipient,100,n)})));
    for(const result of group) {
      assert(result.added);
      ids.push(result.id);
    }
  }
  assert.equal(new Set(ids).size,MAX_TX);
  await until(async () => (await Promise.all(rest.map(status))).every(s=>s.pending===MAX_TX),
    "live members see all transfers",60000);
  await mine(3,recipient);
  await matched(rest,9,60000);
  const began = performance.now();
  await Promise.all(offline.map(i=>start(i,{smallHeap:true})));
  await matched(all,9,60000);
  const rejoinMs = Math.round(performance.now()-began);
  await connected(all,9);
  const meshMs = Math.round(performance.now()-began);
  const balances = await Promise.all(all.map(i=>rpc(i,"balance",{address:recipient})));
  for(const result of balances) assert.deepEqual(result,balances[0]);
  await checkHealth("rejoined");
  const after = capture("after_002",before);
  await Promise.all(all.map(i=>stop(i)));
  const report = cli("recover",roster,"start_001","after_002",...before,...after);
  assert.equal(report.verified,16);
  assert.equal(report.transactions,64);
  assert.equal(report.pending,0);
  assert.equal(report.advancedBlocks,1);
  assert.equal(report.reportSignature,"ML-DSA-87");
  assert(report.measurements.every(s=>s.pageTimeouts===0));
  console.log(JSON.stringify({network:CHAIN,transport:"hybrid",nodes:report.verified,
    scope:report.scope, links:120, simultaneousRestarts:offline.length, senders:senders.length,
    payments:report.transactions, pending:report.pending, signedReports:before.length+after.length,
    rejoinMs,meshMs,peakKiB:Math.max(...report.measurements.map(n=>n.peakKiB))}));
} finally {
  if(net) await net.close();
  rmSync(tmp,{recursive:true,force:true});
}
