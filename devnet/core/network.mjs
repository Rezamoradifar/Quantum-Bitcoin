import { sha3_256, sha3_512 } from "@noble/hashes/sha3.js";
import {
  bytesToHex as hex,
  hexToBytes as bin,
  utf8ToBytes as bytes,
} from "@noble/hashes/utils.js";
import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";
export const NETWORK = "QBX-testnet-v5",
  UNIT = 100000000,
  CAP = 21000000 * UNIT,
  PERIOD = 210000;
export const ZERO = "0".repeat(128),
  INITIAL_BITS = 12,
  WINDOW = 16,
  TARGET = 600;
export const now = () => Math.floor(Date.now() / 1000);
export const validAddress = (a) =>
  typeof a === "string" && /^[a-f0-9]{64}$/.test(a);
// The network tag and checksum are for human input only. Ledger bytes stay unchanged.
export function checkedAddress(raw) {
  requireRule(validAddress(raw), "Invalid address");
  const sum = hex(
    sha3_256(bytes(JSON.stringify([NETWORK, "address-check", raw]))),
  ).slice(0, 8);
  return "qbx5:" + raw + ":" + sum;
}
export function readAddress(input) {
  requireRule(typeof input === "string", "Invalid address");
  const value = input.trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(value)) return value;
  const match = /^qbx5:([0-9a-f]{64}):[0-9a-f]{8}$/.exec(value);
  requireRule(
    match && value === checkedAddress(match[1]),
    value.includes(":")
      ? "Address checksum or network mismatch"
      : "Invalid address",
  );
  return match[1];
}
export const address = (pub) => hex(sha3_256(pub));
export function requireRule(ok, msg) {
  if (!ok) throw new Error(msg);
}
function fields(obj, list) {
  requireRule(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).sort().join(",") === list,
    "Invalid schema",
  );
}
const integer = (n) => Number.isSafeInteger(n) && n >= 0;
export function units(s) {
  const m = /^(0|[1-9][0-9]{0,7})(?:\.([0-9]{1,8}))?$/.exec(String(s).trim());
  requireRule(m, "Invalid amount");
  const n = Number(m[1]) * UNIT + Number((m[2] || "").padEnd(8, "0"));
  requireRule(n > 0 && n <= CAP, "Invalid amount");
  return n;
}
export function format(n) {
  requireRule(integer(n), "Invalid units");
  const dec = String(n % UNIT)
    .padStart(8, "0")
    .replace(/0+$/, "");
  return Math.floor(n / UNIT) + (dec ? "." + dec : "");
}
export function reward(h) {
  requireRule(integer(h) && h > 0, "Invalid height");
  return Math.floor(
    (50 * UNIT) / 2 ** Math.min(40, Math.floor((h - 1) / PERIOD)),
  );
}
export function nextBits(h, last, firstTime) {
  if (!h) return INITIAL_BITS;
  if (h % WINDOW !== 0) return last.bits;
  const span = last.time - firstTime,
    target = (WINDOW - 1) * TARGET;
  return Math.min(
    16,
    Math.max(
      10,
      last.bits + (span < target / 2 ? 1 : span > target * 2 ? -1 : 0),
    ),
  );
}
// A positional encoding of strictly checked primitives makes the wire format unambiguous.
export const message = (t) =>
  bytes(JSON.stringify([NETWORK, "transfer", t.pub, t.to, t.amount, t.nonce]));
export const txid = (t) =>
  hex(
    sha3_256(
      bytes(
        JSON.stringify([NETWORK, "tx", t.pub, t.to, t.amount, t.nonce, t.sig]),
      ),
    ),
  );
export const blank = () => ({ balance: 0, nonce: 0 });
export function checkTransfer(t, account) {
  fields(t, "amount,chain,nonce,pub,sig,to");
  requireRule(
    t.chain === NETWORK &&
      typeof t.pub === "string" &&
      /^[a-f0-9]{5184}$/.test(t.pub) &&
      typeof t.sig === "string" &&
      /^[a-f0-9]{9254}$/.test(t.sig) &&
      validAddress(t.to),
    "Invalid transfer",
  );
  const pub = bin(t.pub),
    from = address(pub);
  requireRule(t.to !== from, "Self transfer");
  requireRule(
    integer(t.amount) && t.amount > 0 && t.amount <= CAP,
    "Invalid amount",
  );
  requireRule(integer(t.nonce) && t.nonce === account.nonce, "Wrong nonce");
  requireRule(account.balance >= t.amount, "Insufficient balance");
  requireRule(dsa.verify(bin(t.sig), message(t), pub), "Invalid signature");
  return from;
}
export const genesis = () => ({
  height: 0,
  hash: ZERO,
  time: 0,
  supply: 0,
  work: 0,
  bits: INITIAL_BITS,
  next: INITIAL_BITS,
});
export function template(tip, miner, tx = null) {
  requireRule(validAddress(miner), "Invalid address");
  return {
    chain: NETWORK,
    height: tip.height + 1,
    prev: tip.hash,
    time: Math.max(now(), tip.time + 1),
    bits: tip.next,
    miner,
    tx,
    nonce: 0,
  };
}
export function hasher(b) {
  const p =
    JSON.stringify([
      NETWORK,
      "header",
      b.height,
      b.prev,
      b.time,
      b.bits,
      b.miner,
      b.tx ? txid(b.tx) : null,
    ]).slice(0, -1) + ",";
  return (nonce) => sha3_512(bytes(p + nonce + "]"));
}
export const meets = (digest, bits) =>
  (digest[0] * 256 + digest[1]) >>> (16 - bits) === 0;
export const blockId = (b) => hex(hasher(b)(b.nonce));
export async function mine(b, active = () => true) {
  const hash = hasher(b);
  for (let n = 0; n < 10000000; n++) {
    if (n % 512 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      requireRule(active(), "Mining stopped");
    }
    if (meets(hash(n), b.bits)) return { ...b, nonce: n };
  }
  throw new Error("Try again");
}
export function parties(b) {
  const people = new Set([b.miner]);
  if (b.tx) {
    requireRule(
      typeof b.tx.pub === "string" &&
        /^[a-f0-9]{5184}$/.test(b.tx.pub) &&
        validAddress(b.tx.to),
      "Invalid transfer",
    );
    people.add(address(bin(b.tx.pub)));
    people.add(b.tx.to);
  }
  for (const a of people) requireRule(validAddress(a), "Invalid address");
  return [...people];
}
// Only affected accounts are returned, without mutating caller state.
export function apply(b, tip, accounts, clock = now()) {
  fields(b, "bits,chain,height,miner,nonce,prev,time,tx");
  requireRule(
    b.chain === NETWORK && b.height === tip.height + 1 && b.prev === tip.hash,
    "Stale block",
  );
  requireRule(
    integer(b.height) && integer(b.nonce) && b.bits === tip.next,
    "Invalid difficulty",
  );
  requireRule(
    integer(b.time) && b.time > tip.time && b.time <= clock + 120,
    "Invalid timestamp",
  );
  requireRule(b.tx === null || typeof b.tx === "object", "Invalid transfer");
  const changed = new Map(
    parties(b).map((a) => [a, { ...(accounts.get(a) ?? blank()) }]),
  );
  const proof = hasher(b)(b.nonce);
  requireRule(meets(proof, b.bits), "Invalid proof");
  let sender = null;
  if (b.tx) {
    const t = b.tx;
    sender = address(bin(t.pub));
    const a = changed.get(sender);
    checkTransfer(t, a);
    a.balance -= t.amount;
    a.nonce++;
    changed.get(t.to).balance += t.amount;
  }
  const subsidy = reward(b.height),
    supply = tip.supply + subsidy,
    work = tip.work + 2 ** b.bits;
  requireRule(integer(work) && supply <= CAP, "Limit exceeded");
  changed.get(b.miner).balance += subsidy;
  const head = {
    height: b.height,
    hash: hex(proof),
    time: b.time,
    bits: b.bits,
    supply,
    work,
  };
  return { head, changed, sender, id: b.tx ? txid(b.tx) : null };
}
export function replay(blocks) {
  requireRule(Array.isArray(blocks), "Invalid chain");
  let tip = genesis();
  const accounts = new Map();
  for (const b of blocks) {
    const { head, changed } = apply(b, tip, accounts);
    for (const [a, s] of changed) accounts.set(a, s);
    tip = {
      ...head,
      next: nextBits(head.height, head, blocks[head.height - WINDOW]?.time),
    };
  }
  return { tip, accounts };
}
export const addressFromHex = (pub) => address(bin(pub));
