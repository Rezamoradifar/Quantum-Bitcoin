import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { setEnvironmentData } from "node:worker_threads";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile, rehearse, record, replay } from "../vm-editor.mjs";
import { quote, simulate } from "../contract-kit.mjs";
setEnvironmentData("qbx-devnet", 7);
const { CHAIN, addr, pubkey, actionTx, clock, FUTURE } = await import("../protocol.mjs");
const { renderStudio } = await import("../studio.mjs");
const { cluster, run, until } = await import("./cluster.mjs");

const source = [
  "require owner",
  "require slot0 == b",
  "slot0 = min(slot0 + a, 1000)",
  "slot1 = height",
].join("\n");
const controls = {network:CHAIN, calls:"25 0\n10 25", funds:"0", height:"3"};

test("VM1 source, assembly and CLI quotes agree on program, size, stack and fees", () => {
  const built = compile(source);
  const asm = compile("OWNER ASSERT GET0 B EQ ASSERT GET0 A ADD 1000 MIN SET0 HEIGHT SET1");
  assert.deepEqual(built.action,asm.action);
  assert.deepEqual(built.locations[8],{line:3,column:19});
  assert.equal(built.bytes,115);
  assert.equal(built.peak,2);
  assert.equal(built.fee,1330);
  assert.equal(quote({network:CHAIN,action:built.action}).fee,built.fee);
  const precedence = compile("# Notes\r\nslot2 = 4 + 5 * (3 - 1) # arithmetic\nslot7 = min(a, b) < 3");
  assert.deepEqual(precedence.action[2],[4,5,3,1,"SUB","MUL","ADD","SET2","A","B","MIN",3,"LT","SET7"]);
  assert.equal(precedence.peak,4);
  assert.equal(compile("1 SET0 ".repeat(32)).action[2].length,64);
});

test("VM1 diagnostics identify bad lines, stack violations and invalid literals", () => {
  for (const [input,message,line] of [
    ["# empty","empty program",1],
    ["slot0 = 5\nrequire (a == b","expected )",2],
    ["require owner\nslot8 = 0","statement",2],
    ["slot1 = 1 < 2 == 3","comparison",1],
    ["slot1 = 1 *","operand",1],
    ["slot1 = 1 2","trailing input",1],
    ["slot1 = 01","integer",1],
    ["slot1 = 9007199254740992","integer",1],
    ["A\nADD","stack underflow",2],
    ["A ".repeat(17),"stack depth",1],
    ["1 SET0 ".repeat(33),"program length",1],
    ["slot3 = " + "(".repeat(34) + "0" + ")".repeat(34),"nesting",1],
    ["slot0 = evaluate(1)","operand",1],
  ]) assert.throws(()=>compile(input), e=>e.message===message && e.line===line && e.column>0, input);
  assert.throws(()=>compile("A ASSERT"),/program result/);
  assert.throws(()=>compile("9".repeat(4097)),/source size/);
  assert.throws(()=>compile("9007199254740991 SET0 ".repeat(32)),/action size/);
  for (const opts of [{calls:"1"}, {calls:"1 0\n".repeat(17)}, {funds:"-1"}, {height:"0"},
    {height:String(Number.MAX_SAFE_INTEGER)}, {network:"QBX-devnet-v6"}])
    assert.throws(()=>rehearse(compile(source).action,{...controls,...opts}));
});

test("VM1 previews replay in the kit and revert late writes and withdrawals", () => {
  const verify = (program,options={})=>{
    const report = rehearse(compile(program).action,{...controls,...options});
    const result = simulate(report.scenario);
    const last = report.steps.at(-1);
    assert.equal(result.ok,report.ok);
    assert.equal(result.steps.at(-1).reason,last.reason);
    assert.equal(result.fees,report.fees);
    assert.deepEqual(result.contract.data.slots,last.slots);
    assert.equal(result.contract.balance,last.funds);
    assert.equal(result.account.balance,last.balance);
    assert.equal(result.creditedToOtherIssuer,last.refund);
    return last;
  };
  assert.deepEqual(verify(source).slots,[35,4,0,0,0,0,0,0]);
  assert.equal(verify(source,{guest:true}).reason,"contract assertion");
  assert.equal(verify("slot1 = 10 - a").reason,"contract arithmetic");
  assert.equal(verify("release a").reason,"contract funds");
  const release = verify("refund a\nrelease b\nslot0 = a\nrequire a == 25",{guest:true,funds:"100"});
  assert.equal(release.reason,"contract assertion");
  assert.equal(release.refund,25);
  assert.equal(release.slots[0],25);
  assert.equal(release.funds,75);
});

const checked = {format:"QBX-VM1-checks-1", ...controls, guest:false, name:"Counter", source,
  calls:"25 0 | slot0=25 slot1=3 fee=900\n10 25 | slot0=35 slot1=4 fee=902\n5 0 | revert=assertion slot0=35 slot1=4 fee=0 balance=98198"};

test("expectations check rolled-back state, true fees, account balances and the exact revert reason", () => {
  const result = replay(checked,CHAIN);
  assert.deepEqual(result.checks,{ok:true,count:11,failed:null,skipped:0});
  assert.equal(result.ok,false); // The VM rejected the call as expected.
  assert.equal(result.fees,1802);
  assert.equal(result.steps.at(-1).reason,"contract assertion");
  const plain = rehearse(compile(source).action,{...controls,calls:"25 0\n10 25\n5 0"});
  assert.deepEqual(result.scenario,plain.scenario);
  assert.deepEqual(simulate(result.scenario).contract.data.slots,result.steps.at(-1).slots);
  const mismatch = replay({...checked,calls:checked.calls.replace("35","36")},CHAIN);
  assert.deepEqual(mismatch.checks,{ok:false,count:11,failed:2,skipped:0});
  assert.deepEqual(mismatch.steps[1].mismatches,[{field:"slot0",expected:36,actual:35}]);
  assert.equal(mismatch.fees,result.fees);
  assert.equal(replay({...checked,guest:true},CHAIN).checks.skipped,2);
  for (const [source,calls,ok] of [
    ["slot0 = a","2 1 | revert=assertion",false],
    ["require owner\nslot0 = a","2 1 | revert=funds",false],
    ["release a","100 1 | revert=funds fee=0 funds=10",true],
    ["slot0 = b - a","2 1 | revert=arithmetic slot0=0",true],
    ["refund b\nrelease a","5 1 | refund=1 funds=4\n6 1 | revert=funds refund=1 funds=4 fee=0",true],
  ]) assert.equal(replay({...checked,source,calls,guest:true,funds:"10"},CHAIN).checks.ok,ok);
});

test("recorded values cover all 16 calls and replay detects changes to the code", () => {
  const opts = {...checked, source:"slot0 = slot0 + a\nslot7 = height",calls:"1 0\n".repeat(16)};
  const original = rehearse(compile(opts.source).action,opts);
  const calls = record(original);
  assert.ok(calls.length>1024 && calls.length<8192);
  const result = replay({...opts,calls},CHAIN);
  assert.equal(result.checks.count,16*12);
  assert.equal(result.checks.ok,true);
  assert.deepEqual(result.steps,original.steps);
  assert.equal(replay({...opts,calls,source:"slot0 = a\nslot7 = height"},CHAIN).checks.failed,2);
  assert.throws(()=>record(result),/record/);
  const reverted = rehearse(compile(source).action,{...controls,calls:"1 0\n2 0"});
  assert.match(record(reverted),/revert=assertion .* fee=0$/);
  assert.equal(replay({...checked,calls:record(reverted)},CHAIN).checks.ok,true);
  assert.throws(()=>record(rehearse(compile(source).action,{...controls,guest:true})),/record/);
});

test("malformed checks, unreadable files and profile changes cannot count as passed", () => {
  for (const calls of ["1 1 |","2 2 || fee=0","0 0 | revert=assertion\n5 5",
    "1 0 | fee=2 fee=3","1 0 | slot8=0","1 0 | slot0=01","1 0 | funds=1.1",
    "1 0 | fee=9007199254740992","1 0 | revert=oops","1 0 | refund=1=2",
    "1 0 | __proto__=1","1 0 | owner=1"," ".repeat(8193)]) {
    assert.throws(()=>replay({...checked,calls},CHAIN));
  }
  assert.throws(()=>replay({...checked,calls:"1 1"},CHAIN),/no checks/);
  assert.throws(()=>replay(checked,"QBX-devnet-v6"),/network/);
  assert.throws(()=>replay({...checked,guest:"false"},CHAIN),/check file/);
  assert.throws(()=>replay({...checked,extra:"value"},CHAIN),/check file/);
  assert.throws(()=>replay({...checked,format:"unknown"},CHAIN),/check file/);
});

test("offline checks CLI distinguishes a verified revert, a mismatch and an invalid file", t => {
  const dir=mkdtempSync(join(tmpdir(),"qbx-vm1-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"vm1-checks.json");
  function check(data,expected) {
    writeFileSync(file,JSON.stringify(data));
    const r=spawnSync(process.execPath,[join(import.meta.dirname,"..","vm-editor.mjs"),"check",file],
      {encoding:"utf8",timeout:6000});
    assert.equal(r.status,expected,r.stderr);
    if(expected!==1) return JSON.parse(r.stdout);
  }
  assert.equal(check(checked,0).checks.ok,true);
  assert.equal(check({...checked,calls:"1 0 | slot0=2"},2).checks.failed,1);
  check({...checked,network:"QBX-devnet-v6"},1);
  check(null,1);
});

// Run the generated browser scripts offline with the same minimal UI surfaces
// as Studio's portfolio tests, including the actual Blob download payloads.
test("hosted Studio switches languages, clears stale results and exports replayable drafts offline", async () => {
  const elements = new Map(), get = id=>elements.get(id), files = new Map();
  class Element {
    constructor(text="",value="") {this.children=[]; this.textContent=text; this.value=value;}
    set id(id) {elements.set(id,this);}
    append(...items) {this.children.push(...items);}
    add(item) {this.append(item);}
    setAttribute() {} insertAdjacentHTML() {}
    replaceChildren(...items) {this.children=items;}
    click() {files.set(this.download,this.href);}
  }
  const html = renderStudio();
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)) new Element().id=id;
  Object.assign(get("vmCalls"),{value:controls.calls});
  Object.assign(get("vmHeight"),{value:controls.height});
  Object.assign(get("vmFunds"),{value:controls.funds});
  const document = { documentElement:{dataset:{local:""}}, getElementById:get, createElement:()=>new Element() };
  const script=Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g), m=>m[1]).join("\n");
  runInNewContext(script,{document, Option:Element, structuredClone, URLSearchParams, Blob,
    URL:{createObjectURL:blob=>blob}, location:{search:"",protocol:"https:"}, setTimeout(){}});
  assert.equal(get("vmSection").hidden,true);
  get("tabs").children[2].onclick();
  assert.equal(get("vmSection").hidden,false);
  assert.equal(get("program").value,source);
  assert.equal(get("vmRun").textContent,"Run locally");
  get("vmRun").onclick();
  assert.match(get("vmStatus").textContent,/All calls passed/);
  assert.match(get("vmSteps").children[1].children.at(-1).textContent,/35 · 4/);
  get("submit").onclick();
  get("vmSource").onclick();
  get("vmExport").onclick();
  assert.equal(await files.get("program.vm1").text(),source);
  const request = JSON.parse(await files.get("request.json").text());
  assert.deepEqual(request,{network:"QBX-devnet-v7", action:compile(source).action});
  const fixture = JSON.parse(await files.get("vm1-scenario.json").text());
  assert.equal(simulate(fixture).contract.data.slots[0],35);
  get("lang").onclick();
  assert.equal(get("vmRun").textContent,"本地运行");
  assert.match(get("vmStatus").textContent,/全部通过/);
  assert.equal(get("vmRecord").textContent,"记录结果");
  get("vmRecord").onclick();
  assert.match(get("vmStatus").textContent,/全部检查通过 · 24/);
  assert.equal(get("vmRecord").disabled,true);
  assert.equal(get("vmSaveChecks").disabled,false);
  get("vmSaveChecks").onclick();
  const file = JSON.parse(await files.get("vm1-checks.json").text());
  assert.equal(replay(file,"QBX-devnet-v7").checks.ok,true);
  get("vmCalls").value="25 0 | slot0=25\n10 25 | slot0=36";
  get("vmCalls").oninput();
  assert.equal(get("vmSaveChecks").disabled,true);
  get("vmRun").onclick();
  assert.match(get("vmStatus").textContent,/结果不符，调用序号 2/);
  get("lang").onclick();
  assert.match(get("vmStatus").textContent,/Mismatch at call 2/);
  assert.match(get("vmSteps").children[1].children[1].textContent,/Expected 36 .*Actual 35/);
  get("vmCalls").value=controls.calls;
  get("vmCalls").oninput();
  get("lang").onclick();
  get("vmRole").value="guest";
  get("vmRole").oninput();
  assert.equal(get("vmExport").disabled,true);
  assert.equal(get("vmSteps").children.length,0);
  get("vmRun").onclick();
  assert.match(get("vmStatus").textContent,/停止于调用 1/);
  get("program").value="require owner\nslot0 = min(a, b";
  get("program").oninput();
  assert.match(get("warning").textContent,/行 2.*此处需要/);
  assert.equal(get("vmRun").disabled,true);
  assert.equal(get("submit").disabled,true);
  assert.equal(get("vmExport").disabled,true);
  get("lang").onclick();
  assert.match(get("warning").textContent,/Line 2.*Expected/);
});

test("two Core peers execute compiled ML-DSA-87 actions, then independent Python replay verifies their state", async t => {
  const net = await cluster(2);
  t.after(net.close);
  await net.start(1);
  await net.start(2);
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const sender=addr(pubkey(key));
  await net.mine(1,sender);
  await net.matched([1,2],1);
  const {action,fee} = compile(source);
  const preview = replay({...checked,calls:checked.calls.split("\n").slice(0,2).join("\n")},CHAIN);
  assert.equal(preview.checks.ok,true);
  assert.deepEqual(preview.scenario,rehearse(action,controls).scenario);
  let id;
  for (let i=0;i<3;i++) {
    const input=i===0 ? action : ["call",id,...preview.scenario.actions[i-1].slice(2)];
    const tx=actionTx(key,input,i);
    assert.equal(tx.fee,i===0 ? fee : preview.steps[i-1].fee);
    const result=await net.rpc(1,"submit",{tx});
    assert.ok(result.added);
    if (!i) id=result.id;
    const time=(await net.status(1)).head.time;
    await until(()=>time<clock()+FUTURE,"timestamp",6000);
    await net.mine(1,"c".repeat(64));
    await net.matched([1,2],2+i);
    const current=(await net.rpc(2,"state",{prefix:"asset:"+id})).entries[0];
    assert.equal(current.data.calls,i);
    if(i>0) assert.deepEqual(current.data.slots,preview.steps[i-1].slots);
  }
  const ledger=join(net.tmp,"editor.jsonl"), tip=join(net.tmp,"tip.json");
  run("export",net.dir(1),ledger);
  run("checkpoint",net.dir(2),tip);
  const pythonResult=JSON.parse(execFileSync("python3",[join(import.meta.dirname,"..","verify.py"),
    "--contracts",ledger,"--tip",tip], {timeout:30000,encoding:"utf8"}));
  assert.equal(pythonResult.transactions,3);
  assert.deepEqual(pythonResult.contracts["asset:"+id].data.slots,preview.steps.at(-1).slots);
  assert.deepEqual(pythonResult.contracts["asset:"+id].data.code,action[2]);
  assert.equal(pythonResult.accounts[sender].nonce,3);
  assert.equal((await net.rpc(2,"audit")).transactions,3);
});
