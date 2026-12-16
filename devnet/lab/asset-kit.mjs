/** Core 0.7 offline asset rehearsal. Read public test data only. No signing or RPC. */
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { setEnvironmentData } from "node:worker_threads";
import { draft, quote } from "./contract-kit.mjs";
import { execute, Revert } from "./vm.mjs";

if (import.meta.main) setEnvironmentData("qbx-devnet", 7);
const { CAP, CHAIN, V7, check, empty, fields, hex, nat, txid, verifyTx } =
  await import("./protocol.mjs");
const positive = n => nat(n) && n > 0;
const digest = data => createHash("sha256").update(data).digest("hex");
const independent = new Set(["token", "collection", "deploy", "pay"]);

export function example(issuer = "a".repeat(64), buyer = "b".repeat(64)) {
  const step = (sender, action) => ({ sender, action });
  return {
    network: CHAIN, height: 3,
    accounts: [issuer, buyer].map(address => ({ address, balance: 100000, nonce: 0 })),
    steps: [
      step(issuer, ["token", "Orbit", "ORB", 2, 10000]),
      step(issuer, ["transfer", "@1", buyer, 200]),
      step(issuer, ["approve", "@1", buyer, 0, 100]),
      step(buyer, ["spend", "@1", issuer, buyer, 80]),
      step(buyer, ["burn", "@1", 10]),
      step(issuer, ["sell", "@1", 50, 900]),
      step(buyer, ["buy", "@6", 900]),
      step(issuer, ["collection", "Orbit edition", "ORB7", 2]),
      step(issuer, ["mint", "@8", 1, issuer, digest("Orbit #1")]),
      step(issuer, ["list", "@8", 1, 1500]),
      step(buyer, ["buy", "@10", 1500]),
      step(issuer, draft("capped", CHAIN).action),
      step(issuer, ["call", "@12", 25, 0]),
    ],
  };
}

// Only the first argument of dependent actions can refer to an earlier step.
// Canonical IDs, never human names or symbols, enter the VM.
function resolve(action, ids) {
  check(Array.isArray(action), "action");
  const copy = structuredClone(action);
  if (!independent.has(copy[0])) {
    check(typeof copy[1] === "string" && /^@[1-9][0-9]?$/.test(copy[1]), "reference");
    const id = ids[Number(copy[1].slice(1)) - 1];
    check(hex(id, 64), "missing predecessor");
    copy[1] = id;
  }
  return copy;
}

// A report uses @step labels everywhere, so it cannot be confused with real IDs.
function summarize(state, labels) {
  const accounts = [], entries = [];
  for (const [key, value] of state) {
    if (!key.startsWith("@")) {
      accounts.push({address: key, ...value});
      continue;
    }
    if (value.data === undefined) continue;
    const parts = key.slice(1).split(":");
    parts[1] = labels.get(parts[1]);
    const entry = structuredClone(value);
    if (entry.data.asset) entry.data.asset = labels.get(entry.data.asset);
    if (entry.data.listing) entry.data.listing = labels.get(entry.data.listing);
    entries.push({key: parts.join(":"), ...entry});
  }
  return { accounts, entries };
}

export function rehearse(plan) {
  fields(plan, ["network", "height", "accounts", "steps"]);
  const { network, height, accounts, steps } = plan;
  check(V7 && network === CHAIN, "wrong network");
  check(Array.isArray(accounts) && accounts.length >= 1 && accounts.length <= 16, "accounts");
  check(Array.isArray(steps) && steps.length >= 1 && steps.length <= 64 &&
    positive(height) && nat(height + (steps.length - 1)), "steps or height");
  const state = new Map(), labels = new Map(), ids = [], results = [];
  let total = 0, fees = 0;
  for (const account of accounts) {
    fields(account, ["address", "balance", "nonce"]);
    const {address, balance, nonce} = account;
    check(hex(address, 64) && !state.has(address) && nat(balance) && nat(nonce), "account");
    total += balance;
    check(total <= CAP, "balance limit");
    state.set(address, {balance, nonce});
  }
  const senders = new Set(state.keys());
  const report = ok => ({
    network, scope: "offline-plan", ok, fees, steps: results, ...summarize(state, labels),
  });
  for (const [i, step] of steps.entries()) {
    fields(step, ["sender", "action"]);
    const sender = step.sender;
    check(senders.has(sender), "unknown sender");
    const action = resolve(step.action, ids);
    const {fee, debit} = quote({network, action});
    check(debit <= CAP, "debit limit");
    const number = i + 1;
    const id = number.toString(16).padStart(64, "0");
    const nonce = state.get(sender).nonce;
    const row = {number, height: height + i, sender, nonce, op: action[0], fee, debit};
    const changes = new Map();
    const item = key => {
      if (!changes.has(key)) changes.set(key, structuredClone(state.get(key) ?? empty()));
      return changes.get(key);
    };
    try {
      execute({action, nonce, fee}, sender, id, row.height, item);
    } catch (error) {
      if (!(error instanceof Revert)) throw error;
      results.push({...row, ok: false, reason: error.message});
      return report(false);
    }
    for (const [key, value] of changes) state.set(key, value);
    fees += fee;
    ids.push(id);
    labels.set(id, "@" + number);
    results.push({...row, ok: true, balanceAfter: state.get(sender).balance});
  }
  return report(true);
}

// Verifies the signed actions and their order. A node's inclusion claims still
// require independent confirmation on a common active branch.
function checkPrefix(plan, report, receipts, count) {
  check(report.ok, "plan reverted");
  check(Array.isArray(receipts) && receipts.length === count, "receipt count");
  const ids = [];
  for (const [i, receipt] of receipts.entries()) {
    const expected = report.steps[i];
    const action = resolve(plan.steps[i].action, ids);
    fields(receipt, ["state", "height", "confirmations", "id", "block", "tx"]);
    const {tx, id} = receipt;
    check(receipt.state === "confirmed" && positive(receipt.confirmations) &&
      receipt.height === expected.height && hex(receipt.block, 128), "confirmation at step " + (i + 1));
    check(verifyTx(tx) === expected.sender && txid(tx) === id && tx.nonce === expected.nonce &&
      tx.fee === expected.fee && isDeepStrictEqual(tx.action, action), "receipt mismatch at step " + (i + 1));
    ids.push(id);
  }
  return ids;
}

export function draftStep(plan, number, receipts = []) {
  const report = rehearse(plan);
  check(positive(number) && number <= plan.steps.length, "step");
  const ids = checkPrefix(plan, report, receipts, number - 1);
  const action = resolve(plan.steps[number - 1].action, ids);
  return { network: plan.network, action };
}

export function matchReceipts(plan, receipts) {
  const report = rehearse(plan);
  const ids = checkPrefix(plan, report, receipts, plan.steps.length);
  return { network: plan.network, scope: "signed-actions-only", ids, fees: report.fees };
}

const usage = "demo | example [FILE] | check PLAN | digest FILE | draft PLAN STEP OUT [RECEIPTS_DIR] | match PLAN RECEIPTS_DIR";
function read(file, limit) {
  const stat = statSync(file);
  check(stat.isFile() && stat.size <= limit, "file size or type");
  return readFileSync(file);
}
const json = file => JSON.parse(read(file, 65536).toString("utf8"));
function prefix(directory, count) {
  check(nat(count) && count <= 64, "receipt count");
  check(count ? !!directory : directory === undefined, "receipt directory");
  return Array.from({length: count}, (_, i) => json(join(directory, (i + 1) + ".json")));
}

if (import.meta.main) {
  try {
    const [cmd, ...args] = process.argv.slice(2);
    const [file, index, out, dir] = args;
    let result, destination;
    if (cmd === "demo" && !args.length) result = rehearse(example());
    else if (cmd === "example" && args.length <= 1) {
      result = example();
      destination = file;
    } else if (cmd === "digest" && args.length === 1) {
      const data = read(file, 1024 * 1024);
      result = {algorithm: "SHA-256", bytes: data.length, digest: digest(data)};
    } else if (cmd === "check" && args.length === 1) result = rehearse(json(file));
    else if (cmd === "draft" && [3, 4].includes(args.length)) {
      check(/^[1-9][0-9]?$/.test(index) && Number(index) <= 64, "step");
      result = draftStep(json(file), Number(index), prefix(dir, Number(index) - 1));
      destination = out;
    } else if (cmd === "match" && args.length === 2) {
      const plan = json(file);
      check(Array.isArray(plan?.steps), "steps");
      result = matchReceipts(plan, prefix(index, plan.steps.length));
    } else throw Error(usage);
    const text = JSON.stringify(result, null, 2);
    if (destination !== undefined) writeFileSync(destination, text + "\n", {flag: "wx", mode: 0o600});
    console.log(text);
    if (result.ok === false) process.exitCode = 2;
  } catch (error) {
    console.error("Asset kit error / 资产工具错误", error instanceof SyntaxError ? "JSON" : error.message);
    process.exitCode = 1;
  }
}
