import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const source = resolve(import.meta.dirname, "..");
const tool = join(source, "release-check.mjs");
const hash = data => createHash("sha256").update(data).digest("hex");
function run(args, {input, profile = "standard", fail, command = tool} = {}) {
  const p = spawnSync(process.execPath, [command, ...args], {
    input, encoding:"utf8", timeout:15000, env:{...process.env, QBX_PROFILE:profile},
  });
  assert.ifError(p.error);
  assert.equal(p.status, fail ? 1 : 0, p.stderr);
  if (fail) {
    assert.equal(p.stdout, "");
    assert.match(p.stderr, fail);
    return;
  }
  const result = JSON.parse(p.stdout);
  assert.equal(result.mainnetReady, false);
  assert.equal(result.scope, "private-devnet");
  return result;
}
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), "qbx-release-"));
  t.after(() => rmSync(base, {recursive:true, force:true}));
  const kit = join(base, "kit"), pub = join(base, "test.pem"), sig = join(base, "test.sig");
  mkdirSync(join(kit, "test"), {recursive:true});
  const sums = join(kit, "SHA256SUMS"), data = join(kit, "test/value");
  const {publicKey, privateKey} = generateKeyPairSync("ml-dsa-87");
  const input = privateKey.export({format:"pem", type:"pkcs8"});
  writeFileSync(pub, publicKey.export({format:"pem",type:"spki"}), {mode:0o600});
  writeFileSync(data, "fixture\n");
  function list(names = ["test/value"]) {
    writeFileSync(sums, names.map(n => hash(readFileSync(join(kit, n))) + "  " + n + "\n").join(""));
  }
  list();
  return {kit, base, data, sums, sig, pub, input, list,
    sign: ["sign", kit, sig], verify:["verify", kit, pub, sig]};
}

test("ML-DSA-87 signature covers the exact manifest under the QBX release context", t => {
  const f = fixture(t);
  const a = run(f.sign, {input:f.input}), b = run(f.verify);
  assert.equal(a.publicSpkiSha256, b.publicSpkiSha256);
  assert.equal(b.fileCount, 1);
  const manifest = readFileSync(f.sums), signature = readFileSync(f.sig), key = readFileSync(f.pub);
  assert.equal(b.manifestSha256, hash(manifest));
  assert.equal(signature.length, 4627);
  assert.ok(verify(null, manifest, {key,context:Buffer.from("QBX-private-release/SHA256SUMS/v1")}, signature));
  assert.equal(verify(null, manifest, key, signature), false);
  run(f.sign, {input:f.input,fail:/failed/});
  assert.deepEqual(readFileSync(f.sig), signature);
  run(["sign", f.kit, join(f.kit, "bad.sig")], {input:f.input,fail:/outside/});
  const wrong = fixture(t);
  run(["verify",f.kit,wrong.pub,f.sig], {fail:/Signature/});
  writeFileSync(f.pub, f.input, {mode:0o600});
  run(f.verify, {fail:/SPKI/});
  writeFileSync(f.pub, key);
  signature[0] ^= 1;
  writeFileSync(f.sig, signature);
  run(f.verify, {fail:/Signature/});
});

test("Changed, missing, unlisted and linked files fail before signing or after verification", t => {
  const f = fixture(t);
  run(f.sign, {input:f.input});
  writeFileSync(f.data, "edited");
  run(f.verify, {fail:/Checksum/});
  run(["sign",f.kit,join(f.base,"bad.sig")], {input:f.input,fail:/Checksum/});
  f.list();
  run(f.verify, {fail:/Signature/});
  writeFileSync(f.data, "fixture\n");
  f.list();
  rmSync(f.data);
  run(f.verify, {fail:/Missing/});
  symlinkSync(f.pub, f.data);
  run(f.verify, {fail:/Unexpected/});
  rmSync(f.data);
  writeFileSync(f.data, "fixture\n");
  writeFileSync(join(f.kit,"extra.mjs"), "unexpected");
  run(f.verify, {fail:/Unexpected/});
});

test("Malformed manifests and non-ML-DSA-87 keys never produce a signature", t => {
  const f = fixture(t);
  const line = readFileSync(f.sums, "utf8");
  for (const text of [line + line, line.replace("test/value","../value"), line.trimEnd(),
    line.replace("test/value","/tmp/x"), line.replace("test/value","SHA256SUMS")]) {
    writeFileSync(f.sums, text);
    run(f.sign, {input:f.input, fail:/SHA256SUMS/});
  }
  f.list();
  const input = generateKeyPairSync("ed25519").privateKey.export({type:"pkcs8", format:"pem"});
  run(f.sign, {input, fail:/ML-DSA-87/});
  assert.equal(existsSync(f.sig), false);
});

test("Both devnets and all four profiles agree on every paying height and preserve distinct genesis IDs", () => {
  const geneses = new Set();
  for (const network of ["6","7"]) for (const profile of ["standard","capacity","rapid","velocity"]) {
    const s = run(["spec",network], {profile});
    assert.equal(s.chain, "QBX-devnet-v" + network + (profile === "standard" ? "" : "-" + profile));
    assert.equal(s.maxTx, profile === "standard" ? 32 : 64);
    assert.equal(s.maxBytes, (profile === "standard" ? 480 : 960) * 1024);
    assert.equal(s.adjustmentWindow, 16);
    assert.equal(s.spacingSeconds, profile === "velocity" ? 10 : profile === "rapid" ? 30 : 600);
    assert.equal(s.futureSeconds, profile === "velocity" ? 2 : profile === "rapid" ? 6 : 120);
    geneses.add(s.genesis);
    assert.equal(s.eras.length, 33);
    assert.equal(s.eras[32].rewardAtoms, "1");
    assert.equal(s.firstZeroRewardHeight, 6930001);
    assert.equal(s.scheduledAtoms, "2099999997690000");
    assert.equal(s.unissuedAtoms, "2310000");
    assert.equal(BigInt(s.capAtoms), BigInt(s.scheduledAtoms) + BigInt(s.unissuedAtoms));
  }
  assert.equal(geneses.size, 8);
  run(["spec","mainnet"], {fail:/spec/});
  run(["spec","6"], {profile:"unknown", fail:/failed/});
});

test("Private gate binds receipts to the genesis and exact signed kit, without certifying evidence", t => {
  const f = fixture(t), network = existsSync(join(source,"qbx7.mjs")) ? "7" : "6";
  const names = ["protocol.mjs", "vm.mjs", "ledger.mjs", "peer.mjs", "identity.mjs", "qbx6.mjs"];
  if (network === "7") names.push("qbx7.mjs");
  for (const name of names) copyFileSync(join(source, name), join(f.kit,name));
  f.list([...names, "test/value"]);
  run(f.sign, {input:f.input});
  const args = ["gate", network, f.kit, f.pub, f.sig];
  const check = run(args);
  assert.equal(check.privateChecksPassed, true);
  assert.equal(check.evidence["independent-audit"].status, "missing");
  const records = join(f.base,check.genesis,check.manifestSha256);
  mkdirSync(records, {recursive:true});
  writeFileSync(join(records,"independent-audit.md"), "test only");
  const report = run([...args, f.base]);
  assert.deepEqual(report.evidence["independent-audit"], {status:"unreviewed", sha256:hash("test only")});
  for (const profile of ["capacity","rapid","velocity"]) {
    const other = run(args, {profile});
    assert.equal(other.privateChecksPassed, true);
    assert.equal(other.mainnetReady, false);
    assert.notEqual(other.genesis, check.genesis);
    run([...args, f.base], {profile, fail:/failed/});
  }
  run(["gate", network === "6" ? "7" : "6", f.kit, f.pub, f.sig], {fail:/differs|Wrong/});
  writeFileSync(join(f.kit,"protocol.mjs"), "throw new Error('must never execute');");
  f.list([...names, "test/value"]);
  rmSync(f.sig);
  run(f.sign, {input:f.input});
  run(args, {fail:/differs/});
});

test("Dry run detects a single incorrect reward inside an era", t => {
  const f = fixture(t);
  const command = join(f.kit, "release-check.mjs");
  copyFileSync(tool, command);
  copyFileSync(join(source,"vm.mjs"),join(f.kit,"vm.mjs"));
  const text = readFileSync(join(source,"protocol.mjs"),"utf8")
    .replace("function subsidy(h) {","function subsidy(h) { if (h === 12345) return 7;");
  writeFileSync(join(f.kit,"protocol.mjs"),text);
  run(["spec","6"], {command, fail:/Reward mismatch/});
});
