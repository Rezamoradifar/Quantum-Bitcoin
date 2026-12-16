// One temporary hybrid cluster per available Core version. Timestamps on this
// fixture exercise exact retarget boundaries without waiting 750 real seconds.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";

const lab = join(import.meta.dirname, "..");
// Pin the six pre-Velocity domains from the preceding private release.
const previous = {
  6: {
    standard: "9eff340b1a159b9e175973f28199c10dba5a1367112617cc13d8f1e633e836d1d65d60da9c86491548191cc73db2f90c34f80dc4538ac828e6fd3526e5108707",
    capacity: "ef3b7dbf5c705df05bbe2797c0a245e6dde4c0a9b69c002e000cd8c7eed935675cf7fb3a1bcfab39d16e6c2a234d114371617e14847275dda931fff81eaff540",
    rapid: "6ee33ce468083041dd681ce28a96aecc81b566c72e40bbb0bf73993dfa6005254e77db96c3e2545e7031bd12ebdb60c275549e104f2adb8ecd716a0f303b5628",
  },
  7: {
    standard: "6234bada433e868185b80070f2f0f23b5d382d1ff63cf5de59604bcf57dce2e120d00d5225858622de4d77070c75942d4641019566621c164766563b09005765",
    capacity: "0a1a8aa7f2bbb8e3a63d9545b3c38f068e38292393e14a9fe57a0c945dc8ecb31d197b55ec9c46341facf798e9b335aba9d3c40824c52004882bf448fa085f95",
    rapid: "e8083c2ab30d7e3de1c9f7f844cb2f74003c1b2a757651f6211b04d04e48048ce4d087d27a9ddf14b864a8ee9bc55e3f74c82f6eda8d9e453e83d893d5562978",
  },
};
function options(profile = "velocity") {
  return {
    encoding: "utf8", timeout: 90000,
    env: { ...process.env, QBX_PROFILE:profile, QBX_TRANSPORT:"hybrid", PYTHONDONTWRITEBYTECODE:"1" },
  };
}

async function exercise(version) {
  setEnvironmentData("qbx-devnet", version);
  const p = await import("../protocol.mjs");
  const { cluster, run } = await import("./cluster.mjs");
  const chain = "QBX-devnet-v" + version + "-velocity";
  assert.equal(p.CHAIN, chain);
  assert.deepEqual([p.SPACING,p.FUTURE,p.WINDOW,p.PERIOD], [10,2,16,210000]);
  assert.deepEqual([p.MAX_TX,p.MAX_BLOCK,p.MAX_POOL], [64,960 * 1024,256]);
  assert.equal(run("doctor").genesis, p.GENESIS.id);

  const keys = Array.from({length:4}, () => generateKeyPairSync("ml-dsa-87").privateKey);
  const receiver = "a".repeat(64), miner = "b".repeat(64);
  const checked = p.checkedAddress(receiver);
  assert.ok(checked.startsWith("qbx" + version + "v:"));
  assert.deepEqual(run("check-address", checked), {
    network:chain, address:receiver, checked, checksumVerified:true,
  });
  const first = p.payment(keys[0], receiver, 100, 0);
  for (const [profile, genesis] of Object.entries(previous[version])) {
    process.env.QBX_PROFILE = profile;
    const old = await import("../protocol.mjs?" + profile);
    assert.equal(old.GENESIS.id, genesis);
    assert.notEqual(old.addr(first.pub), p.addr(first.pub));
    assert.throws(() => old.readAddress(checked), /checksum/);
    assert.throws(() => p.readAddress(old.checkedAddress(receiver)), /checksum/);
    assert.throws(() => old.verifyTx(first), /transaction format/);
    assert.throws(() => old.verifyTx({...first, chain:old.CHAIN}), /signature/);
    const oldTransfer = old.payment(keys[0], receiver, 100, 0);
    assert.throws(() => p.verifyTx({...oldTransfer, chain:p.CHAIN}), /signature/);
  }
  process.env.QBX_PROFILE = "velocity";

  const start = p.clock() - 1500;
  const initial = p.build(p.GENESIS, miner, [], start);
  assert.equal(p.header(initial, p.GENESIS, start - 2).height, 1);
  assert.throws(() => p.header(initial, p.GENESIS, start - 3), /timestamp/);
  const network = await cluster(3, "line");
  try {
    await Promise.all([network.start(1), network.start(2)]);
    const samples = [], windows = [75, 74, 300, 301];
    let time = start, blockBytes = 0;
    for (let height = 1; height <= 65; height++) {
      if (height === 5) {
        await network.matched([1,2], 4);
        await network.stop(2);
        // Keep nonces in order per sender. The four independent streams run together.
        await Promise.all(keys.map(async (key,i) => {
          for (let nonce = 0; nonce < 16; nonce++) {
            const tx = !i && !nonce ? first : p.payment(key, receiver, 100, nonce);
            assert.ok((await network.rpc(1, "submit", {tx})).added);
          }
        }));
      }
      const {parent,txs} = await network.rpc(1, "template");
      assert.equal(txs.length, height === 5 ? 64 : 0);
      // The first and last times of each complete 16-block window are exactly
      // 75, 74, 300 or 301 seconds apart. Block 65 checks the fourth retarget.
      const offset = (height - 1) % 16;
      const duration = windows[Math.floor((height - 1) / 16)];
      if (offset === 0 && height > 1) time = parent.time + p.SPACING;
      const when = offset ? time + Math.floor(duration * offset / 15) : time;
      const rewardTo = height <= keys.length ? p.addr(p.pubkey(keys[height-1])) : miner;
      const block = p.build(parent, rewardTo, txs, when);
      if (txs.length) blockBytes = p.encode(block).length;
      await network.rpc(1, "publish", {block});
      if (offset === 15) samples.push((await network.status(1)).head.next);
    }
    assert.deepEqual(samples, [12,13,13,12]);
    assert.ok(blockBytes > 900000 && blockBytes <= p.MAX_BLOCK);
    await Promise.all([network.start(2), network.start(3)]);
    const states = await network.matched([1,2,3], 65);
    const tip = states[0].head;
    for (const node of [1,2,3]) {
      const audit = await network.rpc(node, "audit");
      assert.deepEqual([audit.chain, audit.transactions, audit.pending], [chain,64,0]);
      const {balance} = await network.rpc(node, "balance", {address:receiver});
      assert.equal(balance, 6400);
    }

    const pin = join(network.tmp, "tip.json"), file = join(network.tmp, "history.jsonl");
    run("checkpoint", network.dir(2), pin);
    run("export", network.dir(3), file);
    const args = [join(lab, "verify.py"), file];
    if (version === 7) args.push("--contracts");
    const result = JSON.parse(execFileSync("python3", [...args,"--tip",pin], options()));
    assert.equal(result.tipPinned, true);
    assert.equal(result.hash, tip.id);
    for (const k of ["height","work","supply"]) assert.equal(result[k], tip[k]);
    assert.equal(result.transactions, 64);
    assert.equal(result.accounts[receiver].balance, 6400);
    for (const profile of Object.keys(previous[version])) {
      const bad = spawnSync("python3", args, options(profile));
      assert.ifError(bad.error);
      assert.equal(bad.status, 1);
      assert.match(bad.stderr, /genesis/);
    }
    return {chain, height:tip.height, syntheticWindowSeconds:windows, nextBits:samples, blockBytes,
      transfers:result.transactions, hybridPeers:states.length, independentReplay:true};
  } finally {
    await network.close();
  }
}

if (process.argv[2] === "--exercise") {
  console.log(JSON.stringify(await exercise(Number(process.argv[3]))));
} else {
  const {test} = await import("node:test");
  for (const version of existsSync(join(lab, "qbx7.mjs")) ? [6,7] : [6]) {
    test("Core 0." + version + " Velocity checks old domains, exact retarget edges and hybrid catch-up", t => {
      const output = execFileSync(process.execPath,
        [import.meta.filename, "--exercise", String(version)], options());
      t.diagnostic(output.trim());
    });
  }
}
