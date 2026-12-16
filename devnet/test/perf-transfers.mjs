/** Private checkout only. Compare the same signed test payments and blocks
 * with the previous release, using a fresh process for every measurement. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const root = join(import.meta.dirname, "..");
const prior = "6d7e8eb6186657c4fdb85e9e2ca02d2e76ad0b9a";
const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
process.env.QBX_PROFILE = "standard";

if (process.argv[2] === "--sample") {
  const { Ledger } = await import(pathToFileURL(join(process.argv[3], "ledger.mjs")));
  const { payer, receiver, funding, blocks } = JSON.parse(readFileSync(0, "utf8"));
  const db = new Ledger(":memory:");
  try {
    db.accept(funding);
    const txs = blocks.flatMap(block => block.txs);
    const states = [];
    const start = performance.now();
    for (const tx of txs) {
      assert.equal(db.submit(tx).added, true);
      states.push(db.account(payer));
    }
    const admissionMs = Math.round(performance.now() - start);
    const admissionPeakKiB = process.resourceUsage().maxRSS;
    const inventories = [db.inventory()];
    const commit = performance.now();
    for (const block of blocks) {
      assert.equal(db.accept(block).adopted, true);
      inventories.push(db.inventory());
    }
    const adoptionMs = Math.round(performance.now() - commit);
    const audit = db.audit();
    assert.equal(audit.pending, 0);
    assert.equal(audit.transactions, txs.length);
    assert.equal(db.balance(payer).nonce, txs.length);
    assert.equal(db.balance(receiver).balance, txs.length);
    const outcome = createHash("sha256").update(JSON.stringify([
      states, inventories, audit, db.account(payer), db.account(receiver), db.account(blocks[0].miner),
    ])).digest("hex");
    console.log(JSON.stringify({ admissionMs, admissionPeakKiB, adoptionMs, outcome }));
  } finally {
    db.close();
  }
} else {
  const { addr, pubkey, payment, build, header, GENESIS, clock, MAX_POOL, MAX_TX, CHAIN } =
    await import("../lab/protocol.mjs");
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const payer = addr(pubkey(key)), receiver = "b".repeat(64), miner = "c".repeat(64);
  const when = clock() - 300;
  const funding = build(GENESIS, payer, [], when);
  let head = header(funding, GENESIS);
  const blocks = [];
  for (let n = 0; n < MAX_POOL; n += MAX_TX) {
    const txs = Array.from({ length: MAX_TX }, (_, i) => payment(key, receiver, 1, n + i));
    const block = build(head, miner, txs, when);
    head = header(block, head);
    blocks.push(block);
  }
  const input = JSON.stringify({ payer, receiver, funding, blocks });
  const baseline = mkdtempSync(join(tmpdir(), "qbx-compare-"));
  try {
    for (const name of ["ledger.mjs", "protocol.mjs", "vm.mjs"]) {
      const source = execFileSync("git", ["show", prior + ":lab/" + name], { cwd: root });
      writeFileSync(join(baseline, name), source, { flag: "wx" });
    }
    const samples = { prior: [], current: [] };
    const folders = { prior: baseline, current: join(root, "lab") };
    let reference;
    for (let i = 0; i < 3; i++) {
      for (const label of i % 2 ? ["current", "prior"] : ["prior", "current"]) {
        const args = [import.meta.filename, "--sample", folders[label]];
        if (version === 7) args.push("--contracts");
        const { outcome, ...timings } = JSON.parse(execFileSync(process.execPath, args, {
          encoding: "utf8", input, timeout: 60000,
        }));
        reference ??= outcome;
        assert.equal(outcome, reference, "ledger or wallet mismatch");
        samples[label].push(timings);
      }
    }
    const median = rows => Object.fromEntries(Object.keys(rows[0]).map(
      key => [key, rows.map(row => row[key]).sort((a, b) => a - b)[1]],
    ));
    console.log(JSON.stringify({
      chain: CHAIN, prior, node: process.version, senders: 1, payments: MAX_POOL,
      blocks: blocks.length, matchingOutcomes: 6, outcome: reference, samples,
      medians: { prior: median(samples.prior), current: median(samples.current) },
    }));
  } finally {
    rmSync(baseline, { recursive: true, force: true });
  }
}
