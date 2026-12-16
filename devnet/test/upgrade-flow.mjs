/** Test the offline selector on temporary loopback nodes. Run from a checkout
 * with the previous private revision. Pass --contracts for the Core 0.7 trial.
 * --package uses the extracted updater and the new ZIP. The default compares
 * the two previous releases with the source updater. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const v = process.argv.includes("--contracts") ? 7 : 6;
const packaged = process.argv.includes("--package");
const v38 = "74467fcf158cabb10d3b70fb85f38023e3c5cdd7";
const v39 = "6d7e8eb6186657c4fdb85e9e2ca02d2e76ad0b9a";
const root = join(import.meta.dirname, "..");
const tmp = mkdtempSync(join(tmpdir(), "qbx-activation-"));
const hash = data => createHash("sha256").update(data).digest("hex");
const digest = path => hash(readFileSync(path));
setEnvironmentData("qbx-devnet", v);
process.env.QBX_TRANSPORT = "hybrid";
process.env.QBX_PROFILE = v === 6 ? "standard" : packaged ? "velocity" : "rapid";
const load = (kit, module) => import(pathToFileURL(join(kit, module)).href);
const wrong = "0".repeat(64);

function release(label, revision, version = v) {
  const name = "QBX-Core-0." + version + ".0";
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

let network, upgraded;
try {
  const previous = release("previous", packaged ? v39 : v38);
  const target = release("target", packaged ? null : v39);
  assert.notEqual(previous.pin, target.pin);
  const other = release("other", v39, v === 7 ? 6 : 7);
  const updater = join(packaged ? target.kit : join(root,"lab"),"upgrade.py");
  const {cluster,until} = await load(previous.kit,"test/cluster.mjs");
  const p = await load(previous.kit,"protocol.mjs");
  network = await cluster(3, "line");
  const {dir,rpc,start,stop,matched,mine} = network;
  const n = dir(2), ledger = join(n,"ledger.sqlite");
  const active = join(n,".qbx-update","current");
  const keys = () => ["config.json","transport.pem","ca.pem","transport.key"].map(f=>digest(join(n,f)));
  const identity = keys();
  // Inject a failed durable directory sync after the link switch, without
  // requiring any test-only branch in the distributed updater.
  const failSync = `
import runpy, os, sys
real, moved = os.fsync, False
def replace(a,b,orig=os.replace):
    global moved
    orig(a,b)
    if os.path.basename(a) == 'next':
        moved = True
def sync(fd):
    global moved
    if moved:
        moved = False
        raise OSError("test interrupted sync")
    real(fd)
os.replace, os.fsync = replace, sync
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
`;
  function run(kit, extra=[], fail, fault=false) {
    const action = extra.includes("--backup-sha256") ? "recover" : "apply";
    const argv = ["-B", ...(fault ? ["-c",failSync] : []),updater,action,n,kit.file,"--sha256",kit.pin,...extra];
    const out = spawnSync("python3",argv,{encoding:"utf8",timeout:60000});
    assert.ifError(out.error);
    assert.deepEqual(keys(),identity);
    if (fail) {
      assert.equal(out.status,1,out.stdout+out.stderr);
      assert.match(out.stderr,fail);
      return;
    }
    assert.equal(out.status,0,out.stderr);
    const report = JSON.parse(out.stdout);
    assert.equal(report.chain,p.CHAIN);
    assert.equal(report.zipSha256,kit.pin);
    assert.equal(report.mainnetReady,false);
    return report;
  }
  const peers = [1,2,3], recipient = "b".repeat(64);
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  await Promise.all(peers.map(i=>start(i)));
  run(previous,[],/cleanly|locks/);
  const owner = p.addr(p.pubkey(key));
  await mine(1,owner);
  await matched(peers,1);
  const tx = v===7 ? p.actionTx(key,["token","Origin","ORG",2,1234],0) : p.payment(key,recipient,543,0);
  await rpc(2,"submit",{tx});
  await mine(2,recipient);
  await matched(peers,2);
  const next = v===7 ? p.actionTx(key,["transfer",p.txid(tx),recipient,123],1) : p.payment(key,recipient,67,1);
  await rpc(2,"submit",{tx:next});
  const audit = await rpc(2,"audit");
  assert.deepEqual([audit.pending,audit.transactions],[1,1]);
  await stop(2);
  const original = digest(ledger);
  run({...previous,pin:wrong},[],/ZIP digest/);
  run(other,[],/Core version/);
  assert.ok(!existsSync(active));
  const first = run(previous);
  assert.equal(first.status,"activated");
  assert.equal(first.sourceSha256,original);
  assert.equal(first.hash,audit.head.id);
  const old = readlinkSync(active);
  const from = ["--from-sha256",previous.pin];
  run(target,[],/previous ZIP/);
  run(target,from,/locks/,true);
  assert.equal(readlinkSync(active),old);
  assert.equal(digest(ledger),original);
  const upgradedReport = run(target,from);
  assert.equal(upgradedReport.status,"activated");
  assert.equal(upgradedReport.hash,audit.head.id);
  assert.equal(upgradedReport.pending,1);
  assert.equal(upgradedReport.queueSha256,first.queueSha256);
  const selected = readlinkSync(active);
  assert.notEqual(selected,old);
  assert.equal(run(target,from).status,"unchanged");
  assert.equal(readlinkSync(active),selected);
  assert.equal(digest(ledger),original);
  const recover = ["--backup-sha256",upgradedReport.backupSha256];
  run(target,recover,/empty ledger/);
  renameSync(ledger,join(n,"saved-original.sqlite"));
  run(target,["--backup-sha256",wrong],/both recovery/);
  const snapshot = join(active,"backup.sqlite");
  const valid = readFileSync(snapshot);
  writeFileSync(snapshot,Buffer.from("interrupted test backup"));
  run(target,recover,/Backup changed/);
  writeFileSync(snapshot,valid);
  assert.equal(existsSync(ledger),false);
  assert.equal(run(target,recover).status,"recovered");
  assert.equal(digest(ledger),upgradedReport.backupSha256);
  const {Peer} = await load(join(active,"kit"),"peer.mjs");
  upgraded = new Peer(n);
  await upgraded.start();
  assert.deepEqual(await rpc(2,"audit"),audit);
  assert.deepEqual(await rpc(2,"pool"),[p.txid(next)]);
  await until(async()=> (await network.status(2)).peers.length===2, "upgraded peer reconnect");
  await mine(2,recipient);
  await matched(peers,3);
  const after = await rpc(2,"audit");
  assert.deepEqual([after.pending,after.transactions],[0,2]);
  for (const i of peers) assert.deepEqual(await rpc(i,"audit"),after);
  upgraded.stop();
  upgraded = undefined;
  assert.equal(run(target,from).status,"refreshed");
  assert.deepEqual(keys(),identity);
  console.log(JSON.stringify({chain:p.CHAIN,packaged,oldZip:previous.pin,newZip:target.pin,
    peers:3,rollback:true,unchanged:true,recovered:true,pendingBefore:audit.pending,
    pendingAfter:after.pending,transactions:after.transactions,identitiesPreserved:true,refreshed:true}));
} finally {
  upgraded?.stop();
  try { await network?.close(); } finally { rmSync(tmp,{recursive:true,force:true}); }
}
