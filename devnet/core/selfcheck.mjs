// User-initiated test fixtures. No wallet access, storage, network calls or proof search.
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import {
  address,
  checkTransfer,
  genesis,
  replay,
  template,
} from "./network.mjs";
import { createVault, openVault, sign } from "./vault.mjs";

async function rejected(action, expected) {
  try {
    await action();
  } catch (e) {
    return e.message === expected;
  }
  return false;
}

async function signature() {
  const pair = ml_dsa87.keygen();
  try {
    const tx = sign(pair, "b".repeat(64), 1, 0);
    const account = { balance: 2, nonce: 0 };
    return (
      checkTransfer(tx, account) === address(pair.publicKey) &&
      (await rejected(
        () => checkTransfer({ ...tx, amount: 2 }, account),
        "Invalid signature",
      ))
    );
  } finally {
    pair.secretKey.fill(0);
  }
}

async function backup() {
  const password = crypto.randomUUID();
  const vault = await createVault(password);
  const pair = await openVault(vault, password);
  try {
    if (address(pair.publicKey) !== vault.address) return false;
  } finally {
    pair.secretKey.fill(0);
  }
  const changed = {
    ...vault,
    ciphertext:
      (vault.ciphertext[0] === "0" ? "1" : "0") + vault.ciphertext.slice(1),
  };
  return rejected(async () => {
    const result = await openVault(changed, password);
    result.secretKey.fill(0);
  }, "Incorrect password or damaged backup");
}

async function block() {
  const sample = {
    ...template(genesis(), "a".repeat(64)),
    time: 1700000000,
    nonce: 534,
  };
  return (
    replay([sample]).tip.hash ===
      "000a7d6299171e69d538b981433962ec66a5144760d6ce1348c10a7ea507c79d7fccd562470d136c341d7f1ca2f921296939dcc9fb8bb684923432f756e9a2dd" &&
    (await rejected(() => replay([{ ...sample, nonce: 0 }]), "Invalid proof"))
  );
}

export async function selfCheck(report, signal) {
  for (const [name, run] of Object.entries({ signature, backup, block })) {
    if (signal?.aborted) return;
    report(name, "running");
    let passed = false;
    try {
      passed = await run();
    } catch {
      /* Display a failure only for the affected check. */
    }
    if (signal?.aborted) return;
    report(name, passed ? "passed" : "failed");
  }
}
