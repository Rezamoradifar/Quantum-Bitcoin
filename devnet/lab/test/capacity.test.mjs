// Exercise both profiles in fresh processes so imports, workers and CLI calls
// all see the same immutable consensus parameters. All nodes use loopback.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";

const lab = join(import.meta.dirname, "..");
const standard = {
  6: "9eff340b1a159b9e175973f28199c10dba5a1367112617cc13d8f1e633e836d1d65d60da9c86491548191cc73db2f90c34f80dc4538ac828e6fd3526e5108707",
  7: "6234bada433e868185b80070f2f0f23b5d382d1ff63cf5de59604bcf57dce2e120d00d5225858622de4d77070c75942d4641019566621c164766563b09005765",
};
const options = (profile) => ({
  env: { ...process.env, QBX_PROFILE: profile, PYTHONDONTWRITEBYTECODE: "1" },
  encoding: "utf8",
  timeout: 90000,
});
function reject(program, args, expected, profile = "standard") {
  const r = spawnSync(program, args, options(profile));
  assert.ifError(r.error);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, expected);
}
async function exercise(version) {
  setEnvironmentData("qbx-devnet", version);
  const baseline = await import("../protocol.mjs?baseline");
  assert.equal(baseline.GENESIS.id, standard[version]);
  assert.equal(baseline.MAX_TX, 32);
  assert.equal(baseline.MAX_BLOCK, 480 * 1024);
  process.env.QBX_PROFILE = "capacity";
  const {
    PROFILE, CHAIN, GENESIS, MAX_TX, MAX_BLOCK, MAX_POOL, addr, pubkey,
    payment, checkedAddress, readAddress, encode, build, header, verifyTx,
  } = await import("../protocol.mjs");
  const { Ledger } = await import("../ledger.mjs");
  const { cluster, cli, run, until } = await import("./cluster.mjs");
  assert.equal(PROFILE, "capacity");
  assert.equal(CHAIN, "QBX-devnet-v" + version + "-capacity");
  assert.notEqual(GENESIS.id, standard[version]);
  assert.deepEqual([MAX_TX, MAX_BLOCK, MAX_POOL], [64, 960 * 1024, 256]);
  const keys = Array.from({ length: 4 }, () =>
    generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const to = "a".repeat(64), checked = checkedAddress(to);
  const legacy = baseline.payment(keys[0], to, 1, 0);
  assert.throws(() => verifyTx(legacy), /transaction format/);
  assert.throws(() => verifyTx({ ...legacy, chain: CHAIN }), /signature/);
  assert.throws(() => readAddress(baseline.checkedAddress(to)), /checksum/);
  assert.notEqual(addr(legacy.pub), baseline.addr(legacy.pub));
  assert.ok(checked.startsWith("qbx" + version + "c:"));
  assert.equal(readAddress(checked), to);
  assert.throws(() => readAddress(checked.replace("c:", ":")), /checksum/);
  reject(process.execPath, [cli, "check-address", checked], /checksum/);
  const net = await cluster(3, "line");
  try {
    // Mismatched existing ledgers must be refused before schema migration.
    const old = join(net.tmp, "standard.sqlite");
    const db = new DatabaseSync(old);
    try {
      db.exec("CREATE TABLE config(id INTEGER PRIMARY KEY, genesis TEXT NOT NULL)");
      db.prepare("INSERT INTO config VALUES(1, ?)").run(standard[version]);
    } finally {
      db.close();
    }
    const before = readFileSync(old);
    assert.throws(() => new Ledger(old), /wrong database/);
    assert.deepEqual(readFileSync(old), before);
    await net.start(1);
    reject(process.execPath, [cli, "status", net.dir(1)], /config network/);
    for (const key of keys) await net.mine(1, addr(pubkey(key)));
    for (let nonce = 0; nonce < 32; nonce++) {
      await Promise.all(keys.map((key) =>
        net.rpc(1, "submit", { tx: payment(key, to, 1, nonce) }),
      ));
    }
    const last = payment(keys[0], to, 1, 32);
    await net.rpc(1, "submit", { tx: last });
    await net.start(2);
    await until(async () => (await net.status(2)).pending === 129, "pool sync");
    await net.stop(2);
    const sizes = [];
    for (const remaining of [65, 1]) {
      const { parent, txs } = await net.rpc(1, "template");
      assert.equal(txs.length, 64);
      const block = build(parent, to, txs);
      sizes.push(encode(block).length);
      assert.ok(sizes.at(-1) > 480 * 1024 && sizes.at(-1) <= MAX_BLOCK);
      assert.throws(() => baseline.build(baseline.GENESIS, to, txs), /template/);
      assert.throws(() => build(parent, to, [...txs, last]), /template/);
      assert.throws(() => header({ ...block, txs: [...txs, last] }, parent), /block limit/);
      await net.rpc(1, "publish", { block });
      assert.equal((await net.status(1)).pending, remaining);
    }
    // A recovering node and a new one both need adjacent full blocks.
    // The pair is larger than one frame, each individual block must fit.
    const start = performance.now();
    await Promise.all([net.start(2), net.start(3)]);
    const states = await net.matched([1, 2, 3], 6);
    const catchupMs = Math.round(performance.now() - start);
    assert.ok(states[1].stats.pages >= 2);
    await until(async () => (await net.status(3)).pending === 1, "last transfer");
    for (const i of [1, 2, 3]) {
      const audit = await net.rpc(i, "audit");
      assert.deepEqual([audit.transactions, audit.pending], [128, 1]);
      assert.equal(audit.chain, CHAIN);
    }
    await net.mine(3, to);
    const [tip] = await net.matched([1, 2, 3], 7);
    const history = join(net.tmp, "history.jsonl");
    const pin = join(net.tmp, "tip.json");
    run("checkpoint", net.dir(1), pin);
    run("export", net.dir(3), history);
    const verifier = [join(lab, "verify.py"), history];
    if (version === 7) verifier.push("--contracts");
    reject("python3", verifier, /genesis/);
    reject("python3", verifier, /QBX_PROFILE/, "capacty");
    const replay = JSON.parse(execFileSync(
      "python3", [...verifier, "--tip", pin], options("capacity"),
    ));
    assert.equal(replay.transactions, 129);
    assert.equal(replay.hash, tip.head.id);
    assert.equal(replay.tipPinned, true);
    const { balance } = await net.rpc(2, "balance", { address: to });
    assert.equal(replay.accounts[to].balance, balance);
    const snapshot = await net.rpc(2, "backup");
    const check = ["check-backup", join(net.dir(2), snapshot.name), snapshot.sha256];
    assert.equal(run(...check).head.id, tip.head.id);
    reject(process.execPath, [cli, ...check], /wrong database/);
    return { network: CHAIN, fullBlockBytes: sizes, catchupMs, transactions: 129 };
  } finally {
    await net.close();
  }
}

if (process.argv[2] === "--exercise") {
  console.log(JSON.stringify(await exercise(Number(process.argv[3]))));
} else {
  const { test } = await import("node:test");
  for (const version of existsSync(join(lab, "qbx7.mjs")) ? [6, 7] : [6]) {
    test("Core 0." + version + " isolates 64-transfer blocks and replays across three nodes", (t) => {
      const cli = join(lab, "qbx" + version + ".mjs");
      const defaults = options(undefined);
      const info = JSON.parse(execFileSync(process.execPath, [cli, "doctor"], defaults));
      assert.equal(info.network, "QBX-devnet-v" + version);
      assert.equal(info.genesis, standard[version]);
      reject(process.execPath, [cli, "doctor"], /Unknown QBX_PROFILE/, "capacty");
      const output = execFileSync(process.execPath,
        [import.meta.filename, "--exercise", String(version)], defaults);
      t.diagnostic(output.trim());
    });
  }
}
