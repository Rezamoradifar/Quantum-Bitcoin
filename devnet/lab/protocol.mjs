/** QBX private devnets 6 and 7. All consensus encodings are ordered ASCII JSON arrays. */
import { createHash, createPublicKey, sign, verify } from "node:crypto";
import { getEnvironmentData } from "node:worker_threads";
import { execute, feeFor, debit } from "./vm.mjs";
export const V7 = getEnvironmentData("qbx-devnet") === 7;
// Fail closed on a typo. Never infer consensus rules from a remote node or a file.
export const PROFILE = process.env.QBX_PROFILE ?? "standard";
const rules = {
  standard: { tag: "",  spacing: 600, future: 120, limit: 32 },
  capacity: { tag: "c", spacing: 600, future: 120, limit: 64 },
  rapid:    { tag: "r", spacing: 30,  future: 6,   limit: 64 },
  velocity: { tag: "v", spacing: 10,  future: 2,   limit: 64 },
};
check(Object.hasOwn(rules, PROFILE), "Unknown QBX_PROFILE / 未知的 QBX_PROFILE");
const { tag, spacing, future, limit } = rules[PROFILE];
export const CHAIN =
    (V7 ? "QBX-devnet-v7" : "QBX-devnet-v6") + (tag ? "-" + PROFILE : ""),
  VERSION = 1,
  UNIT = 100000000,
  CAP = 21000000 * UNIT,
  PERIOD = 210000;
export const MAX_TX = limit,
  MAX_POOL = 256,
  MAX_BLOCK = (limit === 64 ? 960 : 480) * 1024,
  WINDOW = 16,
  SPACING = spacing,
  FUTURE = future;
export const clock = () => Math.floor(Date.now() / 1000);
export const encode = (x) => Buffer.from(JSON.stringify(x));
export const sha = (x) => createHash("sha3-256").update(x).digest("hex");
export const hash512 = (x) => createHash("sha3-512").update(x).digest("hex");
export const SPKI = Buffer.from(
  "30820a32300b060960864801650304031303820a2100",
  "hex",
);
export function check(value, why) {
  if (!value) throw new Error(why);
}
export const nat = (n) => Number.isSafeInteger(n) && n >= 0;
export const hex = (s, n) =>
  typeof s === "string" && s.length === n && /^[a-f0-9]+$/.test(s);
// The network tag and checksum are for human input only. Ledger bytes stay unchanged.
export function checkedAddress(raw) {
  check(hex(raw, 64), "Invalid address / 地址无效");
  const sum = sha(encode([CHAIN, "address-check", raw])).slice(0, 8);
  return (V7 ? "qbx7" : "qbx6") + tag + ":" + raw + ":" + sum;
}
export function readAddress(input) {
  check(typeof input === "string", "Invalid address / 地址无效");
  const value = input.trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(value)) return value;
  const match = /^qbx[67][crv]?:([0-9a-f]{64}):[0-9a-f]{8}$/.exec(value);
  check(
    match && value === checkedAddress(match[1]),
    value.includes(":")
      ? "Address checksum or network mismatch / 地址校验码或网络不匹配"
      : "Invalid address / 地址无效",
  );
  return match[1];
}
export function fields(obj, keys) {
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === keys.length &&
      keys.every((k) => Object.hasOwn(obj, k)),
    "schema",
  );
}
export function parseAmount(s) {
  const m = /^(0|[1-9][0-9]{0,7})(?:\.([0-9]{1,8}))?$/.exec(s);
  check(m, "amount");
  const v = Number(m[1]) * UNIT + Number((m[2] || "").padEnd(8, "0"));
  check(v > 0 && v <= CAP, "amount");
  return v;
}
export function subsidy(h) {
  check(nat(h) && h > 0, "height");
  return Math.floor(
    (50 * UNIT) / 2 ** Math.min(40, Math.floor((h - 1) / PERIOD)),
  );
}
export const GENESIS = Object.freeze({
  id: hash512(
    encode([
      CHAIN,
      "genesis",
      1,
      CAP,
      PERIOD,
      50 * UNIT,
      WINDOW,
      SPACING,
      FUTURE,
      12,
      10,
      16,
      MAX_TX,
      MAX_BLOCK,
      "ML-DSA-87",
      "SHA3-512",
      ...(V7 ? ["QBX-VM1", "fees-1"] : []),
    ]),
  ),
  height: 0,
  time: 0,
  next: 12,
  bits: 12,
  work: 0,
  supply: 0,
  windowStart: 0,
});
export const pubkey = (key) => {
  const obj = key.type === "public" ? key : createPublicKey(key);
  check(obj.asymmetricKeyType === "ml-dsa-87", "key type");
  const der = obj.export({ format: "der", type: "spki" });
  check(
    der.length === SPKI.length + 2592 &&
      der.subarray(0, SPKI.length).equals(SPKI),
    "public encoding",
  );
  return der.subarray(SPKI.length).toString("hex");
};
export const addr = (pub) => sha(encode([CHAIN, "address", pub]));
export const payload = (t) =>
  V7
    ? [CHAIN, "action", t.pub, t.action, t.fee, t.nonce]
    : [CHAIN, "payment", t.pub, t.to, t.amount, t.nonce];
// Hash the identical UTF-8 bytes directly, without allocating a second
// transaction-sized Buffer for each ID calculation.
export const txid = (t) => sha(JSON.stringify([...payload(t), t.sig]));
export function actionTx(key, action, nonce) {
  check(V7, "Core 0.7 required");
  const t = {
    chain: CHAIN,
    pub: pubkey(key),
    action,
    fee: feeFor(action),
    nonce,
  };
  t.sig = sign(null, encode(payload(t)), key).toString("hex");
  verifyTx(t);
  return t;
}
export const cost = (t) => (V7 ? debit(t) : t.amount);
export function payment(key, to, amount, nonce) {
  if (V7) return actionTx(key, ["pay", to, amount], nonce);
  const t = { chain: CHAIN, pub: pubkey(key), to, amount, nonce };
  t.sig = sign(null, encode(payload(t)), key).toString("hex");
  verifyTx(t);
  return t;
}
// Each writer may reuse eight public key imports. Never cache a signature,
// transaction, validation result or caller-owned object. All other paths
// (including block validation and audit) use verifyTx with fresh imports.
export class QueueVerifier {
  #keys = new Map();
  get size() { return this.#keys.size; }
  verify(t) { return checkedTx(t, this.#keys); }
}
export function verifyTx(t) {
  return checkedTx(t);
}
function checkedTx(t, keys) {
  fields(
    t,
    V7
      ? ["chain", "pub", "action", "fee", "nonce", "sig"]
      : ["chain", "pub", "to", "nonce", "amount", "sig"],
  );
  const pub = t.pub;
  check(
    t.chain === CHAIN &&
      hex(pub, 5184) &&
      (V7 || hex(t.to, 64)) &&
      hex(t.sig, 9254),
    "transaction format",
  );
  check(
    nat(t.nonce) &&
      (V7
        ? t.fee === feeFor(t.action) && cost(t) <= CAP
        : nat(t.amount) && t.amount > 0 && t.amount <= CAP),
    "quantity",
  );
  const cached = keys?.get(pub);
  const from = cached?.from ?? addr(pub);
  check(
    V7 ? t.action[0] !== "pay" || from !== t.action[1] : from !== t.to,
    "same address",
  );
  const key = cached?.key ?? createPublicKey({
    type: "spki",
    format: "der",
    key: Buffer.concat([SPKI, Buffer.from(pub, "hex")]),
  });
  check(
    verify(null, encode(payload(t)), key, Buffer.from(t.sig, "hex")),
    "signature",
  );
  if (keys && !cached) {
    if (keys.size >= 8) keys.delete(keys.keys().next().value);
    // Detach any sliced string from the input frame.
    keys.set(Buffer.from(pub, "hex").toString("hex"), { key, from });
  }
  return from;
}
export function merkle(txs) {
  if (!txs.length) return sha(encode([CHAIN, "empty"]));
  let layer = txs.map((t) => sha(encode([CHAIN, "leaf", txid(t)])));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2)
      next.push(
        sha(encode([CHAIN, "node", layer[i], layer[i + 1] ?? layer[i]])),
      );
    layer = next;
  }
  return layer[0];
}
function prefix(b) {
  return (
    JSON.stringify([
      CHAIN,
      "block",
      b.height,
      b.prev,
      b.time,
      b.bits,
      b.miner,
      b.txs.length,
      b.root,
    ]).slice(0, -1) + ","
  );
}
export const blockId = (b) => hash512(prefix(b) + b.nonce + "]");
export const proof = (id, bits) =>
  parseInt(id.slice(0, 4), 16) < 2 ** (16 - bits);
export function build(parent, miner, txs = [], when = clock()) {
  check(hex(miner, 64) && txs.length <= MAX_TX, "template");
  const b = {
    chain: CHAIN,
    prev: parent.id,
    height: parent.height + 1,
    time: Math.max(parent.time + 1, when),
    bits: parent.next,
    miner,
    root: merkle(txs),
    txs,
    nonce: 0,
  };
  check(b.time <= clock() + FUTURE, "wait for clock");
  check(nat(b.bits) && b.bits >= 10 && b.bits <= 16, "test difficulty");
  const p = prefix(b);
  while (!proof(hash512(p + b.nonce + "]"), b.bits)) {
    b.nonce++;
    check(b.nonce < 10000000, "proof budget exhausted");
  }
  return b;
}
export function header(b, parent, at = clock()) {
  fields(b, [
    "chain",
    "prev",
    "height",
    "time",
    "bits",
    "miner",
    "root",
    "txs",
    "nonce",
  ]);
  check(
    b.chain === CHAIN &&
      b.prev === parent.id &&
      b.height === parent.height + 1 &&
      nat(b.height),
    "link",
  );
  check(
    nat(b.time) && b.time > parent.time && b.time <= at + FUTURE,
    "timestamp",
  );
  check(
    b.bits === parent.next &&
      nat(b.nonce) &&
      hex(b.miner, 64) &&
      hex(b.root, 64),
    "header",
  );
  check(
    Array.isArray(b.txs) &&
      b.txs.length <= MAX_TX &&
      encode(b).length <= MAX_BLOCK,
    "block limit",
  );
  const id = blockId(b);
  check(proof(id, b.bits), "proof");
  check(merkle(b.txs) === b.root, "merkle root");
  const windowStart =
    (b.height - 1) % WINDOW === 0 ? b.time : parent.windowStart;
  let next = b.bits;
  if (b.height % WINDOW === 0) {
    const dt = b.time - windowStart,
      target = SPACING * (WINDOW - 1);
    next = Math.min(
      16,
      Math.max(10, b.bits + (dt < target / 2 ? 1 : dt > target * 2 ? -1 : 0)),
    );
  }
  const work = parent.work + 2 ** b.bits,
    supply = parent.supply + subsidy(b.height);
  check(nat(work) && supply <= CAP, "supply or work limit");
  return {
    id,
    height: b.height,
    time: b.time,
    bits: b.bits,
    next,
    work,
    supply,
    windowStart,
  };
}
// Every action writes into a private overlay. Reverted calls cannot leak partial writes.
// The ledger can reuse an internally verified pending ID during speculative
// replay. Consensus transition() always verifies the full signed transaction.
export function actionDelta(t, from, height, read, id = txid(t)) {
  const touched = new Map();
  execute(t, from, id, height, (a) => {
    if (!touched.has(a)) touched.set(a, { ...read(a) });
    return touched.get(a);
  });
  return touched;
}
export function transition(b, read) {
  const delta = new Map();
  function item(a) {
    if (!delta.has(a)) {
      const before = read(a);
      delta.set(a, { a, before, after: { ...before } });
    }
    return delta.get(a).after;
  }
  let fees = 0;
  for (const t of b.txs) {
    if (V7) {
      execute(t, verifyTx(t), txid(t), b.height, item);
      fees += t.fee;
      continue;
    }
    const sender = item(verifyTx(t));
    check(sender.nonce === t.nonce, "nonce");
    check(sender.balance >= t.amount, "balance");
    sender.balance -= t.amount;
    sender.nonce++;
    item(t.to).balance += t.amount;
  }
  item(b.miner).balance += subsidy(b.height) + fees;
  return [...delta.values()];
}
export const better = (a, b) =>
  a.work > b.work || (a.work === b.work && a.id < b.id);
export const empty = () => ({ balance: 0, nonce: 0 });
