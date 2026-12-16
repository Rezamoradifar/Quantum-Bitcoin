/** One shared disposable ledger per run. Measure Core reads only.
 * node test/perf-read-paths.mjs [--contracts]
 * Requires the v40 private checkout history. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const previous = "f2e5e9524a9d8536134d847dd81e4e311b48a029";
const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
process.env.QBX_PROFILE = "standard";
const rounds = 3, snapshots = 128, passes = 3, stripes = 8;
const digest = data => createHash("sha256").update(data).digest("hex");

if (process.argv[2] === "--sample") {
  const { Ledger } = await import(pathToFileURL(join(process.argv[3], "ledger.mjs")));
  const { file, confirmed, pending, fileHash } = JSON.parse(readFileSync(0, "utf8"));
  assert.equal(digest(readFileSync(file)), fileHash);
  const db = new Ledger(file);
  const output = createHash("sha256");
  const save = value => output.update(JSON.stringify(value)).update("\n");
  const timed = fn => {
    const start = performance.now();
    fn();
    return Math.round((performance.now() - start) * 100) / 100;
  };
  try {
    assert.equal(db.head.height, 16);
    const beforeKiB = process.resourceUsage().maxRSS;
    const peerMs = timed(() => {
      for (let i = 0; i < snapshots; i++) {
        const ids = db.inventory();
        save(ids);
        save(ids.map(id => db.hasTx(id)));
        save(db.recentHeaders());
      }
    });
    const adjacentMs = timed(() => {
      for (let i = 0; i < passes; i++)
        for (const id of confirmed) save(db.receipt(id));
    });
    const alternatingMs = timed(() => {
      // Deliberately change block on each read to include the cold path.
      for (let i = 0; i < confirmed.length / stripes; i++)
        for (let j = 0; j < stripes; j++)
          save(db.receipt(confirmed[i + j * confirmed.length / stripes]));
    });
    const peakKiB = process.resourceUsage().maxRSS;
    for (const id of pending) assert.equal(db.receipt(id).state, "pending");
    assert.deepEqual(db.inventory(), pending);
    const audit = db.audit();
    assert.equal(audit.pending, 256);
    assert.equal(audit.transactions, 256);
    save(audit);
    console.log(JSON.stringify({ peerMs, adjacentMs, alternatingMs, beforeKiB, peakKiB,
      outcome: output.digest("hex") }));
  } finally {
    db.close();
  }
} else {
  const { Ledger } = await import("../lab/ledger.mjs");
  const { addr, pubkey, payment, build, txid, clock, MAX_POOL, MAX_TX, CHAIN } =
    await import("../lab/protocol.mjs");
  const root = join(import.meta.dirname, "..");
  const tmp = mkdtempSync(join(tmpdir(), "qbx-reads-"));
  const file = join(tmp, "input.sqlite");
  const confirmed = [], pending = [];
  try {
    const keys = [0,1,2,3].map(() => generateKeyPairSync("ml-dsa-87").privateKey);
    const addresses = keys.map(k => addr(pubkey(k)));
    const when = clock() - 18000;
    const db = new Ledger(file);
    try {
      const append = (txs, miner) =>
        db.accept(build(db.head, miner, txs, when + db.head.height * 600));
      for (let i = 0; i < 8; i++) append([], addresses[i % keys.length]);
      for (let offset = 0; offset < 2 * MAX_POOL; offset += MAX_TX) {
        const txs = Array.from({length:MAX_TX}, (_, i) => {
          const k = (offset + i) % keys.length;
          return payment(keys[k], addresses[(k + 1) % keys.length], 1000 + offset + i,
            Math.floor((offset + i) / keys.length));
        });
        if (offset >= MAX_POOL) {
          for (const tx of txs) pending.push(db.submit(tx).id);
        } else {
          append(txs, "f".repeat(64));
          confirmed.push(...txs.map(txid));
        }
      }
      db.audit();
    } finally { db.close(); }
    const fileHash = digest(readFileSync(file));
    for (const name of ["ledger.mjs", "protocol.mjs", "vm.mjs"]) {
      const bytes = execFileSync("git", ["show", previous + ":lab/" + name], {cwd:root});
      writeFileSync(join(tmp, name), bytes, {flag:"wx"});
    }
    const samples = { prior: [], current: [] };
    const folders = { prior: tmp, current: join(root, "lab") };
    let reference;
    for (let i = 0; i < rounds; i++) {
      for (const label of i % 2 ? ["current", "prior"] : ["prior", "current"]) {
        const path = join(tmp, label + i + ".sqlite");
        copyFileSync(file, path);
        const args = [import.meta.filename, "--sample", folders[label]];
        if (version === 7) args.push("--contracts");
        const { outcome, ...timings } = JSON.parse(execFileSync(process.execPath, args, {
          input:JSON.stringify({file:path, confirmed, pending, fileHash}),
          encoding:"utf8", timeout:60000,
        }));
        reference ??= outcome;
        assert.equal(outcome, reference, "different receipts, headers, inventory or audit");
        samples[label].push(timings);
      }
    }
    const median = rows => Object.fromEntries(Object.keys(rows[0]).map(
      key => [key, rows.map(row => row[key]).sort((a, b) => a - b)[1]],
    ));
    console.log(JSON.stringify({
      chain: CHAIN, previous, node: process.version, senders: 4, height: 16,
      confirmed:confirmed.length, pending:pending.length, snapshots,
      membershipChecks: snapshots * pending.length, adjacentReads: passes * confirmed.length,
      alternatingReads: confirmed.length, matchingOutcomes: 2 * rounds, inputSha256:fileHash,
      outputSha256:reference, samples, medians:{ prior:median(samples.prior), current:median(samples.current) },
    }));
  } finally { rmSync(tmp,{recursive:true,force:true}); }
}
