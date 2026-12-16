import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { setEnvironmentData, getEnvironmentData } from "node:worker_threads";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

test("Core 0.7 deployment signatures interoperate with the wallet engine in both directions", async () => {
  const prior = getEnvironmentData("qbx-devnet");
  setEnvironmentData("qbx-devnet", 7);
  try {
    const { V7, actionTx, payload, encode, addr, verifyTx } = await import("../lab/protocol.mjs");
    assert.equal(V7,true);
    const tx = actionTx(generateKeyPairSync("ml-dsa-87").privateKey,
      ["deploy","Example",["GET0","A","ADD","SET0"]],0);
    assert.ok(ml_dsa87.verify(Buffer.from(tx.sig,"hex"),encode(payload(tx)),Buffer.from(tx.pub,"hex")));
    const pair = ml_dsa87.keygen();
    try {
      const action = {...tx,pub:Buffer.from(pair.publicKey).toString("hex")};
      action.sig = Buffer.from(ml_dsa87.sign(encode(payload(action)),pair.secretKey)).toString("hex");
      assert.equal(verifyTx(action),addr(action.pub));
      assert.throws(()=>verifyTx({...action,nonce:1}),/signature/);
    } finally { pair.secretKey.fill(0); }
  } finally { setEnvironmentData("qbx-devnet",prior); }
});
