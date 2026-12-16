/** Finite test fixture only. Two local processes, real block pages, no live wallets. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { statSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Ledger } from "./ledger.mjs";
import {
  addr,
  pubkey,
  payment,
  sha,
  build,
  clock,
  MAX_TX,
  UNIT,
} from "./protocol.mjs";
import { cluster, run } from "./test/cluster.mjs";

const net = await cluster(2);
const metrics = { fixture: "QBX-devnet-v6", peers: 2 };
const now = () => Math.round(performance.now());
try {
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const miner = addr(pubkey(key));
  const recipients = Array.from({ length: 64 }, (_, i) =>
    sha("QBX recipient " + i),
  );
  const db = new Ledger(join(net.dir(1), "ledger.sqlite"));
  const t0 = clock() - 3600;
  let started = now();
  try {
    db.accept(build(db.head, miner, [], t0));
    for (let i = 0; i < 64; i++) {
      const txs = Array.from({ length: MAX_TX }, (_, j) => {
        const nonce = i * MAX_TX + j;
        return payment(key, recipients[nonce % recipients.length], 100, nonce);
      });
      db.accept(build(db.head, miner, txs, t0 + i + 1));
    }
    metrics.fixtureMs = now() - started;
    const state = db.audit();
    assert.equal(state.transactions, 2048);
    assert.equal(state.head.height, 65);
    assert.equal(state.head.next, 16);
    metrics.blocks = state.head.height;
    metrics.transfers = state.transactions;
    metrics.accounts = state.accounts;
    metrics.work = state.head.work;
  } finally {
    db.close();
  }
  await net.start(1);
  started = now();
  await net.start(2);
  const states = await net.matched([1, 2], 65, 120000);
  metrics.followMs = now() - started;
  const stats = states[1].stats;
  assert.equal(stats.received, 65);
  assert.equal(stats.pages, 33);
  assert.equal(stats.errors, 0);
  assert.equal(stats.reconnects, 0);
  metrics.pages = stats.pages;
  metrics.resources = states.map((s) => ({ node: s.node, ...s.resources }));
  assert.ok(
    metrics.resources.every(
      (r) => r.peakKiB > 0 && r.rss > 0 && r.ledgerBytes > 0,
    ),
  );
  metrics.followerErrors = stats.errors;
  const a = await net.rpc(1, "audit"),
    b = await net.rpc(2, "audit");
  assert.deepEqual(a, b);
  assert.equal(a.pending, 0);
  const file = join(net.tmp, "bench.jsonl");
  const exp = run("export", net.dir(2), file);
  metrics.exportBytes = statSync(file).size;
  assert.ok(metrics.exportBytes > 16 * 1024 * 1024);
  assert.equal(exp.hash, b.head.id);
  started = now();
  const proof = JSON.parse(
    execFileSync("python3", [join(import.meta.dirname, "verify.py"), file], {
      encoding: "utf8",
      timeout: 180000,
    }),
  );
  metrics.pythonMs = now() - started;
  assert.equal(proof.hash, exp.hash);
  assert.equal(proof.work, a.head.work);
  assert.equal(proof.transactions, 2048);
  assert.equal(proof.supply, 65 * 50 * UNIT);
  assert.equal(proof.accounts[miner].balance, proof.supply - 204800);
  assert.equal(proof.accounts[miner].nonce, 2048);
  for (const r of recipients) assert.equal(proof.accounts[r].balance, 3200);
  metrics.independentReplay = true;
  await net.stop(2, "SIGKILL");
  started = now();
  await net.start(2);
  metrics.reopenMs = now() - started;
  assert.deepEqual(await net.rpc(2, "audit"), a);
  metrics.recovered = true;
  metrics.tip = exp.hash;
  console.log(JSON.stringify(metrics, null, 2));
} finally {
  await net.close();
}
