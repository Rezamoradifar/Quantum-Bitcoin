// Exercise shipped scripts against a minimal, offline DOM. This does not measure layout.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { setImmediate } from "node:timers/promises";
import { setEnvironmentData } from "node:worker_threads";
import { randomBytes } from "node:crypto";

setEnvironmentData("qbx-devnet", 7);
const { renderStudio, server } = await import("../studio.mjs");
const { CHAIN } = await import("../protocol.mjs");
const owner = "e".repeat(64), asset = "1".repeat(64);
const entries = [
  { kind:"QBX-20", name:"Unit", id:asset, symbol:"TOK", decimals:8, units:Number.MAX_SAFE_INTEGER },
  { kind:"QBX-20-offer", name:"Unit", id:asset, symbol:"TOK", decimals:8, units:7, listing:"2".repeat(64), price:17 },
  { kind:"QBX-721", name:"Archive", id:"3".repeat(64), symbol:"ART", serial:73, digest:"4".repeat(64) },
  { kind:"QBX-VM1", name:"Vault", id:"5".repeat(64), funds:101, calls:4, slots:[0,1,2,3,4,5,6,7] }
];
const snapshot = (network,cursor) => ({
  network, address:owner, checked:"qbx7:"+owner, balance:123400001, hash:"a".repeat(128), height:8,
  entries:cursor ? [] : entries, next:cursor ? null : "continue"
});

function mount(html, extra, local = "") {
  const elements = new Map(), get = id => elements.get(id);
  class Element {
    value = ""; children = []; dataset = {}; classList = { toggle() {} };
    constructor(text="", value="") { this.textContent=text; this.value=value; }
    set id(id) { elements.set(id,this); }
    set textContent(value) { this.children=[String(value)]; }
    get textContent() { return this.children.map(node=>node.textContent??node).join(""); }
    replaceChildren(...items) { this.children=items; }
    append(...children) { this.children.push(...children); }
    add(child) { this.append(child); }
    contains() { return false; }
    setAttribute() {} insertAdjacentHTML() {} scrollIntoView() {}
  }
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g)) new Element().id=id;
  const document = { documentElement:{dataset:{local}}, getElementById:get, createElement:()=>new Element(),
    querySelector:()=>null, querySelectorAll:()=>[], addEventListener() {} };
  const script = Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g), m=>m[1]).join("\n")
    .replace('import {createClient} from "./client.mjs";', "");
  runInNewContext(script,{ document, location:{search:"",protocol:"http:"}, URLSearchParams, Option:Element,
    setInterval() {}, innerWidth:360, ...extra });
  return get;
}

test("Studio shows exact holdings, only prepares drafts, resets changed snapshots and keeps hosted mode offline", async () => {
  const network="QBX-devnet-v7-velocity";
  const source=renderStudio().replaceAll("QBX-devnet-v7",network);
  const calls=[];
  let stale=false;
  async function fetch(path, options) {
    const data=JSON.parse(options.body);
    calls.push(data.cmd);
    const failed=stale&&data.cursor;
    return {ok:!failed,json:async()=>failed?{error:"stale_cursor"}:data.cmd==="view"?
      { owner, state:{entries:[],height:8}, balance:{spendable:200}, peers:2,pending:1 }:
      snapshot(network,data.cursor)};
  }
  const hosted=mount(renderStudio(),{fetch});
  assert.equal(hosted("local").hidden,true);
  assert.deepEqual(calls,[]);
  const get=mount(source,{fetch},"local");
  await setImmediate();
  assert.match(get("command").textContent,/QBX_PROFILE=velocity/);
  assert.equal(get("portfolioBalance").textContent,"1.23400001 QBX");
  assert.match(get("assetRows").textContent,/90071992\.54740991 TOK/);
  assert.match(get("assetRows").textContent,/0\.00000007 TOK/);
  assert.match(get("assetRows").textContent,/Locked in listing/);
  assert.match(get("assetRows").textContent,/ART #73/);
  assert.match(get("assetRows").textContent,/0\.00000101 QBX/);
  await get("nextAssets").onclick();
  assert.equal(get("assetPage").textContent,"Page 2");
  await get("previousAssets").onclick();
  get("lang").onclick();
  await setImmediate();
  assert.match(get("assetRows").textContent,/挂单锁定/);
  for (const [index,op] of ["transfer","cancel","move","call"].entries()) {
    get("assetRows").children[index].children.at(-1).children.at(-1).onclick();
    await setImmediate();
    assert.equal(get("actions").value,op);
    assert.equal(get(op==="cancel"?"offer":"asset").value,entries[index].listing??entries[index].id);
    if(op==="transfer") assert.equal(get("recipient").value+get("units").value,"");
    if(op==="move") assert.equal(get("serial").value,"73");
  }
  stale=true;
  await get("nextAssets").onclick();
  assert.match(get("portfolioStatus").textContent,/链已更新/);
  assert.equal(get("assetRows").children.length,0);
  assert.deepEqual([...new Set(calls)],["view","portfolio"]);
});

test("Explorer supports paged Core 0.7 holdings and creation receipts in both languages, isolated from Core 0.6", async () => {
  const source=readFileSync(new URL("../dashboard.html",import.meta.url),"utf8");
  for (const network of ["QBX-devnet-v6","QBX-devnet-v7-rapid"]) {
    let stale=false;
    const client={
      overview:async()=>({network,head:{height:0,id:"0".repeat(128)},blocks:[],resources:{rss:1}}),
      balance:async()=>({network,address:owner,balance:123400001}),
      portfolio:async(id,cursor)=>{
        if(stale&&cursor)throw Object.assign(Error(),{status:409});
        return snapshot(network,cursor);
      },
      receipt:async id=>({network,id,state:"unknown"})
    };
    const get=mount(source,{createClient:()=>client});
    await setImmediate();
    if(network.endsWith("v6")) {assert.ok(get("portfolioOption").disabled);continue;}
    get("kind").value="balance";
    get("query").value=owner;
    get("search").onsubmit({preventDefault(){}});
    await setImmediate();
    const rows=get("detail");
    rows.children.at(-1).onclick();
    await setImmediate();
    assert.match(rows.textContent,/90071992\.54740991 TOK/);
    assert.match(rows.textContent,/Locked in listing/);
    get("lang").onclick();
    await setImmediate();
    assert.match(rows.textContent,/挂单锁定/);
    const pressPage=()=>rows.children.at(-1).children.at(-1).children.at(-1).onclick();
    pressPage();
    await setImmediate();
    assert.match(rows.textContent,/页码 2/);
    pressPage();
    await setImmediate();
    const token=rows.children.find(el=>el.textContent.includes("90071992."));
    token.children.at(-1).children.at(-1).onclick();
    await setImmediate();
    assert.equal(get("query").value,asset);
    assert.equal(get("kind").value,"receipt");
    get("kind").value="portfolio";
    get("query").value=owner;
    get("search").onsubmit({preventDefault(){}});
    await setImmediate();
    stale=true;
    pressPage();
    await setImmediate();
    assert.match(get("heading").textContent,/链已更新/);
    assert.equal(rows.children.length,0);
  }
});

test("Studio reads only its own portfolio and never prompts to inspect assets", async t => {
  const {cluster}=await import("./cluster.mjs");
  const {newWallet,walletAddress}=await import("../identity.mjs");
  const net=await cluster(2);
  t.after(net.close);
  const file=net.tmp+"/portfolio.wallet";
  newWallet(file,randomBytes(24).toString("hex"));
  await net.start(1);
  let prompts=0;
  const web=await server(net.dir(1),file,async()=>{prompts++;return ""});
  t.after(()=>web.close());
  const html=await (await fetch(web.origin)).text();
  const tag=html.match(/data-local="([0-9a-f]+)"/)[1];
  const request = extra => fetch(web.origin+"/local", { method:"POST",
    headers:{origin:web.origin, "content-type":"application/json","x-qbx-studio":tag},
    body:JSON.stringify({cmd:"portfolio",cursor:null,...extra}) });
  const result=await (await request()).json();
  assert.equal(result.network,CHAIN);
  assert.equal(result.address,walletAddress(file));
  assert.deepEqual(result.entries,[]);
  assert.equal((await request({address:owner})).status,400);
  assert.equal(prompts,0);
});
