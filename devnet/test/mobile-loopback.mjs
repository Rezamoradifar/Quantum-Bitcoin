/**
 * Real HTTP and real extracted node restarts. The worker's event targets and
 * Cache Storage run in memory. Device installation is covered by mobile.py.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { mobileFiles } from "../scripts/build-mobile.mjs";
import { createVault } from "../core/vault.mjs";
import { NETWORK, UNIT, checkTransfer, mine, template, txid } from "../core/network.mjs";
import { reviewDraft, makeRequest } from "../core/station.mjs";

const stem="QBX-Node-0.5.0";
const compiled=mobileFiles();
const asset=name=>name==="signer.js" ? Buffer.from(compiled.signer) : readFileSync(join(import.meta.dirname,"..","node/mobile",name));
const source=join(import.meta.dirname,"..","public",stem);
const sha256=createHash("sha256").update(readFileSync(source+".zip")).digest("hex");
assert.equal(readFileSync(source+".sha256","utf8").trim(),sha256+"  "+stem+".zip");
const probe=createServer();
probe.listen(0,"127.0.0.1");
await once(probe,"listening");
const port=probe.address().port, origin="http://127.0.0.1:"+port;
probe.close();
await once(probe,"close");
const tmp=mkdtempSync(join(tmpdir(),"qbx-http-offline-")), dir=join(tmp,stem);
let child;
async function start(){
  child=spawn("python3",["-B","qbx.py","serve","--web","--port",String(port),"--data","test.json"],{
    cwd:dir,stdio:["ignore","ignore","pipe"]
  });
  for (let i=0;i<80;i++) {
    assert.equal(child.exitCode,null,"node stopped before readiness");
    try {
      const response=await fetch(origin+"/api/chain",{signal:AbortSignal.timeout(2000)});
      if(response.ok) return (await response.json()).tip;
    } catch {}
    await wait(50);
  }
  throw Error("local readiness timeout");
}
async function stop() {
  if(child && child.exitCode===null && child.signalCode===null) {
    const done=once(child,"exit");
    child.kill("SIGTERM");
    await done;
  }
  child=null;
}
const handlers={}, cache=new Map();
let active, online=false;
const fetchLocal=async req=>{
  const url = new URL(req.url);
  assert.equal(url.origin,origin);
  return fetch(url,{method:req.method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(2500)});
};
function visit(path,destination="document",method="GET") {
  const request={url:origin+path,method,mode:destination==="document"?"navigate":"cors",destination};
  let work;
  handlers.fetch({request,respondWith(p){work=p}});
  return work;
}
async function lifecycle(name) {
  let promise;
  handlers[name]({waitUntil(p){promise=p}});
  assert.ok(promise);
  await promise;
}
try {
  execFileSync("python3",["-m","zipfile","-e",source+".zip",tmp],{timeout:10000});
  assert.equal(readFileSync(join(dir,"QBX-Offline-Wallet.html"),"utf8"),compiled.html);
  const initial=await start();
  assert.equal(initial.height,0);
  const bytes=await fetch(origin+"/sw.js");
  assert.equal(bytes.status,200);
  assert.match(bytes.headers.get("content-type"),/javascript/);
  const worker=await bytes.text();
  assert.equal(worker,asset("sw.js").toString());
  runInNewContext(worker,{
    URL,
    Request:class extends Request {
      constructor(path,init){super(new URL(path,origin),init)}
    },
    self:{location:{origin},clients:{async claim(){online=true}},addEventListener(k,f){handlers[k]=f}},
    fetch:fetchLocal,
    caches:{
      async keys(){return [active]},
      async open(name){
        active=name;
        return {async addAll(items){
          for(const req of items) {
            assert.equal(req.credentials,"omit");
            const response=await fetchLocal(req);
            assert.equal(response.status,200);
            assert.equal(response.headers.get("cache-control"),"no-store");
            const path=new URL(req.url).pathname;
            assert.equal(await response.clone().text(),asset(path.slice(1)).toString());
            cache.set(path,response);
          }
        }};
      },
      async match(path,{cacheName}){
        assert.equal(cacheName,active);
        return cache.get(path)?.clone();
      }
    }
  });
  await lifecycle("install");
  await lifecycle("activate");
  assert.ok(online);
  const only=["/draft.js","/offline.html","/offline.js","/signer.js"];
  assert.deepEqual([...cache.keys()].sort(),only);
  const app=readFileSync(join(dir,"web/index.html"),"utf8");
  const raw="a".repeat(64);
  for (const [lang,amount] of [["en","1.25"],["zh-CN","0.00000001"]]) {
    const path="/?lang="+lang;
    assert.equal(await (await visit(path)).text(),app);
    await stop();
    await assert.rejects(fetch(origin+"/api/chain",{signal:AbortSignal.timeout(1000)}));
    assert.equal(await (await visit(path)).text(),asset("offline.html").toString());
    for(const name of ["offline.js","draft.js","signer.js"]){
      const res=await visit("/"+name,"script");
      assert.match(res.headers.get("content-type"),/javascript/);
      assert.equal(await res.text(),asset(name).toString());
      assert.deepEqual(readFileSync(join(dir,"web",name)),asset(name));
    }
    for (const method of ["GET","POST"]) assert.equal(visit("/api/chain","",method),undefined);
    assert.equal(visit("/","document","POST"),undefined);
    const {rehearseRecovery} = await import(pathToFileURL(join(dir,"web/signer.js")).href);
    assert.equal(await rehearseRecovery(),true);
    const {makeDraft,readDraft}=await import(pathToFileURL(join(dir,"web/draft.js")).href);
    const draft=await makeDraft(makeRequest(raw,amount),"");
    const file=new Blob([JSON.stringify(draft)],{type:"application/json"});
    assert.deepEqual(await start(),initial);
    assert.equal(await (await visit(path)).text(),app);
    assert.deepEqual(reviewDraft(await readDraft(file)),{to:raw,amount});
    assert.deepEqual([...cache.keys()].sort(),only);
    assert.deepEqual((await (await fetch(origin+"/api/chain")).json()).tip,initial);
  }
  // The preceding two cycles were read-only. Fund a new disposable sender
  // in the isolated test ledger, then sign offline using the actual ZIP.
  const password=crypto.randomUUID();
  const disposable=await createVault(password);
  const receipt=async block=>{
    const response=await fetch(origin+"/api/chain",{
      method:"POST", headers:{"X-QBX-Network":NETWORK,"Content-Type":"application/json",Origin:origin},
      body:JSON.stringify(block),signal:AbortSignal.timeout(10000),
    });
    const data=await response.json();
    assert.ok(response.ok,data.error);
    return data;
  };
  const funding=await receipt(await mine(template(initial,disposable.address)));
  const state=async address=>(await (await fetch(origin+"/api/chain?account="+address)).json());
  const before=await state(disposable.address);
  assert.equal(before.tip.hash,funding.hash);
  assert.equal(before.account.balance,50*UNIT);
  await stop();
  await assert.rejects(fetch(origin+"/api/chain",{signal:AbortSignal.timeout(1000)}));
  const {recoverBackup,reviewOffline,signOffline}=await import(pathToFileURL(join(dir,"web/signer.js")).href);
  const {makeDraft}=await import(pathToFileURL(join(dir,"web/draft.js")).href);
  const blob=x=>new Blob([JSON.stringify(x)],{type:"application/json"});
  const backup=await recoverBackup(blob(disposable),password);
  const draft=await makeDraft(makeRequest(raw,"1.25"),"");
  const reviewed=await reviewOffline(backup,blob(draft),String(before.account.nonce));
  const signed=await signOffline(backup,password,reviewed);
  const tx=JSON.parse(await blob(signed).text());
  assert.deepEqual(await start(),before.tip);
  const live=await state(disposable.address);
  assert.equal(checkTransfer(tx, live.account),disposable.address);
  assert.equal(live.tip.hash,funding.hash);
  // Only this explicit test submission adds a payment.
  const sent=await receipt(await mine(template(live.tip,"c".repeat(64),tx)));
  assert.equal(sent.txid,txid(tx));
  const after=await state(disposable.address);
  assert.equal(after.account.balance,50*UNIT-125000000);
  assert.equal((await state(raw)).account.balance,125000000);
  assert.throws(()=>checkTransfer(tx,after.account),/nonce/);
  assert.deepEqual([...cache.keys()].sort(),only);
  console.log(JSON.stringify({sha256,restarts:3,locales:["en","zh-CN"],actualHttp:true,
    simulatedWorkerEnvironment:true,temporaryRecoveryChecks:2,draftsReopened:2,cached:only,tipUnchangedBeforeSubmit:true,
    recovered:true,offlineSignatures:1,explicitPayments:1,paidAtoms:125000000,replayRefused:true}));
} finally {
  try{await stop()}finally{rmSync(tmp,{recursive:true,force:true})}
}
