import test from "node:test";
import assert from "node:assert/strict";
import { selfCheck } from "../core/selfcheck.mjs";
import { checkedAddress, readAddress, validAddress } from "../core/network.mjs";
import { resolveSearch } from "../core/explorer.mjs";
import * as lab from "../lab/protocol.mjs";
import { execFileSync } from "node:child_process";
const raw = "b".repeat(64);
const web = "qbx5:" + raw + ":d10f17ca";
const core = "qbx6:" + raw + ":d6cb297e";

test("local checks report results in order and support leaving the page", async () => {
  const steps = [];
  await selfCheck((key, result) => steps.push(key + " " + result));
  assert.deepEqual(steps, [
    "signature running",
    "signature passed",
    "backup running",
    "backup passed",
    "block running",
    "block passed",
  ]);
  const controller = new AbortController();
  const done = [];
  await selfCheck((key, result) => {
    done.push(key);
    if (result === "passed") controller.abort();
  }, controller.signal);
  assert.deepEqual(done, ["signature", "signature"]);
});

test("web addresses match the independent Python CLI and cannot enter consensus as tagged text", () => {
  assert.equal(checkedAddress(raw), web);
  assert.equal(readAddress(raw.toUpperCase()), raw);
  assert.equal(readAddress(web), raw);
  assert.equal(validAddress(web), false);
  const run = (value) =>
    JSON.parse(
      execFileSync("python3", ["node/qbx.py", "check-address", value]),
    );
  assert.equal(run(raw).checked, web);
  assert.equal(run(raw).checksumVerified, false);
  assert.equal(run(web).checksumVerified, true);
  for (const changed of [
    web.slice(1),
    web + "1",
    web.slice(0, -1),
    null,
    {},
    "Q" + raw,
    "  ",
    "qbx5:" + raw + ":d10f17ca:",
  ])
    assert.throws(() => readAddress(changed));
  for (let pos = 5; pos < web.length; pos++) {
    const replacement = web[pos] === "1" ? "2" : "1";
    const typo = web.slice(0, pos) + replacement + web.slice(pos + 1);
    assert.throws(() => readAddress(typo));
    assert.equal(resolveSearch(typo).view, "invalid");
  }
});
test("network tags isolate the wallet, Core and the explorer", () => {
  assert.equal(lab.checkedAddress(raw), core);
  assert.throws(() => lab.readAddress(web));
  assert.throws(() => readAddress(core));
  assert.throws(() => readAddress(core.replace("qbx6", "qbx5")));
  assert.throws(() => lab.readAddress(web.replace("qbx5", "qbx6")));
  for (const query of [web, "address/" + web, web.toUpperCase()])
    assert.deepEqual(resolveSearch(query), {
      view: "details",
      q: raw,
      kind: "address",
    });
  for (const query of ["tx/" + web, core, "address/" + core])
    assert.equal(resolveSearch(query).view, "invalid");
  const bad = execFileSync.bind(
    null,
    process.execPath,
    ["lab/qbx6.mjs", "send", "unused", "unused", web, "1"],
    { stdio: "pipe" },
  );
  assert.throws(bad, /checksum or network mismatch/);
});

test("ML-DSA-87 interoperation for Core bytes preserves separation from wallet signatures", async () => {
  const { ml_dsa87 } = await import("@noble/post-quantum/ml-dsa.js");
  const { generateKeyPairSync } = await import("node:crypto");
  const { NETWORK, checkTransfer } = await import("../core/network.mjs");
  const { sign } = await import("../core/vault.mjs");
  const recipient = readAddress(web);
  // Synthetic fixture only. No signing or import interface crosses networks in the app.
  const native = generateKeyPairSync("ml-dsa-87").privateKey;
  const transfer = lab.payment(native, recipient, 123, 0);
  const pk = Buffer.from(transfer.pub, "hex");
  const signature = Buffer.from(transfer.sig, "hex");
  assert.equal(pk.length, 2592);
  assert.equal(signature.length, 4627);
  assert.equal(
    ml_dsa87.verify(signature, lab.encode(lab.payload(transfer)), pk),
    true,
  );
  assert.equal(
    ml_dsa87.verify(
      signature,
      lab.encode(lab.payload({ ...transfer, amount: 124 })),
      pk,
    ),
    false,
  );
  assert.throws(
    () =>
      checkTransfer(
        { ...transfer, chain: NETWORK },
        { nonce: 0, balance: 123 },
      ),
    /Invalid signature/,
  );
  const fixture = ml_dsa87.keygen();
  try {
    const wallet = sign(fixture, recipient, 123, 0);
    const converted = { ...wallet, chain: lab.CHAIN };
    assert.throws(() => lab.verifyTx(converted), /signature/);
    const bytes = lab.encode(lab.payload(converted));
    const signed = ml_dsa87.sign(bytes, fixture.secretKey);
    const coreTx = { ...converted, sig: Buffer.from(signed).toString("hex") };
    assert.equal(lab.verifyTx(coreTx), lab.addr(coreTx.pub));
    assert.throws(() => lab.verifyTx({ ...coreTx, nonce: 1 }), /signature/);
  } finally {
    fixture.secretKey.fill(0);
  }
});
