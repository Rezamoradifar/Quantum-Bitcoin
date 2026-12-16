/** Test the shipped dashboard module with a lightweight DOM, real local HTTP,
 * an offline CLI on a pseudo-terminal, and a disposable two-peer ledger. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { isMainThread, Worker, workerData, setEnvironmentData } from "node:worker_threads";
import test from "node:test";
import { createClient } from "../client.mjs";

function mount(page, client) {
  const elements=new Map(), get=id=>elements.get(id);
  let snapshot, refresh, pending;
  class Item {
    value=""; children=[]; dataset={}; classList={toggle(){}};
    replaceChildren(...rows){this.children=rows}
    contains(){return false}
    append(...items){this.children.push(...items)}
    setAttribute(){} scrollIntoView(){}
    click(){assert.equal(this.download,"payment.json");snapshot=this.href;}
  }
  for(const [,id] of page.matchAll(/\bid="([^"]+)"/g))elements.set(id,new Item());
  const document={documentElement:{},getElementById:get,createElement:()=>new Item(),
    querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};
  const js=page.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
    .replace('import {createClient} from "./client.mjs";',"");
  const api={...client,overview(){pending=client.overview();return pending}};
  runInNewContext(js, {
    document, createClient:()=>api, innerWidth:360, Blob,
    URL:{createObjectURL:v=>v}, setTimeout(){}, setInterval:fn=>{refresh=fn}
  });
  return {get,refresh,ready:pending,
    watch:value=>{get("owner").value=value;return get("watch").onsubmit({preventDefault(){}})},
    pay:(recipient,amount)=>{
      get("recipient").value=recipient;get("value").value=amount;
      return get("pay").onsubmit({preventDefault(){}});
    },
    save:async()=>{get("savePlan").onclick();return JSON.parse(await snapshot.text())}
  };
}

function tty(sign, passphrase) {
  const script=`
import sys, os, select, pty, subprocess, time
password=sys.stdin.buffer.read()
main,sub=pty.openpty()
try:
    proc=subprocess.Popen(sys.argv[1:],stdin=sub,stderr=sub,stdout=subprocess.PIPE)
    try:
        log=b""
        end=time.monotonic()+15
        while "测试钱包口令".encode() not in log:
            if time.monotonic()>end or proc.poll() is not None:
                raise RuntimeError("expected hidden signing prompt")
            if select.select([main],[],[],0.1)[0]:
                log+=os.read(main,8192)
        assert b'1.25000001' in log and b'amountQBX' in log and b'feeQBX' in log
        os.write(main,password+b"\\n")
        data,_=proc.communicate(timeout=10)
        while select.select([main],[],[],0)[0]:
            log+=os.read(main,8192)
        assert not proc.returncode and password not in log and password not in data
        sys.stdout.buffer.write(data)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
finally:
    os.close(main)
    os.close(sub)
`;
  return JSON.parse(execFileSync("python3",["-B","-c",script,process.execPath,...sign],
    {input:passphrase,timeout:30000,encoding:"utf8"}));
}

if(isMainThread){
  for(const version of [6,7]){
    if(version===7&&!existsSync(new URL("../qbx7.mjs",import.meta.url)))continue;
    test("Core 0."+version+" live wallet, offline signature and guarded relay",async()=>{
      const worker=new Worker(import.meta.filename,{workerData:version});
      assert.deepEqual(await once(worker,"exit"),[0]);
    });
  }
}else{
  setEnvironmentData("qbx-devnet",workerData);
  const {cluster,run,cli,until}=await import("./cluster.mjs");
  const {newWallet}=await import("../identity.mjs");
  const {startApi}=await import("../api.mjs");
  const {review}=await import("../wallet-pay.mjs");
  const {checkedAddress,CHAIN,clock,V7,verifyTx,txid}=await import("../protocol.mjs");
  const net=await cluster(2);
  let server;
  try{
    const wallet=join(net.tmp,"test.wallet"),path=join(net.tmp,"plan.json"),signed=join(net.tmp,"signed.json");
    const passphrase=randomBytes(24).toString("hex");
    const owner=newWallet(wallet,passphrase),sender=checkedAddress(owner),recipient=checkedAddress("c".repeat(64));
    await net.start(1);
    await net.mine(1,owner);
    server=await startApi(net.dir(1));
    const api=createClient(server.origin);
    const page=await (await fetch(server.origin)).text();
    assert.ok(page.includes('data-cn="核心钱包"')&&page.includes('data-cn="核对付款"'));
    const ui=mount(page,api), {get}=ui;
    await ui.ready;
    await until(()=>get("signal").textContent==="Connected","connected wallet");
    await ui.watch(owner);
    assert.match(get("walletNote").textContent,/checked/);
    await ui.watch(sender);
    assert.equal(get("liquid").textContent,"50.00000000 QBX");
    assert.equal(get("watchAssets").hidden,!V7);
    await ui.pay(sender,"1");
    assert.match(get("walletNote").textContent,/different/);
    await ui.pay(recipient,"0.000000001");
    assert.match(get("walletNote").textContent,/decimals/);
    await ui.pay(recipient,"50.00000001");
    assert.match(get("walletNote").textContent,/Insufficient/);
    await ui.pay(recipient,"0.00000001");
    assert.equal(get("approval").hidden,false);
    get("value").oninput();
    assert.equal(get("approval").hidden,true);
    await ui.pay(recipient,"1.25000001");
    assert.equal(get("approval").hidden,false);
    const plan=await ui.save();
    assert.equal(plan.amount,125000001);
    assert.equal(plan.network,CHAIN);
    assert.ok(get("steps").textContent.includes("qbx"+workerData+".mjs sign-payment"));
    assert.equal(get("payFee").textContent,review(plan).feeQBX+" QBX");
    assert.equal(get("payTotal").textContent,review(plan).totalQBX+" QBX");
    get("lang").onclick();
    await until(()=>get("steps").textContent.includes("离线"),"Chinese wallet");
    assert.match(get("destination").textContent,/收款方/);
    assert.deepEqual(await ui.save(),plan);
    for(const delta of [{sender:owner},{recipient:sender},{nonce:-1},{amount:0},{network:"web"},
      {fee:plan.fee+1},{created:clock()-3600},{created:clock()+3600},{unexpected:1}])
      assert.throws(()=>review({...plan,...delta}));
    writeFileSync(path,JSON.stringify({...plan,hash:"b".repeat(128)}));
    assert.throws(()=>run("review-payment",net.dir(1),path),/Checkpoint changed/);
    writeFileSync(path,JSON.stringify(plan));
    assert.equal(run("review-payment",net.dir(1),path).amountQBX,"1.25000001");
    assert.deepEqual((await api.overview()).ids,[]);
    await net.stop(1);
    await ui.refresh();
    assert.equal(get("approval").hidden,true);
    assert.equal(get("watchPanel").hidden,true);
    assert.equal(get("liquid").textContent,"");
    const approval=tty([cli,"sign-payment",wallet,path,signed],passphrase);
    assert.equal(statSync(signed).mode&0o077,0);
    const raw=readFileSync(signed,"utf8"),envelope=JSON.parse(raw);
    assert.ok(!raw.includes(passphrase)&&!raw.includes("privateKey"));
    assert.equal(verifyTx(envelope.tx),owner);
    assert.equal(txid(envelope.tx),approval.id);
    assert.throws(()=>run("sign-payment",wallet,path,signed));
    assert.equal(readFileSync(signed,"utf8"),raw);
    await net.start(1);
    await net.start(2);
    await net.matched([1,2],1);
    const relay=code=>run("relay-payment",net.dir(1),signed,code);
    assert.throws(()=>relay("0".repeat(64)),/approval code/);
    writeFileSync(signed,JSON.stringify({...envelope,plan:{...plan,created:plan.created-1}}));
    assert.throws(()=>relay(approval.approval),/approval code/);
    writeFileSync(signed,JSON.stringify({...envelope,plan:{...plan,recipient:checkedAddress("d".repeat(64))}}));
    assert.throws(()=>relay(approval.approval),/mismatch/);
    writeFileSync(signed,raw);
    assert.deepEqual((await api.overview()).ids,[]);
    await net.mine(1,owner);
    assert.equal(relay(approval.approval).id,approval.id);
    assert.throws(()=>relay(approval.approval),/sequence/);
    assert.equal((await api.receipt(approval.id)).state,"pending");
    await ui.refresh();
    assert.equal(get("sequence").textContent,1);
    assert.equal(get("reserved").textContent,review(plan).totalQBX+" QBX");
    await until(async()=>(await net.rpc(2,"pool")).includes(approval.id),"pending propagation");
    await net.mine(2,owner);
    await net.matched([1,2],3);
    await ui.refresh();
    assert.equal(get("reserved").textContent,"0.00000000 QBX");
    const receipt=await api.receipt(approval.id);
    assert.equal(receipt.state,"confirmed");
    assert.equal(receipt.fee,plan.fee);
    assert.equal((await api.balance(recipient)).balance,plan.amount);
    assert.deepEqual((await api.block(3)).ids,[approval.id]);
    get("forget").onclick();
    assert.equal(get("owner").value,"");
    assert.equal(get("liquid").textContent,"");
  }finally{await server?.close();await net.close()}
}
