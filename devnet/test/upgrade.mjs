/** Run from the private source checkout with its Git history. All identities and files are temporary. */
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

// Optionally pass the full commit hash of a known private Core release.
const baseline = process.argv[2] ?? "1460e1bc1d7254f2af452ae080cbfee30add9d56";
assert.match(baseline, /^[a-f0-9]{40}$/);
console.log("Testing prior package", baseline.slice(0, 7));
const root = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "qbx-rolling-"));
const stem = "QBX-Core-0.6.0";
const digest = (b) => createHash("sha256").update(b).digest("hex");
function extract(folder, read) {
  const bytes = read(".zip");
  assert.equal(digest(bytes), read(".sha256").toString().split(" ")[0]);
  const file = join(temp, folder + ".zip");
  writeFileSync(file, bytes, { flag: "wx" });
  execFileSync("python3", ["-m", "zipfile", "-e", file, join(temp, folder)], {
    timeout: 15000,
  });
  return (name) => import(pathToFileURL(join(temp, folder, stem, name)).href);
}
try {
  const old = extract("prior", (ext) =>
    execFileSync("git", ["show", baseline + ":public/" + stem + ext], {
      cwd: root,
    }),
  );
  const current = extract("new", (ext) =>
    readFileSync(join(root, "public", stem + ext)),
  );
  const { cluster, until } = await current("test/cluster.mjs");
  const { Peer } = await old("peer.mjs");
  const { addr, pubkey, payment, UNIT, build } = await current("protocol.mjs");
  const { Ledger: Previous } = await old("ledger.mjs");
  const { Ledger } = await current("ledger.mjs");
  const backup = join(temp, "previous.sqlite");
  const previous = new Previous(join(temp, "fixture.sqlite"));
  let initial;
  try {
    const k = generateKeyPairSync("ml-dsa-87").privateKey;
    const a = addr(pubkey(k)),
      b = "b".repeat(64);
    previous.accept(build(previous.head, a));
    previous.accept(build(previous.head, a, [payment(k, b, 654321, 0)]));
    previous.submit(payment(k, b, 12345, 1));
    previous.backup(backup);
    initial = previous.audit();
  } finally {
    previous.close();
  }
  const sha = digest(readFileSync(backup));
  const cli = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, ["qbx6.mjs", ...args], {
        cwd: join(temp, "new", stem),
        timeout: 30000,
        encoding: "utf8",
      }),
    );
  assert.deepEqual(cli("check-backup", backup), initial);
  const hosts = ["10.40.0.11", "10.40.0.12", "10.40.0.13"];
  const plan = join(temp, "hosts.json"),
    roster = join(temp, "offline");
  writeFileSync(plan, JSON.stringify(hosts));
  cli("init", roster, "3", "46100", "discovery", plan);
  const configs = hosts.map((_, i) =>
    JSON.parse(
      readFileSync(join(roster, "node" + (i + 1), "config.json"), "utf8"),
    ),
  );
  const peers = configs[0].peers;
  assert.equal(new Set(Object.values(peers).map((p) => p.pin)).size, 3);
  for (const [i, c] of configs.entries()) {
    assert.equal(c.id, "node" + (i + 1));
    assert.equal(c.genesis, configs[0].genesis);
    assert.deepEqual(c.peers, peers);
    assert.equal(peers[c.id].host, hosts[i]);
    assert.equal(peers[c.id].port, 46100 + i);
  }
  const restored = join(roster, "node2");
  assert.deepEqual(cli("restore", restored, backup), initial);
  const db = new Ledger(join(restored, "ledger.sqlite"));
  try {
    assert.deepEqual(db.audit(), initial);
    assert.equal(db.branchHint("node1"), undefined);
    const { parent, txs } = db.template();
    db.accept(build(parent, "c".repeat(64), txs));
    assert.equal(db.balance("b".repeat(64)).balance, 666666);
    assert.equal(db.audit().transactions, 2);
    assert.equal(db.audit().pending, 0);
    const verified = join(temp, "verified.sqlite");
    db.backup(verified);
    assert.deepEqual(cli("check-backup", verified), db.audit());
  } finally {
    db.close();
  }
  assert.equal(digest(readFileSync(backup)), sha);
  console.log(
    "PASS offline roster and prior Core backup with a confirmed and a pending transfer",
  );
  // The offline plan above never starts. The mixed cluster uses loopback only.
  const net = await cluster(3, "line");
  const center = new Peer(net.dir(2));
  const edges = [1, 3],
    ids = [1, 2, 3],
    recipient = "f".repeat(64);
  const signers = edges.map(() => generateKeyPairSync("ml-dsa-87").privateKey);
  async function submit(begin, end) {
    for (let nonce = begin; nonce < end; nonce++) {
      const replies = await Promise.all(
        edges.map((n, i) =>
          net.rpc(n, "submit", {
            tx: payment(signers[i], recipient, 10 + i, nonce),
          }),
        ),
      );
      assert.ok(replies.every((x) => x.added));
    }
  }
  async function match(expected) {
    await until(
      async () =>
        (await Promise.all(ids.map(net.status))).every(
          (x) => x.pending === expected,
        ),
      "pool converges",
      30000,
    );
    const pools = await Promise.all(ids.map((n) => net.rpc(n, "pool")));
    for (const p of pools) assert.deepEqual(p.sort(), pools[0].sort());
  }
  try {
    await center.start();
    for (const n of edges) await net.start(n);
    for (const k of signers) await net.mine(2, addr(pubkey(k)));
    await net.matched(ids, 2);
    await submit(0, 8);
    await match(16);
    assert.equal(center.stats.errors, 0);
    center.stop();
    await until(
      async () =>
        (await Promise.all(edges.map(net.status))).every(
          (x) => !x.peers.length,
        ),
      "relay down",
    );
    await submit(8, 24);
    await net.start(2, { smallHeap: true });
    await match(48);
    await net.mine(1, recipient);
    await net.matched(ids, 3);
    await net.mine(3, recipient);
    await net.matched(ids, 4);
    const audit = await net.rpc(2, "audit");
    assert.equal(audit.transactions, 48);
    assert.equal(audit.pending, 0);
    for (const n of ids) {
      assert.deepEqual(await net.rpc(n, "audit"), audit);
      assert.equal(
        (await net.rpc(n, "balance", { address: recipient })).balance,
        100 * UNIT + 504,
      );
      assert.equal((await net.status(n)).stats.errors, 0);
    }
    console.log(
      "PASS mixed Core releases, old relay with 16 pending, upgraded after partition, 48 confirmed, 3 matching audits, zero recorded errors",
    );
  } finally {
    center.stop();
    await net.close();
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
