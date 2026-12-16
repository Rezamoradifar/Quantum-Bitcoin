/** Rolling upgrades of private, disposable loopback fleets. No external peers. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const v = process.argv.includes("--contracts") ? 7 : 6;
const packaged = process.argv.includes("--package");
const v42 = "eeda5c7eb9040aff9a0c74f9897695e9cfb4f06b";
const v39 = "6d7e8eb6186657c4fdb85e9e2ca02d2e76ad0b9a";
const v40 = "f2e5e9524a9d8536134d847dd81e4e311b48a029";
const root = join(import.meta.dirname, "..");
const tmp = mkdtempSync(join(tmpdir(), "qbx-rolling-"));
const hash = data => createHash("sha256").update(data).digest("hex");
const peers = [1,2,3], names = peers.map(i=>"node"+i);
setEnvironmentData("qbx-devnet", v);
process.env.QBX_TRANSPORT = "hybrid";
process.env.QBX_PROFILE = v === 6 ? "standard" : "velocity";

function release(label, revision) {
  const name = "QBX-Core-0." + v + ".0";
  const get = ext => revision ?
    execFileSync("git", ["show", revision + ":public/" + name + ext], {cwd:root,timeout:15000,maxBuffer:8 * 1024**2}) :
    readFileSync(join(root, "public", name + ext));
  const bytes = get(".zip"), pin = hash(bytes);
  assert.equal(get(".sha256").toString().trim(), pin + "  " + name + ".zip");
  const file = join(tmp, label + ".zip"), dir = join(tmp, label);
  writeFileSync(file, bytes, {flag:"wx"});
  execFileSync("python3", ["-B", "-m", "zipfile", "-e", file, dir]);
  return {file,pin,kit:join(dir,name)};
}

// Inject faults in the calling harness only. Leave installed artifacts unmodified.
const inject = `
import sys
import rollout
start, observe = rollout.Fleet.start, rollout.Fleet.observe
def startup(self, node):
    start(self,node)
    if node.name == 'node2' and self.pins[node] == self.new:
        p = self.processes[node]
        p.terminate()
        p.wait(timeout=10)
def crash(self, seconds):
    p = self.processes[self.nodes[-1]]
    p.kill()
    p.wait(timeout=10)
    observe(self, seconds)
mode = sys.argv.pop(1)
if mode=='startup': rollout.Fleet.start = startup
if mode=='crash': rollout.Fleet.observe = crash
sys.exit(rollout.main())
`;

let cluster;
try {
  const base = process.argv.includes("--from42") ? v42 : v40;
  const old = release("old", packaged?base:v39), next = release("next",packaged?null:v40);
  assert.notEqual(old.pin,next.pin);
  const script = packaged ? next.kit : join(root,"lab");
  const load = name => import(pathToFileURL(join(old.kit,name)).href);
  const p = await load("protocol.mjs");
  const lib = await load("test/cluster.mjs");
  cluster = await lib.cluster(3,"discovery");
  const { dir, rpc, start, stop, mine, matched } = cluster;
  const roster = dirname(dir(1));
  const identities = () => peers.map(n => ["config.json","transport.pem","ca.pem","transport.key"].map(f=>hash(readFileSync(join(dir(n),f)))));
  const prior = identities();
  const valid = () => peers.map(n => JSON.parse(readFileSync(join(dir(n),".qbx-update/current/record.json"))).zipSha256);
  const run = (mode="",expect=0,pin=next.pin) => {
    const cmd = mode ? ["-c",inject,mode] : ["rollout.py"];
    const result = spawnSync("python3", ["-B",...cmd,roster,old.file,next.file,
      "--from-sha256",old.pin,"--sha256",pin,"--observe",mode==="crash"?"2":"0"],
      {cwd:script,encoding:"utf8",timeout:180000});
    assert.ifError(result.error);
    assert.deepEqual(identities(),prior);
    assert.equal(result.status,expect,result.stderr+result.stdout);
    if (expect===1) return result.stderr;
    const out = JSON.parse(result.stdout);
    assert.equal(out.mainnetReady,false);
    assert.equal(out.chain,p.CHAIN);
    assert.equal(out.nodes,3);
    assert.equal(out.height,2);
    assert.equal(out.transactions,1);
    assert.equal(out.pending,1);
    assert.ok(out.probes>=2);
    return out;
  };
  await Promise.all(peers.map(i=>start(i)));
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const sender = p.addr(p.pubkey(key)), dest = "c".repeat(64);
  await mine(1,sender);
  await matched(peers,1);
  const pay = i => p.payment(key,dest,100+i,i);
  await rpc(2,"submit",{tx:pay(0)});
  await mine(2,dest);
  await matched(peers,2);
  const pending = pay(1);
  await rpc(2,"submit",{tx:pending});
  await lib.until(async()=> (await Promise.all(peers.map(n=>rpc(n,"pool")))).every(x=>x[0]===p.txid(pending)), "pending transaction");
  const before = await rpc(1,"audit");
  assert.match(run("",1),/cleanly|stopped|local state/);
  await Promise.all(peers.map(i=>stop(i)));
  assert.match(run("",1,"0".repeat(64)),/ZIP digest/);
  const failed = run("startup",2);
  assert.equal(failed.status,"rolled-back");
  assert.deepEqual(failed.updated,["node1"]);
  assert.deepEqual(failed.reverted,["node2","node1"]);
  assert.deepEqual(valid(),peers.map(()=>old.pin));
  const changed = run("crash");
  assert.equal(changed.status,"updated");
  assert.deepEqual(changed.updated,names);
  assert.deepEqual(changed.recovered,["node3"]);
  assert.deepEqual(valid(),peers.map(()=>next.pin));
  const repeat = run();
  assert.equal(repeat.status,"unchanged");
  assert.deepEqual(repeat.updated,[]);
  assert.equal(repeat.hash,before.head.id);
  assert.equal(repeat.queueSha256,hash(JSON.stringify([p.txid(pending)])));
  const {Peer} = await import(pathToFileURL(join(dir(1),".qbx-update/current/kit/peer.mjs")).href);
  const live = [];
  try {
    for (const i of peers) {
      const node = new Peer(dir(i));
      live.push(node);
      await node.start();
      assert.deepEqual(await rpc(i,"audit"),before);
      assert.deepEqual(await rpc(i,"pool"),[p.txid(pending)]);
    }
    await mine(1,dest);
    await matched(peers,3);
    for(const n of peers) {
      const a = await rpc(n,"audit");
      assert.deepEqual([a.transactions,a.pending],[2,0]);
      assert.equal((await rpc(n,"balance",{address:dest})).balance,100*p.UNIT+201 + (v===7?pay(0).fee+pending.fee:0));
    }
  } finally {for(const node of live)node.stop()}
  console.log(JSON.stringify({chain:p.CHAIN,packaged,oldZip:old.pin,newZip:next.pin,liveRefused:true,badPinRefused:true,
    nodes:3,rolledBack:failed.reverted,updated:changed.updated,restartedAfterCrash:changed.recovered,
    unchanged:true,identitiesPreserved:true,pendingBefore:1,pendingAfter:0,transactions:2}));
} finally {
  try { await cluster?.close(); } finally { rmSync(tmp,{recursive:true,force:true}); }
}
