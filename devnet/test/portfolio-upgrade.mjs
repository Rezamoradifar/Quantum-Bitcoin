/** Run node test/portfolio-upgrade.mjs [--package] from the private checkout.
 * Start actual v38 peers on loopback. Keep their temporary directories for the
 * upgrade. No live node, existing wallet or persistent test directory is used. */
import assert from "node:assert/strict";
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

setEnvironmentData("qbx-devnet", 7);
process.env.QBX_PROFILE = "standard";
process.env.QBX_TRANSPORT = "hybrid";
const prior = "74467fcf158cabb10d3b70fb85f38023e3c5cdd7";
const packaged = process.argv.includes("--package");
const root = join(import.meta.dirname, "..");
const tmp = mkdtempSync(join(tmpdir(), "qbx-portfolio-upgrade-"));
const stem = "QBX-Core-0.7.0";
const load = (kit, module) => import(pathToFileURL(join(kit, module)).href);
const hash = data => createHash("sha256").update(data).digest("hex");
function extract(folder, read) {
  const zip = join(tmp, folder + ".zip"), dest = join(tmp, folder);
  const bytes = read(".zip"), sha256 = hash(bytes);
  assert.equal(read(".sha256").toString().trim(), sha256 + "  " + stem + ".zip");
  writeFileSync(zip, bytes, {flag:"wx"});
  execFileSync("python3", ["-m", "zipfile", "-e", zip, dest], {timeout:15000});
  const kit = join(dest, stem);
  execFileSync("sha256sum", ["--quiet", "-c", "SHA256SUMS"], {cwd:kit, timeout:15000});
  return {kit, sha256};
}
function inspect(dir, indexed, writer) {
  // The running peer already holds the exclusive SQLite connection.
  const db = writer ?? new DatabaseSync(join(dir, "ledger.sqlite"), {readOnly:true});
  try {
    assert.equal(db.prepare(
      "SELECT count(*) AS n FROM sqlite_schema WHERE type='index' AND name='holdings_by_owner' AND tbl_name='contract_state'"
    ).get().n, Number(indexed));
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    // Match persisted chain, balances, contract state and pending FIFO byte for byte.
    const rows = ["live", "blocks", "transfers", "accounts", "contract_state", "pool"]
      .map(table => db.prepare("SELECT * FROM " + table + " ORDER BY 1").all());
    return hash(JSON.stringify(rows));
  } finally { if (!writer) db.close(); }
}

let network;
const upgraded = new Map();
try {
  const old = extract("v38", ext => execFileSync("git", ["show", prior + ":public/" + stem + ext],
    {cwd:root, timeout:15000, maxBuffer:8 * 1024 * 1024}));
  const current = packaged ? extract("candidate", ext => readFileSync(join(root, "public", stem + ext)))
    : {kit:join(root, "lab")};
  const {cluster} = await load(old.kit, "test/cluster.mjs");
  const previous = await load(old.kit, "protocol.mjs");
  const p = await load(current.kit, "protocol.mjs");
  const {Peer} = await load(current.kit, "peer.mjs");
  assert.equal(previous.CHAIN, "QBX-devnet-v7");
  assert.deepEqual(p.GENESIS, previous.GENESIS);
  network = await cluster(3, "line");
  const {dir, rpc, start, stop, matched, mine} = network;
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const owner = previous.addr(previous.pubkey(key));
  const recipient = "b".repeat(64), miner = "c".repeat(64), digest = "d".repeat(64);
  const all = [1,2,3];
  let nonce = 0, expectedBalance = 50 * previous.UNIT;
  async function submit(protocol, action) {
    const tx = protocol.actionTx(key, action, nonce++);
    const result = await rpc(1, "submit", {tx});
    assert.ok(result.added);
    assert.equal(result.id, protocol.txid(tx));
    expectedBalance -= protocol.cost(tx);
    return result.id;
  }
  await Promise.all(all.map(i => start(i)));
  await mine(1, owner);
  await matched(all, 1);
  const token = await submit(previous, ["token","Origin","ORG",2,12345]);
  const art = await submit(previous, ["collection","Orbit","ORB",10]);
  const program = await submit(previous, ["deploy","Total",["GET0","A","ADD","SET0"]]);
  await submit(previous, ["mint",art,7,owner,digest]);
  await submit(previous, ["fund",program,300]);
  await submit(previous, ["call",program,11,0]);
  const offer = await submit(previous, ["sell",token,45,800]);
  await mine(1, miner);
  await matched(all, 2);
  const confirmedBalance = expectedBalance;
  const pending = await submit(previous, ["transfer",token,recipient,2000]);
  const audit = await rpc(1, "audit");
  assert.deepEqual([audit.transactions,audit.pending], [7,1]);
  const state = await rpc(1, "state");
  const balance = await rpc(1, "balance", {address:owner});
  assert.equal(balance.balance, confirmedBalance);
  assert.equal(balance.spendable, expectedBalance);
  await Promise.all(all.map(i => stop(i)));
  const before = all.map(i => inspect(dir(i), false));
  const upgrade = async i => {
    const peer = new Peer(dir(i));
    upgraded.set(i, peer);
    await peer.start();
  };
  await upgrade(1);
  assert.equal(inspect(dir(1), true, upgraded.get(1).db.db), before[0]);
  assert.deepEqual(await rpc(1, "audit"), audit);
  assert.deepEqual(await rpc(1, "state"), state);
  assert.deepEqual(await rpc(1, "balance", {address:owner}), balance);
  assert.deepEqual(await rpc(1, "pool"), [pending]);
  const portfolio = (i,address) => rpc(i, "portfolio", {address});
  const initial = await portfolio(1, owner);
  const cli = async () => JSON.parse((await promisify(execFile)(process.execPath, ["portfolio.mjs",dir(1),p.checkedAddress(owner)],
    {cwd:current.kit, encoding:"utf8", timeout:15000})).stdout);
  assert.deepEqual(await cli(), initial);
  assert.equal(initial.hash, audit.head.id);
  assert.equal(initial.balance, confirmedBalance);
  assert.equal(initial.nonce, 7);
  assert.deepEqual((await portfolio(1,recipient)).entries, []);
  assert.equal(initial.entries.length, 4);
  const entry = (page,kind) => page.entries.find(e => e.kind === kind);
  assert.deepEqual(entry(initial,"QBX-20"),
    {kind:"QBX-20",id:token,name:"Origin",symbol:"ORG",decimals:2,units:12300});
  assert.equal(entry(initial,"QBX-20-offer").listing, offer);
  assert.equal(entry(initial,"QBX-20-offer").units, 45);
  assert.deepEqual(entry(initial,"QBX-721"),
    {kind:"QBX-721",id:art,name:"Orbit",symbol:"ORB",serial:7,digest,listing:null,delegate:null});
  assert.deepEqual(entry(initial,"QBX-VM1"),
    {kind:"QBX-VM1",id:program,name:"Total",funds:300,calls:1,slots:[11,0,0,0,0,0,0,0]});

  // Keep the remaining two old databases offline until the new block is durable.
  await submit(p, ["cancel",offer]);
  await submit(p, ["move",art,7,recipient]);
  const call = await submit(p, ["call",program,9,0]);
  assert.deepEqual(await portfolio(1,owner), initial);
  const {parent,txs} = await rpc(1,"template");
  assert.equal(txs.length,4);
  await rpc(1,"publish",{block:p.build(parent,miner,txs)});
  assert.equal((await rpc(1,"checkpoint",{height:2})).hash, audit.head.id);
  const final = await rpc(1,"audit");
  assert.deepEqual([final.head.height,final.transactions,final.pending], [3,11,0]);
  const sender = await cli(), receiver = await portfolio(1,recipient);
  assert.equal(sender.entries.length, 2);
  assert.equal(sender.nonce, nonce);
  assert.equal(sender.balance, expectedBalance);
  assert.equal(entry(sender,"QBX-20").units, 10345);
  assert.deepEqual(entry(sender,"QBX-VM1"),
    {...entry(initial,"QBX-VM1"), calls:2, slots:[20,0,0,0,0,0,0,0]});
  assert.equal(receiver.entries.length, 2);
  assert.equal(entry(receiver,"QBX-20").units, 2000);
  assert.deepEqual(entry(receiver,"QBX-721"), entry(initial,"QBX-721"));
  upgraded.get(1).stop();
  upgraded.delete(1);
  assert.equal(inspect(dir(2),false),before[1]);
  assert.equal(inspect(dir(3),false),before[2]);
  await Promise.all(all.map(upgrade));
  await matched(all,3);
  for (const i of all) {
    inspect(dir(i),true,upgraded.get(i).db.db);
    assert.deepEqual(await rpc(i,"audit"),final);
    assert.deepEqual(await portfolio(i,owner),sender);
    assert.deepEqual(await portfolio(i,recipient),receiver);
    for (const id of [pending,call]) {
      const receipt = await rpc(i,"receipt",{id});
      assert.equal(receipt.state, "confirmed");
      assert.equal(receipt.block, final.head.id);
    }
  }
  console.log(JSON.stringify({packaged,prior,priorSha256:old.sha256,sha256:current.sha256,
    network:p.CHAIN, hybridPeers:3, preservedHeight:2, priorTransactions:7, priorPending:1,
    newHeight:3, transactions:final.transactions, pending:final.pending, auditedPeers:3,
    migratedIndexes:3, recipientUnits:2000, recipientNFT:7, counter:20}));
} finally {
  for (const peer of upgraded.values()) peer.stop();
  try { await network?.close(); } finally { rmSync(tmp,{recursive:true,force:true}); }
}
