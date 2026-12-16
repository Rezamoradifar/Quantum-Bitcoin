/** Five loopback peers. Run with node test/observer-network.mjs [--contracts] [--package]. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const packaged = process.argv.includes("--package");
const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
const root = join(import.meta.dirname, "..");
const workspace = mkdtempSync(join(tmpdir(), "qbx-observer-test-"));
const all = [1, 2, 3, 4, 5], endpoints = [];
let net;
try {
  let directory = join(root, "lab");
  if (packaged) {
    const stem = `QBX-Core-0.${version}.0`;
    const base = join(root, "public", stem);
    const archive = base + ".zip";
    assert.equal(
      createHash("sha256").update(readFileSync(archive)).digest("hex"),
      readFileSync(base + ".sha256", "utf8").split(/\s/)[0],
      "archive checksum",
    );
    execFileSync("python3", ["-m", "zipfile", "-e", archive, workspace], {
      timeout: 15000,
    });
    directory = join(workspace, stem);
  }
  const moduleAt = name => import(pathToFileURL(join(directory, name)).href);
  const { cluster, until } = await moduleAt("test/cluster.mjs");
  const { startApi } = await moduleAt("api.mjs");
  const { createObserver } = await moduleAt("qbx-observer.mjs");
  const { CHAIN, addr, pubkey, payment, txid } = await moduleAt("protocol.mjs");
  const members = [], requests = [];
  net = await cluster(all.length, "line");
  for (const i of all) {
    await net.start(i);
    const api = await startApi(net.dir(i));
    endpoints.push(api);
    members.push({ node: "node" + i, port: Number(new URL(api.origin).port) });
    const log = [];
    requests.push(log);
    api.server.on("request", req => log.push(req.url));
  }
  const requireHybrid = process.env.QBX_TRANSPORT === "hybrid";
  const observer = { network: CHAIN, members, requireHybrid };
  const observe = createObserver(observer);
  const explorer = await startApi(net.dir(1), { observer });
  endpoints.push(explorer);
  async function receipt(id) {
    const reply = await fetch(explorer.origin + "/v1/receipts/" + id, {
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    assert.equal(reply.status, 200);
    return reply.json();
  }
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const miner = addr(pubkey(key));
  const recipients = ["a".repeat(64), "b".repeat(64)];
  const payments = recipients.map((to, i) => payment(key, to, 100 * (i + 1), 0));
  const ids = payments.map(tx => txid(tx));
  const observations = report => report.transactions.map(tx => tx.observation);
  await net.mine(1, miner);
  await net.matched(all, 1);

  // The left branch has a majority of the original roster. Node 5 is isolated.
  await net.stop(4);
  await until(async () => (await net.status(5)).peers.length === 0, "isolation");
  await net.rpc(1, "submit", { tx: payments[0] });
  await net.mine(1, miner);
  const [left] = await net.matched([1, 2, 3], 2);
  const initial = await observe(2, ids);
  assert.equal(initial.state, "majority");
  assert.equal(initial.matching, 3);
  assert.equal(initial.block, left.head.id);
  assert.equal((await receipt(ids[0])).agreement.state, "majority");
  assert.equal(initial.nodes.find(n => n.node === "node5").state, "behind");
  assert.deepEqual(observations(initial), ["in-block", "absent-at-height"]);

  // A different payment with the same nonce wins on the isolated branch.
  await net.rpc(5, "submit", { tx: payments[1] });
  await net.mine(5, miner);
  const [right] = await net.matched([5], 2);
  assert.notEqual(left.head.id, right.head.id);
  const split = await observe(2, ids);
  assert.equal(split.state, "conflict");
  assert.equal(split.observed, 4);
  assert.equal(split.matching, 0);
  assert.equal(split.tip, null);
  assert.equal(split.block, null);
  assert.equal(split.depth, null);
  const contested = await receipt(ids[0]);
  assert.equal(contested.state, "confirmed");
  assert.equal(contested.agreement.state, "conflict");
  assert.equal(contested.agreement.depth, null);
  assert.deepEqual(observations(split), ["unknown", "unknown"]);

  await net.mine(5, miner);
  const winner = (await net.status(5)).head;
  assert.equal(winner.height, 3);
  assert.equal((await observe(2, ids)).state, "conflict", "different tip heights");
  await net.start(4);
  const [settled] = await net.matched(all, 3, 30000);
  assert.equal(settled.head.id, winner.id);

  // Concurrent requests for different transactions should share one fresh read per peer.
  for (const log of requests) log.length = 0;
  const fresh = await Promise.all(ids.map(id => observe(2, [id])));
  const coalescedReads = requests.flat().length;
  for (const log of requests)
    assert.deepEqual(log, ["/v1/status", "/v1/blocks/2", "/v1/status"]);
  for (const [i, report] of fresh.entries()) {
    assert.equal(report.state, "unanimous");
    assert.equal(report.matching, 5);
    assert.equal(report.tip.id, winner.id);
    assert.equal(report.block, right.head.id);
    assert.equal(report.depth, 2);
    assert.deepEqual(report.transactions, [
      { id: ids[i], observation: i ? "in-block" : "absent-at-height" },
    ]);
  }
  const orphan = await receipt(ids[0]);
  assert.equal(orphan.state, "unknown");
  assert.equal(orphan.agreement, undefined);
  const canonical = await receipt(ids[1]);
  assert.equal(canonical.block, right.head.id);
  assert.equal(canonical.agreement.state, "unanimous");
  assert.equal(canonical.agreement.depth, 2);
  for (const i of all) {
    const balances = await Promise.all(recipients.map(address =>
      net.rpc(i, "balance", { address })));
    assert.deepEqual(balances.map(b => b.balance), [0, 200]);
  }

  await net.stop(5);
  const offline = await observe(2, ids);
  assert.equal(offline.state, "majority");
  assert.equal(offline.matching, 4);
  assert.equal((await receipt(ids[1])).agreement.matching, 4);
  assert.equal(offline.threshold, 3);
  assert.equal(offline.configured, 5);
  assert.equal(offline.nodes.find(n => n.node === "node5").state, "unavailable");
  assert.equal(offline.block, right.head.id);
  assert.deepEqual(observations(offline), ["absent-at-height", "in-block"]);
  console.log(JSON.stringify({
    network: CHAIN, packaged, requireHybrid, peers: all.length,
    states: [initial, split, fresh[0], offline].map(r => r.state),
    coalescedReads, depth: offline.depth,
  }));
} finally {
  try {
    await Promise.allSettled(endpoints.map(api => api.close()));
    await net?.close();
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}
