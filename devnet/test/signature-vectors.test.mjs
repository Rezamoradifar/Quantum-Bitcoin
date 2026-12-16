import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { SPKI, payload, encode, payment, verifyTx, addr } from "../lab/protocol.mjs";

const hex = s => Buffer.from(s, "hex");
const kat = JSON.parse(readFileSync(new URL("./ML-DSA-87-sigVer.json", import.meta.url)));
test("NIST ACVP FIPS 204 group 5, external pure ML-DSA-87, wallet and native verification", () => {
  assert.deepEqual([kat.tgId, kat.parameterSet, kat.signatureInterface, kat.preHash],
    [5, "ML-DSA-87", "external", "pure"]);
  assert.deepEqual(kat.tests.map(x => x.tcId), Array.from({length:15}, (_,i) => i + 61));
  assert.deepEqual(kat.tests.filter(x => x.testPassed).map(x => x.tcId), [63,65,73]);
  for (const t of kat.tests) {
    const [pk, signature, message, context] = [t.pk,t.signature,t.message,t.context].map(hex);
    const key = createPublicKey({type:"spki",format:"der",key:Buffer.concat([SPKI,pk])});
    assert.equal(verify(null,message,{key,context},signature), t.testPassed, "Node " + t.tcId);
    assert.equal(ml_dsa87.verify(signature,message,pk,{context}), t.testPassed, "wallet " + t.tcId);
  }
});

test("Core 0.6 canonical payment bytes interoperate with the wallet signature engine", () => {
  const native = payment(generateKeyPairSync("ml-dsa-87").privateKey,"9".repeat(64),100,1);
  assert.ok(ml_dsa87.verify(hex(native.sig),encode(payload(native)),hex(native.pub)));
  const pair = ml_dsa87.keygen();
  try {
    const tx = {...native,pub:Buffer.from(pair.publicKey).toString("hex")};
    tx.sig = Buffer.from(ml_dsa87.sign(encode(payload(tx)),pair.secretKey)).toString("hex");
    assert.equal(verifyTx(tx),addr(tx.pub));
    assert.throws(()=>verifyTx({...tx,nonce:2}),/signature/);
  } finally { pair.secretKey.fill(0); }
});
