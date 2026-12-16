/** Compare both standard cores on the same host and byte-identical payments.
 * Run node test/queue-bench.mjs in the trusted private checkout.
 * No peers, persisted ledger, remote source or saved keys. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setEnvironmentData } from "node:worker_threads";

const root = join(import.meta.dirname, "..");
const commits = {
  v41: "3ddf7ab6143a6082576cbdf1dfbdb92230c0431f",
  v42: "eeda5c7eb9040aff9a0c74f9897695e9cfb4f06b",
};
// Six permutations put each build first, second and third twice.
const order = [
  ["v41", "v42", "current"], ["current", "v42", "v41"],
  ["v42", "current", "v41"], ["v41", "current", "v42"],
  ["current", "v41", "v42"], ["v42", "v41", "current"],
];
const version = process.argv.includes("--contracts") ? 7 : 6;
setEnvironmentData("qbx-devnet", version);
process.env.QBX_PROFILE = "standard";
const digest = data => createHash("sha256").update(data).digest("hex");
const elapsed = start => Math.round((performance.now() - start) * 100) / 100;

function cpuMs(start) {
  const { user, system } = process.cpuUsage(start);
  return Math.round((user + system) / 10) / 100;
}

if (process.argv[2] === "--sample") {
  const { Ledger } = await import(pathToFileURL(join(process.argv[3], "ledger.mjs")));
  const { senders, receiver, funding, blocks } = JSON.parse(readFileSync(0, "utf8"));
  const db = new Ledger(":memory:");
  try {
    for (const block of funding) assert.ok(db.accept(block).adopted);
    const txs = blocks.flatMap(b => b.txs);
    const cpu = process.cpuUsage(), start = performance.now();
    for (const tx of txs) assert.ok(db.submit(tx).added);
    const admissionMs = elapsed(start), admissionCpuMs = cpuMs(cpu);
    const admissionPeakKiB = process.resourceUsage().maxRSS;
    const inventories = [db.inventory()];
    const otherCpu = process.cpuUsage(), begin = performance.now();
    for (const block of blocks) {
      assert.ok(db.accept(block).adopted);
      inventories.push(db.inventory());
    }
    const adoptionMs = elapsed(begin), adoptionCpuMs = cpuMs(otherCpu);
    const peakKiB = process.resourceUsage().maxRSS;
    const audit = db.audit();
    assert.equal(audit.pending, 0);
    assert.equal(audit.transactions, txs.length);
    const balances = [...senders, receiver, blocks[0].miner].map(a => db.account(a));
    assert.equal(db.balance(receiver).balance, txs.length);
    for (const a of senders) assert.equal(db.balance(a).nonce, txs.length / senders.length);
    const outcome = digest(JSON.stringify([inventories, audit, balances]));
    console.log(JSON.stringify({ admissionMs, adoptionMs, admissionCpuMs, adoptionCpuMs, admissionPeakKiB, peakKiB, outcome }));
  } finally { db.close(); }
} else if (process.argv[2] === "--case") {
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
  const samples = { v41: [], v42: [], current: [] };
  let reference;
  for (const labels of order) {
    for (const label of labels) {
      const args = [import.meta.filename, "--sample", join(process.argv[3], label)];
      if (version === 7) args.push("--contracts");
      const { outcome, ...timings } = JSON.parse(execFileSync(process.execPath, args, {
        encoding: "utf8", input, timeout: 60000,
      }));
      reference ??= outcome;
      assert.equal(outcome, reference, "ledger or wallet mismatch");
      samples[label].push(timings);
    }
  }
  const medians = {};
  for (const [label, rows] of Object.entries(samples)) {
    medians[label] = {};
    for (const key of Object.keys(rows[0])) {
      const values = rows.map(row => row[key]).sort((a, b) => a - b);
      medians[label][key] = Math.round((values[2] + values[3]) * 500) / 1000;
    }
  }
  console.log(JSON.stringify({
    chain: CHAIN, senders: senders.length, payments: MAX_POOL,
    perBlock: size, blocks: blocks.length, matchingOutcomes: order.flat().length,
    inputSha256: digest(input), outputSha256: reference, medians, samples,
  }));
} else {
  const folder = mkdtempSync(join(tmpdir(), "qbx-queue-bench-"));
  const files = ["ledger.mjs", "protocol.mjs", "vm.mjs"];
  const sources = {}, runs = [];
  try {
    for (const label of [...Object.keys(commits), "current"]) {
      mkdirSync(join(folder, label));
      sources[label] = {};
      for (const name of files) {
        const source = label === "current" ? readFileSync(join(root, "lab", name)) :
          execFileSync("git", ["show", commits[label] + ":lab/" + name], { cwd: root });
        writeFileSync(join(folder, label, name), source, { flag: "wx" });
        sources[label][name] = digest(source);
      }
    }
    for (const flags of [[], ["--full"], ["--contracts"], ["--contracts", "--full"]]) {
      const args = [import.meta.filename, "--case", folder, ...flags];
      const result = JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8" }));
      console.error(result.chain, result.perBlock, result.medians);
      runs.push(result);
    }
    for (const name of files)
      assert.equal(digest(readFileSync(join(root, "lab", name))), sources.current[name]);
    console.log(JSON.stringify({
      scope: "Standard profile, in-memory SQLite, six fresh processes per build and workload. Admission excludes signing. Adoption includes inventory reads. Process peak RSS includes setup, through admission or adoption. Final audit outside timed sections.",
      node: process.version, os: process.platform, arch: process.arch,
      benchmark: "test/queue-bench.mjs", benchmarkSha256: digest(readFileSync(import.meta.filename)),
      commits, sources, order, runs,
    }, null, 2));
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
