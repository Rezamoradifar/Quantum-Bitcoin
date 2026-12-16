#!/usr/bin/env node
/** Reproducible, offline review of a trusted private Core checkout. No ledger access. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";
import { feeFor } from "./vm.mjs";

const here = import.meta.dirname;
const digest = data => createHash("sha256").update(data).digest("hex");
const usage = "node network-rules.mjs 6|7 [HEIGHT] [--expect SHA256]";
function requireRule(value, message = "Rules differ / 规则不一致") {
  if (!value) throw new Error(message);
}

// Calculate from the audited era boundaries rather than multiplying a rounded supply.
export function issuanceAt(issuance, height) {
  requireRule(Number.isSafeInteger(height) && height >= 0, "Invalid height / 高度无效");
  let issued = 0n, subsidyAtoms = "0", nextChangeHeight = height === 0 ? 1 : null;
  for (const {first, last, rewardAtoms} of issuance.eras) {
    if (height < first) break;
    issued += BigInt(Math.min(height, last) - first + 1) * BigInt(rewardAtoms);
    if (height <= last) {
      subsidyAtoms = rewardAtoms;
      nextChangeHeight = last + 1;
      break;
    }
  }
  return {
    height, subsidyAtoms, issuedAtoms: String(issued),
    remainingScheduledAtoms: String(BigInt(issuance.scheduledAtoms) - issued),
    nextChangeHeight,
  };
}

function fees(p) {
  if (!p.V7) return {version: "none", paymentAtoms: "0"};
  const extra = {token: 1000, collection: 1000, deploy: 1000, call: 640};
  const id = "a".repeat(64), to = "b".repeat(64);
  const vectors = [
    ["pay", to, p.UNIT], ["token", "Trial", "TRY", 2, 1000],
    ["transfer", id, to, 10], ["burn", id, 1], ["approve", id, to, 0, 10],
    ["spend", id, to, id, 1], ["collection", "Trial", "TRY", 8],
    ["mint", id, 1, to, id], ["move", id, 1, to], ["delegate", id, 1, to],
    ["sell", id, 1, p.UNIT], ["list", id, 1, p.UNIT],
    ["buy", id, p.UNIT], ["cancel", id], ["deploy", "Trial", ["A", "SET0"]],
    ["call", id, 9, 0], ["fund", id, p.UNIT],
  ].map(action => {
    const bytes = p.encode(action).length;
    const fee = feeFor(action);
    requireRule(fee === 100 + 2 * bytes + (extra[action[0]] ?? 0));
    return {action, bytes, feeAtoms: String(fee), debitAtoms: String(p.cost({action, fee}))};
  });
  return {
    version: "fees-1", baseAtoms: 100, atomsPerByte: 2, extraAtoms: extra,
    recipient: "block-producer", vectors,
  };
}

function rulesFor(p, version) {
  // Reuse the independent genesis reconstruction and exhaustive subsidy check.
  const spec = JSON.parse(execFileSync(process.execPath, [
    join(here, "release-check.mjs"), "spec", version,
  ], {encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"]}));
  requireRule(spec.scope === "private-devnet" && spec.mainnetReady === false &&
    spec.chain === p.CHAIN && spec.genesis === p.GENESIS.id && spec.profile === p.PROFILE &&
    p.V7 === (version === "7") && spec.eras[0].last === p.PERIOD);
  const target = (p.WINDOW - 1) * p.SPACING;
  return {
    format: "QBX-private-rules-v1", chain: p.CHAIN, profile: p.PROFILE, version: p.VERSION,
    genesis: p.GENESIS,
    implementationSHA256: Object.fromEntries(["protocol.mjs", "vm.mjs"].map(
      name => [name, digest(readFileSync(join(here, name)))])),
    issuance: {
      unitsPerCoin: spec.unitsPerCoin, capAtoms: spec.capAtoms, scheduledAtoms: spec.scheduledAtoms,
      unissuedAtoms: spec.unissuedAtoms, periodBlocks: p.PERIOD,
      firstZeroRewardHeight: spec.firstZeroRewardHeight, eras: spec.eras,
    },
    fees: fees(p),
    blocks: {
      proofHash: "SHA3-512", rootHash: "SHA3-256", workPerBlock: "2^bits",
      preference: ["greater-work", "lower-tip-id"], initialBits: p.GENESIS.next,
      minBits: 10, maxBits: 16, minTimestampStepSeconds: 1, futureSeconds: p.FUTURE,
      targetSeconds: p.SPACING, windowBlocks: p.WINDOW, windowTargetSeconds: target,
      increaseOneBelowSeconds: target / 2, decreaseOneAboveSeconds: target * 2,
      maxTransactions: p.MAX_TX, maxBytes: p.MAX_BLOCK,
    },
    transactions: {
      signature: "ML-DSA-87", publicKeyBytes: 2592, signatureBytes: 4627,
      domain: p.V7 ? "action" : "payment", chain: p.CHAIN, initialNonce: p.empty().nonce,
      checkedPrefix: p.checkedAddress("0".repeat(64)).split(":")[0],
      maxDebitAtoms: spec.capAtoms,
    },
    vm: p.V7 ? {
      version: "QBX-VM1", maxActionBytes: 512, maxInstructions: 64, maxStack: 16, slots: 8,
      maxTokenDecimals: 8, maxAssetUnits: String(Number.MAX_SAFE_INTEGER),
      maxCollectionSize: String(Number.MAX_SAFE_INTEGER),
    } : null,
  };
}

async function review([version, ...args]) {
  requireRule(["6", "7"].includes(version) && existsSync(join(here, "qbx" + version + ".mjs")), usage);
  const height = args.length && args[0] !== "--expect" ? args.shift() : "1";
  requireRule(/^(0|[1-9][0-9]{0,15})$/.test(height) && Number.isSafeInteger(Number(height)), usage);
  requireRule(!args.length || (args.length === 2 && args[0] === "--expect" &&
    /^[0-9a-f]{64}$/.test(args[1])), usage);
  setEnvironmentData("qbx-devnet", Number(version));
  const p = await import("./protocol.mjs");
  const rules = rulesFor(p, version);
  const rulesSha256 = digest(JSON.stringify(rules));
  requireRule(!args.length || rulesSha256 === args[1], "Rules digest mismatch / 规则摘要不匹配");
  const atHeight = issuanceAt(rules.issuance, Number(height));
  requireRule(!atHeight.height || Number(atHeight.subsidyAtoms) === p.subsidy(atHeight.height));
  const sampleFee = BigInt(p.V7 ? rules.fees.vectors[0].feeAtoms : "0");
  if (atHeight.height) {
    atHeight.producerWithOneQBXPaymentAtoms = String(BigInt(atHeight.subsidyAtoms) + sampleFee);
  }
  return {
    scope: "private-devnet", mainnetReady: false, mainnetGenesis: null,
    pendingDecisions: ["network-identity", "issuance-and-allocation", "timing-and-work",
      "fee-and-vm-policy", "upgrade-and-rollback"],
    reviewRequired: ["independent-audit", "key-custody", "operator-diversity",
      "load-and-recovery", "upgrade-governance"],
    rulesSha256, rules, atHeight,
    targetModel: {
      secondsPerEra: p.PERIOD * p.SPACING,
      first365Days: issuanceAt(rules.issuance, Math.floor(365 * 86400 / p.SPACING)),
    },
  };
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await review(process.argv.slice(2)), null, 2));
  } catch (error) {
    console.error(error.message.startsWith("Command failed") ?
      "Rule verification failed / 规则验证失败" : error.message);
    process.exitCode = 1;
  }
}
