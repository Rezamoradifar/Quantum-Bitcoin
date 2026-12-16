import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { setEnvironmentData } from "node:worker_threads";
import { buildSync } from "esbuild";
import { readLocalStatus, readLocalReports, tipComparison, STATUS_LIMIT } from "../core/local-status.mjs";
import { createClient } from "../lab/client.mjs";

setEnvironmentData("qbx-devnet", 7);
const { GENESIS, CHAIN, MAX_TX, PROFILE } = await import("../lab/protocol.mjs");
const { windowStart, ...head } = GENESIS;
const captured = Math.floor(Date.now()/1000);
const data = { format:"QBX-status-1", captured, status:{network:CHAIN, node:"node1", uptime:40, pending:0,
  peers:2, profile:PROFILE, transport:"hybrid", maxTx:MAX_TX, maxPool:256, head,
  resources:{rss:1050000,peakKiB:2100,ledgerBytes:7340032}} };
const file = obj => new Blob([JSON.stringify(obj)+"\n"]);

test("Offline status rejects bad inputs, unrelated fields and mismatched networks", async () => {
  assert.deepEqual(readLocalStatus(JSON.stringify(data.status)), {captured:null,status:data.status});
  for (const change of [
    x=>x.captured+=3600, x=>x.format="wrong", x=>x.status.peers=16, x=>x.status.maxTx=1,
    x=>x.status.network="QBX-devnet-v6", x=>x.status.node=["node1"], x=>x.status.profile="other",
    x=>x.status.transport="other", x=>x.status.pending=257, x=>x.status.resources.rss=-1,
    x=>x.status.head.id="a".repeat(128), x=>x.status.head.supply=1, x=>x.status.head.next=13,
    x=>x.status.wallet={}, x=>x.status.resources.path="unused", x=>x.status.head.height=Number.MAX_SAFE_INTEGER+1,
  ]) {
    const obj=structuredClone(data);
    change(obj);
    assert.throws(()=>readLocalStatus(JSON.stringify(obj)));
  }
  assert.throws(()=>readLocalStatus(JSON.stringify(data).replace('"pending":0','"pending":1,"pending":0')));
  await assert.rejects(readLocalReports([file(data),file(data)]));
  await assert.rejects(readLocalReports(Array(17).fill(file(data))));
  await assert.rejects(readLocalReports([{size:STATUS_LIMIT+1,text:()=>assert.fail()}]), /invalid_status/);
});

test("Status comparison distinguishes unsigned tips, different heights and stale captures", async () => {
  const b = structuredClone(data); b.status.node = "node2";
  const rows = await readLocalReports([file(b), file(data)]);
  assert.equal(rows[0].status.node,"node1");
  assert.equal(tipComparison(rows,captured+300),"same-tip");
  assert.equal(tipComparison(rows,captured+301),"undated-or-old");
  assert.equal(tipComparison(rows,captured-1),"undated-or-old");
  assert.equal(tipComparison([rows[1]],captured),"single");
  assert.equal(tipComparison(await readLocalReports([file(b.status),file(data)]),captured),"undated-or-old");
  const a=structuredClone(data);
  Object.assign(a.status.head,{height:1,id:"0".repeat(128),time:captured,bits:12,next:12,supply:5000000000,work:4096});
  assert.equal(tipComparison(await readLocalReports([file(a),file(b)]),captured),"different-heights");
  b.status.head = {...a.status.head,id:"000"+"1".repeat(125)};
  assert.equal(tipComparison(await readLocalReports([file(a),file(b)]),captured),"different-tips");
  b.status.profile = PROFILE === "rapid" ? "velocity" : "rapid";
  b.status.network = "QBX-devnet-v7-"+b.status.profile;
  b.status.maxTx = 64;
  readLocalStatus(JSON.stringify(b));
  await assert.rejects(readLocalReports([file(a),file(b)]));
  a.status.head.id = "f".repeat(128);
  assert.throws(()=>readLocalStatus(JSON.stringify(a)));
});

test("Both status translations render resource metrics, capture age and the full digest", async () => {
  const tmp = mkdtempSync(join(tmpdir(),"qbx-07-status-"));
  try {
    const outfile=join(tmp,"render.cjs");
    buildSync({stdin:{loader:"jsx",resolveDir:process.cwd(),contents:`
      import {StatusRows} from "./app/CoreExplorer.jsx";
      import {renderToStaticMarkup} from "react-dom/server";
      export const render=(rows,now,zh)=>renderToStaticMarkup(
        <StatusRows rows={rows} now={now} zh={zh} t={(en,cn)=>zh?cn:en} CopyValue={({value})=><span>{value}</span>}/>);
    `},platform:"node",jsx:"automatic",format:"cjs",bundle:true,outfile,
      define:{"process.env.NODE_ENV":'"production"'}});
    const {render}=createRequire(import.meta.url)(outfile);
    const rows=await readLocalReports([file(data)]);
    for (const zh of [false,true]) {
      const html=render(rows,captured+301,zh);
      for(const token of [CHAIN,head.id,"7.0 MiB",zh?"相邻节点":"Peers",zh?"已超过 5 分钟":"Over 5 min old"])assert.ok(html.includes(token),token);
      if(!zh) assert.doesNotMatch(html,/\p{Script=Han}/u);
    }
  } finally { rmSync(tmp,{recursive:true,force:true}); }
});

test("Shipped dashboard exports the real API sample for offline reading without blocks or wallet data",async()=>{
  const {cluster,until}=await import("../lab/test/cluster.mjs");
  const {startApi}=await import("../lab/api.mjs");
  const net=await cluster(2);
  let server;
  try {
    await net.start(1); await net.start(2);
    await until(async()=> (await net.status(1)).peers.length===1,"connected pair");
    server=await startApi(net.dir(1));
    const api=createClient(server.origin);
    const raw=await fetch(server.origin+"/v1/status");
    assert.equal(readLocalStatus(await raw.text()).status.head.id,head.id);
    await net.mine(2,"e".repeat(64));
    await net.matched([1,2],1);
    const sample=await api.overview();
    let saved;
    class Element {
      value="";children=[];dataset={};classList={toggle(){}};
      replaceChildren(){}contains(){return false}append(){}setAttribute(){}scrollIntoView(){}
      click(){assert.equal(this.download,"QBX-node1-status.json");saved=this.href;}
    }
    const page=readFileSync("lab/dashboard.html","utf8");
    const elements=new Map(Array.from(page.matchAll(/\bid="([^"]+)"/g),m=>[m[1],new Element()]));
    const get=id=>elements.get(id);
    const document={documentElement:{},getElementById:get,createElement:()=>new Element(),
      querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};
    const js=page.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
      .replace('import {createClient} from "./client.mjs";',"");
    runInNewContext(js, {
      document,createClient:()=>({overview:async()=>sample}),innerWidth:360,Blob,
      URL:{createObjectURL:v=>v},setTimeout(){},setInterval(){}
    });
    await until(()=>get("saveStatus").hidden===false,"sample available");
    get("saveStatus").onclick();
    const [report]=await readLocalReports([saved]);
    assert.ok(report.captured);
    assert.equal(report.status.head.height,1);
    assert.equal(report.status.head.id,(await net.status(2)).head.id);
    assert.equal(report.status.peers,1);
    assert.ok(report.status.resources.rss>0);
    assert.ok(!("blocks" in report.status || "ids" in report.status));
  } finally { await server?.close();await net.close(); }
});
