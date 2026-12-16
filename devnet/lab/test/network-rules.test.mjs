import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setEnvironmentData, getEnvironmentData } from "node:worker_threads";
import { issuanceAt } from "../network-rules.mjs";
import { feeFor, validateProgram } from "../vm.mjs";

const root = join(import.meta.dirname, "..");
const versions = existsSync(join(root, "qbx7.mjs")) ? [6, 7] : [6];
const profiles = ["standard", "capacity", "rapid", "velocity"];
const runs = new Map();
function read(args, profile = "standard", failure) {
  const result = spawnSync(process.execPath, [join(root, "network-rules.mjs"), ...args], {
    env: {...process.env, QBX_PROFILE: profile}, encoding: "utf8", timeout: 45000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, failure ? 1 : 0, result.stderr);
  if (failure) {
    assert.equal(result.stdout, "");
    return assert.match(result.stderr, failure);
  }
  return JSON.parse(result.stdout);
}
function report(version, profile = "standard") {
  const key = version + profile;
  if (!runs.has(key)) runs.set(key, read([version, 6930001], profile));
  return runs.get(key);
}
async function protocol(version, profile = "standard") {
  const prior = process.env.QBX_PROFILE, oldVersion = getEnvironmentData("qbx-devnet");
  process.env.QBX_PROFILE = profile;
  setEnvironmentData("qbx-devnet", version);
  try {
    return await import("../protocol.mjs?review=" + version + profile);
  } finally {
    if (prior === undefined) delete process.env.QBX_PROFILE;
    else process.env.QBX_PROFILE = prior;
    setEnvironmentData("qbx-devnet", oldVersion);
  }
}

test("Every kit profile has a distinct private rules digest and a reproducible projection", async () => {
  const hashes = new Set(), genesis = new Set();
  for (const version of versions) for (const profile of profiles) {
    const {scope, mainnetReady, mainnetGenesis, rulesSha256, rules, targetModel, atHeight} =
      report(version, profile);
    const p = await protocol(version, profile);
    assert.deepEqual([scope, mainnetReady, mainnetGenesis], ["private-devnet", false, null]);
    assert.equal(rulesSha256, createHash("sha256").update(JSON.stringify(rules)).digest("hex"));
    hashes.add(rulesSha256);
    genesis.add(rules.genesis.id);
    assert.deepEqual(rules.genesis, p.GENESIS);
    assert.equal(rules.chain, p.CHAIN);
    assert.equal(rules.transactions.checkedPrefix, p.checkedAddress("a".repeat(64)).split(":")[0]);
    assert.equal(targetModel.secondsPerEra, p.PERIOD * p.SPACING);
    assert.equal(targetModel.first365Days.height, Math.floor(31536000 / p.SPACING));
    assert.equal(atHeight.producerWithOneQBXPaymentAtoms, p.V7 ? "268" : "0");
    assert.equal(rules.vm === null, version === 6);
  }
  assert.equal(hashes.size, versions.length * profiles.length);
  assert.equal(genesis.size, hashes.size);
});

test("Pinned rules tolerate a new height but reject a different network and public activation", () => {
  const pin = report(6).rulesSha256;
  assert.equal(read([6, 210001, "--expect", pin]).atHeight.subsidyAtoms, "2500000000");
  read([6, "--expect", pin], "rapid", /digest mismatch/);
  read([6, "--expect", "0".repeat(63)], "standard", /network-rules/);
  read([6], "mainnet", /Unknown QBX_PROFILE/);
  for (const args of [["mainnet"], [6, "--activate"], [6, -1], [6, "01"], [6, "1.5"], [6, "9007199254740992"]])
    read(args, "standard", /network-rules/);
  if (versions.length === 1) read([7], "standard", /network-rules/);
});

test("Both sides of every reduction reconcile with the integer supply and cap", async () => {
  const p = await protocol(6);
  const model = report(6).rules.issuance;
  assert.equal(issuanceAt(model, 0).issuedAtoms, "0");
  assert.equal(issuanceAt(model, 0).nextChangeHeight, 1);
  let total = 0n;
  for (let i = 0; i < 33; i++) {
    const reward = 5000000000n >> BigInt(i);
    const end = (i + 1) * 210000;
    total += reward * 210000n;
    const before = issuanceAt(model, end), after = issuanceAt(model, end + 1);
    assert.equal(before.issuedAtoms, String(total));
    assert.equal(before.subsidyAtoms, String(p.subsidy(end)));
    assert.equal(before.nextChangeHeight, end + 1);
    assert.equal(after.subsidyAtoms, String(reward / 2n));
    assert.equal(after.issuedAtoms, String(total + reward / 2n));
    assert.equal(BigInt(after.issuedAtoms) + BigInt(after.remainingScheduledAtoms), BigInt(model.scheduledAtoms));
  }
  assert.equal(total, 2099999997690000n);
  assert.equal(BigInt(model.capAtoms) - total, 2310000n);
  assert.equal(issuanceAt(model, Number.MAX_SAFE_INTEGER).issuedAtoms, String(total));
  assert.equal(issuanceAt(model, 6930001).nextChangeHeight, null);
  assert.throws(() => issuanceAt(model, NaN), /height/);
});

test("Post-subsidy block pays only fees, conserves value and rejects repeated or foreign payments", async () => {
  const {privateKey} = generateKeyPairSync("ml-dsa-87");
  const miner = "c".repeat(64), to = "b".repeat(64);
  for (const version of versions) {
    const p = await protocol(version), other = await protocol(version, "capacity");
    const tx = p.payment(privateKey, to, p.UNIT, 0), sender = p.verifyTx(tx);
    const fees = version === 6 ? 0 : 268;
    assert.equal(tx.pub.length / 2, report(version).rules.transactions.publicKeyBytes);
    assert.equal(tx.sig.length / 2, report(version).rules.transactions.signatureBytes);
    const get = a => ({nonce: 0, balance: a === sender ? p.UNIT + fees : 0});
    const block = {miner, height: 6930001, txs: [tx]};
    const changes = p.transition(block, get);
    assert.equal(changes.reduce((result, x) => result + x.after.balance - x.before.balance, 0), 0);
    assert.deepEqual(changes.find(x => x.a === sender).after, {balance: 0, nonce: 1});
    assert.equal(changes.find(x => x.a === to).after.balance, p.UNIT);
    assert.equal(changes.find(x => x.a === miner).after.balance, fees);
    assert.throws(() => p.transition({...block, txs: [tx, tx]}, get), /nonce/);
    assert.throws(() => other.verifyTx({...tx, chain: other.CHAIN}), /signature/);
    if (version === 7) assert.throws(() => p.verifyTx({...tx, fee: fees + 1}), /quantity/);
  }
});

test("Header validation applies strict retarget edges, work bounds and equal-work ordering", async () => {
  const p = await protocol(6);
  const b = report(6).rules.blocks;
  const half = b.increaseOneBelowSeconds, twice = b.decreaseOneAboveSeconds;
  assert.deepEqual([half, twice], [4500, 18000]);
  // Use one foreground, synthetic block per difficulty. The start of its prior
  // window can vary without changing its header or doing extra proof work.
  for (const bits of [b.minBits, b.initialBits, b.maxBits]) {
    const parent = {...p.GENESIS, time: 40000, next: bits, height: 15, work: 60000};
    const block = p.build(parent, "a".repeat(64), [], 40001);
    const at = block.time - b.futureSeconds;
    for (const [seconds, change] of [[half - 1, 1], [half, 0], [twice, 0], [twice + 1, -1]]) {
      const current = {...parent, windowStart: block.time - seconds};
      const h = p.header(block, current, at);
      assert.equal(h.work, 60000 + 2 ** bits);
      assert.equal(h.next, Math.max(10, Math.min(16, bits + change)));
      assert.throws(() => p.header(block, current, at - 1), /timestamp/);
      assert.throws(() => p.header(block, {...current, time: block.time}), /timestamp/);
      assert.throws(() => p.header(block, {...current, supply: p.CAP}), /supply/);
    }
  }
  assert.equal(p.better({work: 41, id: "c"}, {work: 40, id: "a"}), true);
  assert.equal(p.better({work: 41, id: "c"}, {work: 41, id: "a"}), false);
  assert.equal(p.better({work: 41, id: "a"}, {work: 41, id: "c"}), true);
});

if (versions.includes(7)) test("VM fee vectors, token precision, NFT cap, slot and program boundaries", () => {
  const {fees, vm} = report(7).rules;
  assert.equal(new Set(fees.vectors.map(v => v.action[0])).size, 17);
  for (const {action, bytes, feeAtoms, debitAtoms} of fees.vectors) {
    assert.equal(bytes, Buffer.byteLength(JSON.stringify(action)));
    const fee = 100 + bytes * 2 + (fees.extraAtoms[action[0]] ?? 0);
    assert.equal(feeFor(action), fee);
    assert.equal(String(fee), feeAtoms);
    assert.equal(String(fee + (["fund", "buy", "pay"].includes(action[0]) ? action[2] : 0)), debitAtoms);
  }
  const max = Number(vm.maxAssetUnits);
  assert.ok(feeFor(["token", "Trial", "TRY", vm.maxTokenDecimals, max]));
  assert.throws(() => feeFor(["token", "Trial", "TRY", 9, 1]), /fields/);
  assert.throws(() => feeFor(["token", "Trial", "TRY", 8, max + 1]), /fields/);
  assert.ok(feeFor(["collection", "Trial", "TRY", Number(vm.maxCollectionSize)]));
  assert.throws(() => feeFor(["collection", "Trial", "TRY", max + 1]), /fields/);
  const program = Array.from({length: vm.maxInstructions / 2}, () => [1, "SET7"]).flat();
  validateProgram(program);
  assert.throws(() => validateProgram([...program, "A"]), /length/);
  assert.throws(() => validateProgram([1, "SET" + vm.slots]), /opcode/);
  assert.throws(() => validateProgram(Array(vm.maxStack + 1).fill(1)), /depth/);
  const action = ["deploy", "Trial",
    Array.from({length: 32}, (_, i) => [i < 4 ? "A" : "HEIGHT", "SET7"]).flat()];
  assert.equal(Buffer.byteLength(JSON.stringify(action)), vm.maxActionBytes);
  assert.ok(feeFor(action));
  action[1] += "X";
  assert.throws(() => feeFor(action), /size/);
});
