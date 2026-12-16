import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import { checkedAddress, checkTransfer, txid } from "../core/network.mjs";
import { makeRequest } from "../core/station.mjs";
import { createVault } from "../core/vault.mjs";
import { makeDraft } from "../node/mobile/draft.js";
import { recoverBackup, reviewOffline, signOffline, verifyPracticePayment } from "../node/mobile/signer.js";
import { mobileFiles } from "../scripts/build-mobile.mjs";

const raw = "a".repeat(64), checked = checkedAddress(raw);
const json = x => new Blob([JSON.stringify(x)]);
const password = crypto.randomUUID();
const original = await createVault(password);
const { signer, html } = mobileFiles();

test("offline signer authenticates only a complete encrypted browser backup", async () => {
  const recovered = await recoverBackup(json(original), password);
  assert.deepEqual(recovered, original);
  assert.ok(Object.isFrozen(recovered));
  await assert.rejects(recoverBackup(json(original), crypto.randomUUID()));
  for (const change of [{address:raw}, {version:"Core"}, {extra:"unexpected"}, {ciphertext:"0".repeat(96)}])
    await assert.rejects(recoverBackup(json({...original,...change}), password));
  await assert.rejects(recoverBackup(new Blob(['{"address":"other",', JSON.stringify(original).slice(1)]), password));
  await assert.rejects(recoverBackup({size:3001, text(){throw Error("Read too early");}}, password), /Invalid backup/);
});

test("strict offline review binds checked recipient, amount, wallet, time and nonce", async () => {
  const draft = await makeDraft(checked, "1.25");
  const file = json(draft);
  for (const nonce of ["", "01", "1.2", "1 ", "2e0", "-1", 1, "9007199254740991"])
    await assert.rejects(reviewOffline(original, file, nonce), /nonce/);
  const review = await reviewOffline(original, file, "7");
  assert.ok(Object.isFrozen(review));
  const tx = await signOffline(original, password, review);
  assert.equal(checkTransfer(tx, {nonce:7,balance:125000000}), original.address);
  assert.throws(() => checkTransfer(tx, {nonce:8,balance:125000000}), /nonce/);
  assert.throws(() => checkTransfer({...tx,amount:1}, {nonce:7,balance:125000000}), /signature/);
  assert.throws(() => checkTransfer(tx, {nonce:7,balance:124999999}), /balance/);
  await assert.rejects(signOffline(original, password, review, () => false));
  await assert.rejects(signOffline(original, password, Object.freeze({...review,expires:Date.now()-1})));
  await assert.rejects(signOffline({...original,address:raw}, password, review));
  await assert.rejects(reviewOffline(original, json({...draft, amount:"2"}), "0"));
  await assert.rejects(reviewOffline(original, json(await makeDraft(checkedAddress(original.address), "1")), "0"), /Self/);
  await assert.rejects(reviewOffline(original, json(await makeDraft(checked.slice(0,-1)+(checked.endsWith("f")?"0":"f"), "1")), "0"), /checksum/);
});

test("practice payment matches only the recovered sender, one atom, expected recipient and original signature", async () => {
  const review = await reviewOffline(original, json(await makeDraft(checked, "0.00000001")), "0");
  const tx = await signOffline(original, password, review);
  const verify = (payment, from = original.address, to = raw) => verifyPracticePayment(payment, from, to);
  assert.equal(verify(JSON.parse(JSON.stringify(tx))), true);
  assert.throws(() => verify(tx, raw), /signature/);
  assert.throws(() => verify(tx, original.address, "b".repeat(64)), /Unexpected/);
  for (const change of [{amount:2}, {nonce:1}, {chain:"QBX-core"}, {to:"c".repeat(64)}])
    assert.throws(() => verify({...tx,...change}), /Unexpected/);
  const sig = (tx.sig[0] === "f" ? "e" : "f") + tx.sig.slice(1);
  assert.throws(() => verify({...tx,sig}), /signature/);
  assert.throws(() => verify({...tx,extra:true}), /schema/);
});

const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
test("standalone no-network page pins inline script and style and has no script dependencies", () => {
  assert.match(html, /data-portable/);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /default-src 'none'/);
  for (const [type,body] of [["script",script],["style",html.match(/<style>([\s\S]*?)<\/style>/)[1]]]){
    const sha = createHash("sha256").update(body).digest("base64");
    assert.ok(html.includes(type + "-src 'sha256-" + sha + "'"));
  }
  for(const text of [html,signer]) assert.doesNotMatch(text,/\bfetch\(|WebSocket|XMLHttpRequest|sendBeacon|https?:\/\/|\p{Script=Arabic}|dir="rtl"|\ssrc="/u);
});

// Execute the actual built page without a browser. Only file events, document
// controls and object URLs exist. There is no network or persistent storage.
function portable(webCrypto = crypto) {
  const controls = new Map(), downloads = new Map(), timers = new Map();
  let time = 0, id = 0;
  function advance(ms, run = true) {
    time += ms;
    for (const [key, timer] of timers) {
      if (run && time >= timer.wake) {
        timers.delete(key);
        timer.fn();
      }
    }
  }
  function target() {
    const events = {};
    return {
      dataset:{}, addEventListener(name,fn){events[name]=fn;},
      fire(name,event){return events[name](event);},
      removeAttribute(name){delete this[name];},
    };
  }
  const get = selector => {
    assert.ok(html.includes(selector[0] === "#" ? 'id="' + selector.slice(1) + '"' : "<" + selector), selector);
    if(!controls.has(selector)) controls.set(selector,target());
    return controls.get(selector);
  };
  const doc = {...target(), hidden:false, documentElement:{hasAttribute:key=>key==="data-portable"}, querySelector:get};
  const win = {
    performance:{now:()=>time},
    setTimeout(fn,ms){timers.set(++id,{wake:time+ms,fn}); return id;},
    clearTimeout(id){timers.delete(id);},
    ...target(), location:{href:"file:///QBX-Offline-Wallet.html", search:""},
    URL:{
      createObjectURL(blob){const url="blob:"+crypto.randomUUID(); downloads.set(url,blob); return url;},
      revokeObjectURL(url){assert.ok(downloads.delete(url));},
    },
  };
  runInNewContext(script, {
    document: doc, window: win, crypto:webCrypto, URL, URLSearchParams, TextEncoder,
    TextDecoder, Blob, Uint8Array, Uint32Array, Int32Array, DataView, ArrayBuffer,
  }, {timeout:3000});
  return {doc,win,get,downloads,advance,timers};
}

test("actual standalone controls recover and sign, clear secrets and revoke stale files in EN and zh-CN", async () => {
  for (const lang of ["en","zh-CN"]) {
    const {doc,win,get,downloads}=portable();
    const zh=lang==="zh-CN";
    assert.equal(doc.documentElement.lang,"en");
    assert.equal(get("#retry").hidden,true);
    if(zh) get("#language").fire("click");
    assert.equal(doc.documentElement.lang,lang);
    assert.equal(get("#signTitle").textContent,zh?"离线签名":"Sign offline");
    get("#draftFile").files=[json(await makeDraft(makeRequest(raw,"0.00000001"),""))];
    await get("#draftFile").fire("change");
    assert.equal(get("#prepared").hidden,false);
    get("#backup").files=[json(original)];
    get("#backup").fire("change");
    get("#pass").value=password;
    const recovery=get("#recover").fire("click");
    assert.equal(get("#pass").value,"");
    await recovery;
    assert.equal(get("#sender").textContent,checkedAddress(original.address));
    get("#nonce").value="0";
    await get("#inspect").fire("click");
    assert.equal(get("#review").hidden,false);
    assert.ok(get("#check").textContent.includes(checked));
    assert.ok(get("#check").textContent.includes("0.00000001 QBX"));
    get("#confirm").value=password;
    const stale=get("#sign").fire("click");
    get("#nonce").fire("input");
    await stale;
    assert.equal(downloads.size,1);
    assert.equal(get("#review").hidden,true);
    await get("#inspect").fire("click");
    get("#confirm").value=password;
    const signed=get("#sign").fire("click");
    assert.equal(get("#confirm").value,"");
    await signed;
    assert.equal(get("#result").hidden,false);
    const tx=JSON.parse(await downloads.get(get("#signed").href).text());
    assert.equal(checkTransfer(tx,{balance:1,nonce:0}),original.address);
    assert.deepEqual(Object.keys(tx).sort(),["amount","chain","nonce","pub","sig","to"]);
    assert.equal(get("#txid").textContent,txid(tx));
    get("#amount").fire("input");
    assert.equal(downloads.size,0);
    assert.equal(get("#signed").href,undefined);
    assert.equal(get("#result").hidden,true);
    win.fire("pagehide");
    assert.equal(get("#sender").textContent,"");
    assert.equal(get("#unlocked").hidden,true);
  }
});

test("rehearsal exercises a fresh encrypted in-memory backup in each language without touching a selected file", async () => {
  const {get,downloads,doc} = portable();
  const result = get("#testResult");
  const button = get("#testRun");
  let reads = 0;
  Object.defineProperty(get("#backup"), "files", {get(){ reads++; throw Error("No file reads allowed"); }});
  for (const zh of [false,true]) {
    assert.equal(get("#testTitle").textContent,zh?"恢复检查":"Recovery check");
    assert.equal(button.textContent,zh?"运行恢复检查":"Run recovery check");
    assert.match(get("#lockNote").textContent,zh?/2 分钟/:/2 minutes/);
    const check = button.fire("click");
    assert.equal(button.disabled,true);
    assert.equal(result.dataset.state,"running");
    await button.fire("click"); // A repeated tap cannot start a second job.
    await check;
    assert.equal(button.disabled,false);
    assert.equal(result.dataset.state,"pass");
    assert.match(result.textContent,zh?/恢复检查通过/:/Recovery passed/);
    assert.match(result.textContent,zh?/修改金额后验证失败/:/changed amount was rejected/);
    assert.equal(get("#testReportPanel").hidden,false);
    assert.equal(get("#testReportLabel").textContent,zh?"本地检查报告":"Local check report");
    assert.deepEqual(JSON.parse(get("#testReport").textContent), {
      format:"QBX-offline-check-1", network:"QBX-testnet-v5", scope:"temporary-wallet",
      backupRestored:true, challengeVerified:true, paymentVerified:true,
      alteredAmountRejected:true, paymentSent:false,
    });
    get("#testReportPanel").open = true;
    assert.equal(get("#unlocked").hidden,true);
    assert.equal(get("#signed").href,undefined);
    assert.equal(downloads.size,0);
    assert.equal(reads,0);
    get("#language").fire("click");
    assert.match(result.textContent,zh?/Recovery passed/:/恢复检查通过/);
    const cancelled = button.fire("click");
    assert.equal(get("#testReportPanel").hidden,true);
    assert.equal(get("#testReportPanel").open,false);
    assert.equal(get("#testReport").textContent,"");
    doc.hidden=true;
    doc.fire("visibilitychange");
    doc.hidden=false;
    doc.fire("visibilitychange");
    await cancelled;
    assert.equal(result.dataset.state,"interrupted");
    assert.equal(button.disabled,false);
  }
  const offline = portable({ getRandomValues:crypto.getRandomValues.bind(crypto) });
  await offline.get("#testRun").fire("click");
  assert.equal(offline.get("#testResult").dataset.state,"fail");
  assert.equal(offline.get("#testReportPanel").hidden,true);
  assert.equal(offline.get("#testReport").textContent,"");
  assert.match(offline.get("#testResult").textContent,/Web Crypto/);
  offline.get("#language").fire("click");
  assert.match(offline.get("#testResult").textContent,/恢复检查失败/);
});

test("a failed draft recheck or interruption after recovery cannot produce a passing report", async () => {
  for (const interrupt of [false, true]) {
    let calls = 0;
    const subtle = new Proxy(crypto.subtle, {get(target, key) {
      if (key !== "digest") return target[key].bind(target);
      return async (...args) => {
        const bytes = await target.digest(...args);
        if (++calls === 2) {
          if (interrupt) doc.fire("freeze");
          else new Uint8Array(bytes)[0] ^= 1;
        }
        return bytes;
      };
    }});
    const {get, doc, downloads} = portable({ getRandomValues:crypto.getRandomValues.bind(crypto), subtle });
    await get("#testRun").fire("click");
    assert.equal(calls, 2);
    assert.equal(get("#testResult").dataset.state, interrupt ? "interrupted" : "fail");
    assert.equal(get("#testReportPanel").hidden, true);
    assert.equal(get("#testReport").textContent, "");
    assert.equal(downloads.size, 0);
  }
});

function restore(get) {
  get("#backup").files=[json(original)];
  get("#backup").fire("change");
  get("#pass").value=password;
  return get("#recover").fire("click");
}

async function prepareReview(get) {
  get("#draftFile").files=[json(await makeDraft(checked,"1"))];
  await get("#draftFile").fire("change");
  await restore(get);
  get("#nonce").value="0";
  await get("#inspect").fire("click");
  assert.equal(get("#review").hidden,false);
  get("#confirm").value=password;
}

function locked({get,timers,downloads}) {
  assert.equal(get("#unlocked").hidden,true);
  assert.equal(get("#result").hidden,true);
  assert.equal(get("#review").hidden,true);
  for (const id of ["pass","confirm","nonce","backup"]) assert.equal(get("#"+id).value,"");
  for (const id of ["sender","check","txid"]) assert.equal(get("#"+id).textContent,"");
  assert.equal(get("#signed").href,undefined);
  assert.equal(timers.size,0);
  assert.equal(downloads.size,get("#save").href ? 1 : 0);
  assert.match(get("#signStatus").textContent,/Signing locked|签名已锁定/);
}

test("two minute signing timeout clears a password and revokes an existing signed link while retaining only the public draft", async () => {
  const state=portable(), {get,advance,downloads,timers}=state;
  get("#pass").value=password;
  get("#signPanel").fire("input");
  advance(120000);
  locked(state);
  await prepareReview(get);
  await get("#sign").fire("click");
  assert.equal(downloads.size,2);
  advance(119999);
  get("#signPanel").fire("pointerdown");
  assert.equal(timers.size,1);
  advance(119999);
  assert.equal(get("#unlocked").hidden,false);
  advance(1);
  locked(state);
  get("#language").fire("click");
  assert.match(get("#signStatus").textContent,/签名已锁定/);
});

test("hidden and frozen pages cannot finish an earlier backup restore or signature", async () => {
  const state=portable(), {get,doc}=state;
  const recovery=restore(get);
  doc.hidden=true;
  doc.fire("visibilitychange");
  doc.hidden=false;
  doc.fire("visibilitychange");
  await recovery;
  locked(state);
  await prepareReview(get);
  const pending=get("#sign").fire("click");
  doc.fire("freeze");
  await pending;
  locked(state);
  await restore(get);
  assert.equal(get("#unlocked").hidden,false);
});

test("throttled timeout cannot be bypassed by resuming an old signing action",async()=>{
  const state=portable(), {get,advance}=state;
  await prepareReview(get);
  advance(120000,false);
  await get("#sign").fire("click");
  locked(state);
  await prepareReview(get);
  const signing=get("#sign").fire("click");
  advance(120000,false);
  await signing;
  locked(state);
});
