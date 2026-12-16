// QBX Core 0.6/0.7 · read-only block observations from local API processes.
// No saved data, transaction submission, wallet access or background polling.
function requireValue(value, reason) {
  if (!value) throw new Error(reason);
}
const isHash = (s, n) => typeof s === "string" && s.length === n && /^[0-9a-f]+$/.test(s);
const validHeight = n => Number.isSafeInteger(n) && n > 0;
const unique = list => new Set(list).size === list.length;
const sameTip = (a,b) => a.height === b.height && a.id === b.id;
const LIMIT = 65536;

async function readJson(port, path, deadline) {
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), deadline);
  try {
    const reply = await fetch("http://127.0.0.1:" + port + "/v1/" + path, {
      method:"GET", cache:"no-store", credentials:"omit", redirect:"error",
      signal:request.signal, headers:{Accept:"application/json"}
    });
    requireValue(reply.ok && reply.body, "offline");
    requireValue(Number(reply.headers.get("content-length") || 0) <= LIMIT, "oversize");
    const reader = reply.body.getReader(), decoder = new TextDecoder("utf-8",{fatal:true});
    let size = 0, text = "";
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      requireValue(size <= LIMIT, "oversize");
      text += decoder.decode(part.value,{stream:true});
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    clearTimeout(timer);
    request.abort();
  }
}

function createObserver({network, members, timeoutMs = 3000, requireHybrid = false}, read = readJson) {
  requireValue(/^QBX-devnet-v[67](-(capacity|rapid|velocity))?$/.test(network) && typeof network === "string", "network");
  requireValue(typeof requireHybrid === "boolean","transport");
  requireValue(Array.isArray(members) && members.length >= 3 && members.length <= 16, "roster");
  requireValue(Number.isInteger(timeoutMs) && timeoutMs >= 50 && timeoutMs <= 15000, "timeout");
  const roster = Array.from(members, ({node,port}) => {
    requireValue(typeof node === "string" && /^node([1-9]|1[0-6])$/.test(node), "identity");
    requireValue(Number.isInteger(port) && port >= 1024 && port <= 65535, "port");
    return {node,port};
  });
  requireValue(unique(roster.map(i=>i.node)) && unique(roster.map(i=>i.port)), "duplicate");
  const threshold = Math.floor(roster.length / 2) + 1;
  const maxTx = /-(capacity|rapid|velocity)$/.test(network) ? 64 : 32;
  const active = new Map();

  async function sample({node,port}, height) {
    const readTip = async () => {
      const s = await read(port, "status", timeoutMs);
      requireValue(s.network === network && s.node === node, "identity");
      requireValue(!requireHybrid || s.transport === "hybrid","transport");
      requireValue((s.head.height === 0 || validHeight(s.head.height)) &&
        isHash(s.head.id, 128), "tip");
      return {id:s.head.id, height:s.head.height};
    };
    try {
      for (let attempt=0;attempt<2;attempt++) {
        const first = await readTip();
        if (first.height < height) return {node, state:"behind", tip:first};
        const block = await read(port, "blocks/" + height, timeoutMs);
        const last = await readTip();
        if (!sameTip(first,last)) continue;
        requireValue(block.network === network && block.height === height &&
          isHash(block.hash,128) && Array.isArray(block.ids) &&
          block.ids.length <= maxTx && unique(block.ids) &&
          Array.from(block.ids).every(id=>isHash(id,64)), "block");
        if (height === last.height && block.hash !== last.id)
          return {node,state:"conflict",tip:last};
        return {node, state:"sample", tip:last, hash:block.hash, ids:[...block.ids]};
      }
      return {node,state:"moving"};
    } catch {
      return {node,state:"unavailable"};
    }
  }

  async function snapshot(height) {
    const results = await Promise.all(roster.map(item=>sample(item,height)));
    const valid = results.filter(x=>x.state === "sample");
    const tips = new Map();
    const competing = results.some(x=>{
      if (!x.tip) return false;
      const prior = tips.get(x.tip.height);
      tips.set(x.tip.height,x.tip.id);
      return prior !== undefined && prior !== x.tip.id;
    });
    const blocks = new Set(valid.map(x=>JSON.stringify([x.hash,x.ids])));
    const split = competing || blocks.size > 1 || results.some(x=>x.state === "conflict");
    const groups = new Map();
    for (const x of valid) {
      const key = x.tip.height + "/" + x.tip.id;
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(x);
    }
    const group = [...groups.values()].sort((a,b)=>b.length-a.length)[0] || [];
    const agreed = !split && group.length >= threshold;
    const state = split ? "conflict" : !agreed ? "inconclusive" :
      group.length === roster.length ? "unanimous" : "majority";
    return {
      network,height,state,threshold,requireHybrid,configured:roster.length,
      observed:valid.length, matching:agreed ? group.length : 0,
      tip:agreed ? group[0].tip : null,
      block:agreed ? group[0].hash : null,
      depth:agreed ? group[0].tip.height-height+1 : null,
      ids:agreed ? group[0].ids : null,
      nodes:results.map(x=>({node:x.node,state:x.state,
        inMajority:agreed && group.includes(x),height:x.tip?.height ?? null}))
    };
  }
  return async function observe(height, transactions) {
    requireValue(validHeight(height), "height");
    requireValue(Array.isArray(transactions) && transactions.length > 0 &&
      transactions.length <= maxTx, "batch");
    const ids = Array.from(transactions);
    requireValue(unique(ids) && ids.every(id=>isHash(id,64)), "transaction");
    if (!active.has(height)) {
      requireValue(active.size < 4, "busy");
      const work = snapshot(height).finally(()=>active.delete(height));
      active.set(height,work);
    }
    const {ids:observed, ...report} = await active.get(height);
    const found = observed && new Set(observed);
    return {...report,tip:report.tip && {...report.tip},nodes:report.nodes.map(x=>({...x})),
      transactions:ids.map(id=>({id, observation:!found ? "unknown" :
        found.has(id) ? "in-block" : "absent-at-height"}))};
  };
}

async function suite() {
  const tests = [];
  const node = i => ({node:"node"+i,port:48000+i});
  const members = Array.from({length:3},(_,i)=>node(i+1));
  const network = "QBX-devnet-v7-capacity";
  const tip = "a".repeat(128), fork = "b".repeat(128);
  const ids = Array.from({length:64},(_,i)=>(i+1).toString(16).padStart(64,"0"));
  const roster = {network,members};
  const recorded = (custom=()=>{}, r=roster) => {
    const attempts = new Map();
    let calls=0;
    const run=createObserver(r,async (port,path)=>{
      calls++;
      const index=port-48000;
      const key=port+"-"+path;
      const n=(attempts.get(key)||0)+1;
      attempts.set(key,n);
      const s=path==="status"
        ? {network:r.network,node:"node"+index,head:{height:14,id:tip}}
        : {network:r.network,height:14,hash:tip,ids:ids.slice(0,/-(capacity|rapid|velocity)$/.test(r.network)?64:32)};
      custom(s,index,n,path);
      return s;
    });
    return {read:run, count:()=>calls};
  };
  function ok(value,why) { if(!value) throw Error(why); tests.push(why); }
  async function rejects(action,why) {
    let rejected=false;try {await action()} catch {rejected=true}
    ok(rejected,why);
  }
  const whole=recorded();
  const answers=await Promise.all(ids.map(i=>whole.read(14,[i])));
  ok(answers.every(a=>a.transactions.length===1 && a.state==="unanimous" &&
      a.transactions[0].observation==="in-block" && a.depth===1) && whole.count()===9,"64 simultaneous observations use nine reads");
  const second=await whole.read(14,ids);
  ok(whole.count()===18 && second.transactions.length===64,"completed reads do not persist");
  const sample=(custom,r=roster)=>recorded(custom,r).read(14,[ids[0]]);
  const down=await sample((s,i)=>{if(i===2)throw Error()});
  ok(down.state==="majority" && down.matching===2 && down.threshold===2,"one offline");
  const half=await sample((s,i)=>{if(i>2)throw Error()}, {network,members:[...members,node(4)]});
  ok(half.state==="inconclusive" && !half.block && half.transactions[0].observation==="unknown","two of four cannot decide");
  const roll=await sample((s,i,n)=>{if(i===1 && n===1 && s.head)s.head.height++});
  ok(roll.state==="unanimous","moving tip sampled again");
  const moving=await sample((s,i,n)=>{if(s.head)s.head.height+=n});
  ok(moving.state==="inconclusive" && moving.nodes.every(x=>x.state==="moving"),"moving tips do not count");
  const split=await sample((s,i)=>{if(i===1){if(s.head)s.head.id=fork;else s.hash=fork}});
  ok(split.state==="conflict" && split.depth===null && !split.block,"same height fork");
  const absent=await sample(s=>{if(s.ids)s.ids.shift()});
  ok(absent.transactions[0].observation==="absent-at-height","absence limited to inspected block");
  const changed=await sample((s,i)=>{if(i===2 && s.ids)s.ids.shift()});
  ok(changed.state==="conflict" && changed.transactions[0].observation==="unknown","disagreement even with same block identifier");
  const lag=await sample((s,i)=>{if(i===1 && s.head)s.head.height--});
  ok(lag.state==="majority" && lag.nodes[0].state==="behind","lagging node");
  const badBlock=await sample((s,i)=>{if(i===2 && s.ids)s.hash=fork});
  ok(badBlock.state==="conflict","head disagrees with returned block");
  const isolated=await sample((s,i)=>{if(i!==2)s.network="QBX-devnet-v6"});
  ok(isolated.state==="inconclusive" && isolated.observed===1,"other chains excluded");
  const identity=await sample(s=>{if(s.head)s.node="node1"});
  ok(identity.observed===1 && !identity.block,"repeated peer identity excluded");
  const stray=await sample(s=>{if(s.ids)s.ids[3]=ids[0]});
  ok(stray.observed===0 && stray.state==="inconclusive","duplicate in block");
  const kind=await sample(s=>{if(s.ids)s.ids[0]=null});
  ok(kind.observed===0,"malformed block");
  const older=await sample(s=>{if(s.head){s.head.height=19;s.head.id=fork}});
  ok(older.depth===6 && older.state==="unanimous","observation depth");
  const otherHeight=await sample(s=>{if(s.ids)s.height++});
  ok(otherHeight.state==="inconclusive","wrong height");
  const blind=await sample(()=>{throw Error()});
  ok(blind.state==="inconclusive" && blind.observed===0,"all offline");
  const differentTips=await sample((s,i)=>{if(s.head)s.head.height+=i});
  ok(differentTips.state==="inconclusive","tips at different heights");
  await rejects(()=>createObserver({network,members:[node(1),node(2),{...node(3),port:48002}]}),"duplicate port");
  await rejects(()=>createObserver({network,members:[node(1),node(2),{...node(3),node:'node2'}]}),"duplicate roster ID");
  await rejects(()=>createObserver({network:"QBX-mainnet",members}),"unsupported network");
  await rejects(()=>createObserver({network,members:members.slice(0,2)}),"insufficient members");
  await rejects(()=>whole.read(0,ids),"invalid height");
  await rejects(()=>whole.read(14,[ids[0],ids[0]]),"duplicate query ID");
  await rejects(()=>whole.read(14,["a"]),"short query ID");
  await rejects(()=>whole.read(14,[]),"empty query");
  await rejects(()=>recorded(undefined,{network:"QBX-devnet-v6",members}).read(14,ids),"standard limit");
  for (const n of ["QBX-devnet-v6","QBX-devnet-v7","QBX-devnet-v6-capacity","QBX-devnet-v7-capacity","QBX-devnet-v6-rapid","QBX-devnet-v7-rapid","QBX-devnet-v6-velocity","QBX-devnet-v7-velocity"]) {
    const a=await sample(()=>{},{network:n,members});
    ok(a.state==="unanimous" && a.network===n,n);
  }
  const sixteen=await sample(()=>{},{network,members:Array.from({length:16},(_,i)=>node(i+1))});
  ok(sixteen.threshold===9 && sixteen.matching===16,"full roster");
  const downgraded = await sample((s,i)=>{if(s.head)s.transport=i>1?"standard":"hybrid"},
    {...roster,requireHybrid:true});
  ok(downgraded.state==="inconclusive" && downgraded.observed===1,"required transport");
  const reboot=recorded((s,i,n)=>{if(n===1 && s.head) throw Error()});
  const outage = await reboot.read(14,ids);
  const resumed = await reboot.read(14,ids);
  ok(!outage.block && resumed.state==="unanimous","fresh retry after outage");
  const reorg=recorded((s,i,n,path)=>{
    const replaced = path==="status" ? n>2 : n>1;
    if(s.head && replaced) s.head.id=fork;
    if(s.ids && replaced){s.hash=fork;s.ids=[]}
  });
  const a=await reorg.read(14,[ids[0]]);
  const b=await reorg.read(14,[ids[0]]);
  ok(a.block!==b.block && b.transactions[0].observation==="absent-at-height","no stale inclusion after reorg");
  const bad = await sample(s=>{if(s.ids)s.ids.push("f".repeat(64))});
  ok(bad.state==="inconclusive","oversized list");
  const fresh = recorded();
  const x = await Promise.all([fresh.read(14,[ids[0]]),fresh.read(14,[ids[1]])]);
  x[0].tip.id=fork;
  x[0].nodes.length=0;
  ok(x[1].tip.id===tip && x[1].nodes.length===3 && fresh.count()===9,"shared reads isolate results");
  const waiting = [1,2,3,4].map(i=>fresh.read(i,[ids[0]]));
  await rejects(()=>fresh.read(5,[ids[0]]),"in-flight height cap");
  await Promise.all(waiting);
  const pending = recorded((s,i,n)=>{if(s.head && n===1) s.head.height=13});
  const ahead=await pending.read(14,[ids[0]]);
  ok(ahead.state==="inconclusive" && ahead.transactions[0].observation==="unknown","future block");
  const pairs=[network,"QBX-devnet-v6"];
  let observations=0;
  for (const chain of pairs) {
    for(let n=3;n<=16;n++) {
      const ms=Array.from({length:n},(_,i)=>node(i+1));
      for(let online=0;online<=n;online++) {
        const r=await sample((s,i)=>{if(i>online)throw Error()}, {network:chain,members:ms});
        const majority=online*2>n;
        if(Boolean(r.block)!==majority || r.observed!==online)throw Error("threshold");
        observations++;
      }
    }
  }
  ok(observations===294,"294 roster and outage combinations");
  return tests;
}

// Optional integration test. Imports the official kit only when explicitly selected.
// Run from a fresh, verified local kit. Uses disposable loopback processes.
async function integration(version) {
  requireValue(version==="6" || version==="7","version");
  const {setEnvironmentData}=await import("node:worker_threads");
  const {generateKeyPairSync}=await import("node:crypto");
  setEnvironmentData("qbx-devnet", Number(version));
  const {CHAIN,addr,pubkey,payment,txid}=await import("./protocol.mjs");
  const {cluster,until}=await import("./test/cluster.mjs");
  const {startApi}=await import("./api.mjs");
  const members=[], endpoints=[], all=[1,2,3];
  const net=await cluster(3,"discovery");
  try {
    for(const i of all) {
      await net.start(i);
      const api=await startApi(net.dir(i));
      endpoints.push(api);
      members.push({node:"node"+i,port:Number(new URL(api.origin).port)});
    }
    const sk=generateKeyPairSync("ml-dsa-87").privateKey;
    const miner=addr(pubkey(sk));
    const observe=createObserver({network:CHAIN,members,
      requireHybrid:process.env.QBX_TRANSPORT==="hybrid"});
    await net.mine(1,miner);
    await net.matched(all,1);
    const tx=payment(sk,"e".repeat(64),100,0);
    const id=txid(tx);
    await net.rpc(1,"submit",{tx});
    await until(async()=> (await net.status(2)).pending===1,"propagation");
    const pending=await observe(2,[id]);
    requireValue(pending.state==="inconclusive","future height");
    await net.mine(2,miner);
    await net.matched(all,2);
    const unanimous=await observe(2,[id]);
    requireValue(unanimous.state==="unanimous" &&
      unanimous.transactions[0].observation==="in-block","included");
    await net.stop(3);
    const degraded=await observe(2,[id]);
    requireValue(degraded.state==="majority" && degraded.matching===2,"offline");
    await net.start(3);
    await net.matched(all,2);
    const restored=await observe(2,[id]);
    requireValue(restored.state==="unanimous" && restored.block===unanimous.block,"recovered");
    return {network:CHAIN,states:[pending,unanimous,degraded,restored].map(r=>r.state)};
  } finally {
    try {await Promise.allSettled(endpoints.map(api=>api.close()))}
    finally {await net.close()}
  }
}

async function main(args) {
  if (args.length===1 && args[0]==="--self-test") {
    const names=await suite();
    return {fixtures:true,passed:names.length,checks:names};
  }
  if(args.length===2 && args[0]==="--lab-test")return {integration:true,...await integration(args[1])};
  const [network,height,mapping,...ids]=args;
  const requireHybrid = ids[0]==="--hybrid";
  if(requireHybrid) ids.shift();
  const usage = "node qbx-observer.mjs NETWORK HEIGHT node1=48101,node2=48102,node3=48103 [--hybrid] TX_ID ...";
  requireValue(/^[1-9]\d*$/.test(height) && typeof mapping==="string" && ids.length,usage);
  const members=mapping.split(",").map(item=>{
    const m=/^(node\d+)=([1-9]\d{3,4})$/.exec(item);
    requireValue(m,usage);
    return {node:m[1],port:Number(m[2])};
  });
  return createObserver({network,members,requireHybrid})(Number(height),ids);
}

export {createObserver, suite, readJson};
if (import.meta.main) {
  // The integration path loads api.mjs, which imports this module. Finish module evaluation first.
  main(process.argv.slice(2)).then(report => {
    console.log(JSON.stringify(report,null,2));
    if(report.transactions && !["majority","unanimous"].includes(report.state))process.exitCode=2;
    else if(report.transactions && report.transactions.some(x=>x.observation!=="in-block"))process.exitCode=3;
  }).catch(e => {
    console.error("Observation failed / 观察失败",e.message);
    process.exitCode=1;
  });
}
