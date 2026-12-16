// Each version gets a fresh module graph. Only loopback and temporary data are used.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";

const lab = join(import.meta.dirname, "..");
const capacityGenesis = {
  6: "ef3b7dbf5c705df05bbe2797c0a245e6dde4c0a9b69c002e000cd8c7eed935675cf7fb3a1bcfab39d16e6c2a234d114371617e14847275dda931fff81eaff540",
  7: "0a1a8aa7f2bbb8e3a63d9545b3c38f068e38292393e14a9fe57a0c945dc8ecb31d197b55ec9c46341facf798e9b335aba9d3c40824c52004882bf448fa085f95",
};
function options(profile) {
  return {
    encoding: "utf8", timeout: 90000,
    env: { ...process.env, QBX_PROFILE: profile, PYTHONDONTWRITEBYTECODE: "1" },
  };
}
function reject(program, args, profile, reason) {
  const result = spawnSync(program, args, options(profile));
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, reason);
}

async function exercise(version) {
  setEnvironmentData("qbx-devnet", version);
  const p = await import("../protocol.mjs");
  const { cluster, cli, run } = await import("./cluster.mjs");
  const chain = "QBX-devnet-v" + version + "-rapid";
  assert.equal(p.CHAIN, chain);
  assert.deepEqual([p.SPACING, p.FUTURE, p.WINDOW, p.PERIOD], [30, 6, 16, 210000]);
  assert.deepEqual([p.MAX_TX, p.MAX_BLOCK, p.MAX_POOL], [64, 960 * 1024, 256]);
  assert.equal(run("doctor").genesis, p.GENESIS.id);
  const to = "a".repeat(64), checked = p.checkedAddress(to);
  assert.ok(checked.startsWith("qbx" + version + "r:"));
  assert.deepEqual(run("check-address", checked), {
    network: chain, address: to, checked, checksumVerified: true,
  });
  const keys = Array.from({length: 4}, () => generateKeyPairSync("ml-dsa-87").privateKey);
  const tx = p.payment(keys[0], to, 1, 0);
  const profiles = ["standard", "capacity"];
  for (const profile of profiles) {
    process.env.QBX_PROFILE = profile;
    const other = await import("../protocol.mjs?" + profile);
    if (profile === "capacity") assert.equal(other.GENESIS.id, capacityGenesis[version]);
    assert.notEqual(other.GENESIS.id, p.GENESIS.id);
    assert.throws(() => other.verifyTx(tx), /transaction format/);
    assert.throws(() => other.verifyTx({...tx, chain:other.CHAIN}), /signature/);
    assert.throws(() => p.readAddress(other.checkedAddress(to)), /checksum/);
    reject(process.execPath, [cli, "check-address", checked], profile, /checksum/);
  }
  process.env.QBX_PROFILE = "rapid";

  // Strict retarget inequalities and future limit, independent of wall clock.
  const at = p.clock() - 5000;
  const first = p.build(p.GENESIS, to, [], at);
  assert.equal(p.header(first, p.GENESIS, at - 6).height, 1);
  assert.throws(() => p.header(first, p.GENESIS, at - 7), /timestamp/);
  for (const [elapsed, expected] of [[224,13], [225,12], [900,12], [901,11]]) {
    const parent = {...p.GENESIS, height:15, time:at + elapsed - 1, windowStart:at};
    const block = p.build(parent, to, [], at + elapsed);
    assert.equal(p.header(block, parent).next, expected);
  }

  const net = await cluster(3, "line");
  try {
    await net.start(1);
    await net.start(2);
    let time = at;
    async function publish(interval, count = 0) {
      const {parent, txs} = await net.rpc(1, "template");
      assert.equal(txs.length, count);
      time += interval;
      const block = p.build(parent, to, txs, time);
      await net.rpc(1, "publish", {block});
      return p.header(block, parent);
    }
    for (const key of keys) {
      const {parent} = await net.rpc(1, "template");
      time += 30;
      const block = p.build(parent, p.addr(p.pubkey(key)), [], time);
      await net.rpc(1, "publish", {block});
    }
    await net.matched([1, 2], 4);
    await net.stop(2);
    for (let nonce = 0; nonce < 16; nonce++) {
      await Promise.all(keys.map(key =>
        net.rpc(1, "submit", {tx:p.payment(key, to, 1, nonce)})));
    }
    await net.rpc(1, "submit", {tx:p.payment(keys[0], to, 1, 16)});
    await publish(30, 64);
    assert.equal((await net.status(1)).pending, 1);
    await publish(30, 1);
    // Cross three windows. A subsequent block makes Python check the final bits.
    const nextBits = [];
    for (let height = 7; height <= 48; height++) {
      const head = await publish(height <= 16 ? 30 : height <= 32 ? 10 : 70);
      if (height % 16 === 0) nextBits.push(head.next);
    }
    assert.deepEqual(nextBits, [12, 13, 12]);
    run("mine", net.dir(1), checked);
    await Promise.all([net.start(2), net.start(3)]);
    const [tip] = await net.matched([1, 2, 3], 49);
    for (const i of [1,2,3]) {
      const audit = await net.rpc(i, "audit");
      assert.deepEqual([audit.chain, audit.transactions, audit.pending], [chain, 65, 0]);
    }
    const pin = join(net.tmp, "tip.json"), history = join(net.tmp, "history.jsonl");
    run("checkpoint", net.dir(2), pin);
    run("export", net.dir(3), history);
    const verifier = [join(lab, "verify.py"), history];
    if (version === 7) verifier.push("--contracts");
    const result = JSON.parse(execFileSync("python3", [...verifier, "--tip", pin], options("rapid")));
    assert.equal(result.tipPinned, true);
    for (const field of ["height", "work", "supply"]) assert.equal(result[field], tip.head[field]);
    assert.equal(result.hash, tip.head.id);
    assert.equal(result.transactions, 65);
    assert.equal(result.accounts[to].balance, (await net.rpc(1, "balance", {address:to})).balance);
    const snapshot = await net.rpc(2, "backup");
    const check = ["check-backup", join(net.dir(2), snapshot.name), snapshot.sha256];
    assert.equal(run(...check).head.id, tip.head.id);
    for (const profile of profiles) {
      reject(process.execPath, [cli, "status", net.dir(1)], profile, /config network/);
      reject(process.execPath, [cli, ...check], profile, /wrong database/);
      reject("python3", verifier, profile, /genesis/);
    }
    return {chain, height:result.height, transactions:result.transactions, nextBits};
  } finally {
    await net.close();
  }
}

if (process.argv[2] === "--exercise") {
  console.log(JSON.stringify(await exercise(Number(process.argv[3]))));
} else {
  const {test} = await import("node:test");
  for (const version of existsSync(join(lab, "qbx7.mjs")) ? [6, 7] : [6]) {
    test("Core 0." + version + " rapid retarget, recovery, snapshot and independent replay", t => {
      const output = execFileSync(process.execPath,
        [import.meta.filename, "--exercise", String(version)], options("rapid"));
      t.diagnostic(output.trim());
    });
  }
}
