/** Compare local multi-sender block adoption with private release 41.
 * node test/tx-paths.mjs [--contracts] [--full]
 * No peers, persisted ledger, remote source or saved keys. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const root = join(import.meta.dirname, "..");
const previous = "3ddf7ab6143a6082576cbdf1dfbdb92230c0431f";
const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
process.env.QBX_PROFILE = "standard";
const digest = data => createHash("sha256").update(data).digest("hex");
const elapsed = start => Math.round((performance.now() - start) * 100) / 100;

if (process.argv[2] === "--sample") {
  const { Ledger } = await import(pathToFileURL(join(process.argv[3], "ledger.mjs")));
  const { senders, receiver, funding, blocks } = JSON.parse(readFileSync(0, "utf8"));
  const db = new Ledger(":memory:");
  try {
    for (const block of funding) assert.ok(db.accept(block).adopted);
    const txs = blocks.flatMap(b => b.txs);
    const start = performance.now();
    for (const tx of txs) assert.ok(db.submit(tx).added);
    const admissionMs = elapsed(start);
    const inventories = [db.inventory()];
    const begin = performance.now();
    for (const block of blocks) {
      assert.ok(db.accept(block).adopted);
      inventories.push(db.inventory());
    }
    const adoptionMs = elapsed(begin);
    const peakKiB = process.resourceUsage().maxRSS;
    const audit = db.audit();
    assert.equal(audit.pending, 0);
    assert.equal(audit.transactions, txs.length);
    const balances = [...senders, receiver, blocks[0].miner].map(a => db.account(a));
    assert.equal(db.balance(receiver).balance, txs.length);
    for (const a of senders) assert.equal(db.balance(a).nonce, txs.length / senders.length);
    const outcome = digest(JSON.stringify([inventories, audit, balances]));
    console.log(JSON.stringify({ admissionMs, adoptionMs, peakKiB, outcome }));
  } finally { db.close(); }
} else {
  const { addr, pubkey, payment, build, header, GENESIS, clock, SPACING, MAX_POOL, MAX_TX, CHAIN } =
    await import("../lab/protocol.mjs");
  const keys = Array.from({length: 8}, () => generateKeyPairSync("ml-dsa-87").privateKey);
  const senders = keys.map(k => addr(pubkey(k)));
  const receiver = "b".repeat(64), miner = "c".repeat(64);
  const size = process.argv.includes("--full") ? MAX_TX : senders.length;
  const start = clock() - (senders.length + MAX_POOL / size + 1) * SPACING;
  let head = GENESIS;
  function next(recipient, txs) {
    const b = build(head, recipient, txs, start + head.height * SPACING);
    head = header(b, head);
    return b;
  }
  const funding = senders.map(sender => next(sender, []));
  const blocks = [];
  for (let n = 0; n < MAX_POOL; n += size)
    blocks.push(next(miner, Array.from({ length: size }, (_, i) =>
      payment(keys[i % keys.length], receiver, 1, Math.floor((n+i) / keys.length)))));
  const input = JSON.stringify({ senders, receiver, funding, blocks });
  const baseline = mkdtempSync(join(tmpdir(), "qbx-compare-"));
  try {
    const files = ["ledger.mjs", "protocol.mjs", "vm.mjs"];
    const sources = {};
    for (const name of files) {
      const source = execFileSync("git", ["show", previous + ":lab/" + name], { cwd: root });
      writeFileSync(join(baseline, name), source, { flag: "wx" });
      sources[name] = digest(readFileSync(join(root, "lab", name)));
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
      chain: CHAIN, previous, sources, node: process.version, senders: senders.length,
      payments: MAX_POOL, perBlock: size, blocks: blocks.length, matchingOutcomes: 6,
      inputSha256: digest(input), outputSha256: reference, samples,
      medians: { prior: median(samples.prior), current: median(samples.current) },
    }));
  } finally { rmSync(baseline, { recursive: true, force: true }); }
}
