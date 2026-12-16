// Independent, read-only browser implementation of the QBX devnet 6 formats.
// No RPC, wallet functions, filesystem or signing operations.
import { sha3_256, sha3_512 } from "@noble/hashes/sha3.js";
import {
  bytesToHex as hex,
  hexToBytes as bin,
  utf8ToBytes as bytes,
} from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { readReport } from "./station.mjs";

const CHAIN = "QBX-devnet-v6",
  UNIT = 100000000,
  CAP = 21000000 * UNIT;
const encode = (arr) => bytes(JSON.stringify(arr));
const hash = (arr) => hex(sha3_256(encode(arr)));
const long = (arr) => hex(sha3_512(encode(arr)));
export const ANCHOR = long([
  CHAIN,
  "genesis",
  1,
  CAP,
  210000,
  50 * UNIT,
  16,
  600,
  120,
  12,
  10,
  16,
  32,
  480 * 1024,
  "ML-DSA-87",
  "SHA3-512",
]);
export const MAX_VIEW = 128 * 1024,
  MAX_HISTORY = 48 * 1024 * 1024;
const nat = (v) => Number.isSafeInteger(v) && v >= 0;
const valid = (s, n = 64) =>
  typeof s === "string" && s.length === n && /^[a-f0-9]+$/.test(s);
function ensure(ok, why = "format") {
  if (!ok) throw Error(why);
}
function fields(x, names) {
  ensure(
    x &&
      typeof x === "object" &&
      !Array.isArray(x) &&
      Object.keys(x).sort().join(" ") === names,
  );
}
export function displayCoreAddress(raw) {
  ensure(valid(raw));
  return "qbx6:" + raw + ":" + hash([CHAIN, "address-check", raw]).slice(0, 8);
}
export function coreAddress(text) {
  const input = text.trim().toLowerCase();
  if (valid(input)) return input;
  const raw = input.split(":")[1];
  return valid(raw) && displayCoreAddress(raw) === input ? raw : null;
}
export function tree(ids) {
  if (!ids.length) return hash([CHAIN, "empty"]);
  let layer = ids.map((id) => hash([CHAIN, "leaf", id]));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2)
      next.push(hash([CHAIN, "node", layer[i], layer[i + 1] ?? layer[i]]));
    layer = next;
  }
  return layer[0];
}
function inspectHeader(b, ids, at) {
  ensure(
    nat(b.height) &&
      b.height > 0 &&
      nat(b.time) &&
      b.time > 0 &&
      b.time <= at + 120 &&
      nat(b.bits) &&
      b.bits >= 10 &&
      b.bits <= 16 &&
      nat(b.nonce),
  );
  ensure(valid(b.prev, 128) && valid(b.miner) && valid(b.root));
  ensure(
    Array.isArray(ids) && ids.length <= 32 && ids.every((id) => valid(id)),
  );
  ensure(tree(ids) === b.root, "root");
  const id = long([
    CHAIN,
    "block",
    b.height,
    b.prev,
    b.time,
    b.bits,
    b.miner,
    ids.length,
    b.root,
    b.nonce,
  ]);
  ensure(parseInt(id.slice(0, 4), 16) < 2 ** (16 - b.bits), "proof");
  return id;
}
export function readCoreView(value, liveAt = null) {
  ensure(typeof value === "string" && value.length <= MAX_VIEW);
  const x = JSON.parse(value);
  fields(x, "blocks format pending report");
  ensure(x.format === "QBX-explorer-1");
  const report = readReport(JSON.stringify(x.report));
  const { blocks, pending } = x,
    base = report.nodes[0];
  ensure(
    base.online &&
      Array.isArray(blocks) &&
      blocks.length === Math.min(base.height, 16),
  );
  ensure(Array.isArray(pending) && pending.length === base.pending);
  if (liveAt !== null)
    ensure(
      nat(liveAt) && report.at <= liveAt + 3 && liveAt - report.at <= 20,
      "stale",
    );
  let expected = base.hash;
  const seen = new Set(),
    confirmed = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    fields(b, "bits hash height ids miner nonce prev root time");
    ensure(b.height === base.height - i && b.hash === expected, "link");
    ensure(inspectHeader(b, b.ids, report.at) === b.hash, "proof");
    if (i) {
      const newer = blocks[i - 1];
      ensure(b.time < newer.time, "time");
      if (b.height % 16 !== 0) ensure(newer.bits === b.bits, "difficulty");
      else ensure(Math.abs(newer.bits - b.bits) <= 1, "difficulty");
    }
    if (b.height <= 16) ensure(b.bits === 12, "difficulty");
    for (const id of b.ids) {
      ensure(!seen.has(id), "duplicate");
      seen.add(id);
      confirmed.push({ id, height: b.height, confirmations: i + 1 });
    }
    expected = b.prev;
  }
  if (base.height <= 16) ensure(expected === ANCHOR, "genesis");
  for (const p of pending) {
    fields(p, "id seen");
    ensure(
      valid(p.id) &&
        nat(p.seen) &&
        p.seen >= 1 &&
        p.seen <= report.online &&
        !seen.has(p.id),
      "queue",
    );
    seen.add(p.id);
  }
  return { report, base, blocks, confirmed, pending, raw: x };
}
function signedTransfer(tx, accounts) {
  fields(tx, "amount chain nonce pub sig to");
  ensure(
    tx.chain === CHAIN &&
      valid(tx.pub, 5184) &&
      valid(tx.sig, 9254) &&
      valid(tx.to) &&
      nat(tx.nonce) &&
      nat(tx.amount) &&
      tx.amount > 0 &&
      tx.amount <= CAP,
    "payment",
  );
  const sender = hash([CHAIN, "address", tx.pub]),
    from = accounts.get(sender);
  ensure(
    sender !== tx.to &&
      from &&
      from.balance >= tx.amount &&
      from.nonce === tx.nonce,
    "balance",
  );
  const msg = [CHAIN, "payment", tx.pub, tx.to, tx.amount, tx.nonce];
  ensure(ml_dsa87.verify(bin(tx.sig), encode(msg), bin(tx.pub)), "signature");
  from.balance -= tx.amount;
  from.nonce++;
  credit(accounts, tx.to, tx.amount);
  return hash([...msg, tx.sig]);
}
function credit(accounts, address, value) {
  if (!accounts.has(address)) accounts.set(address, { balance: 0, nonce: 0 });
  ensure(accounts.size <= 65536, "limit");
  accounts.get(address).balance += value;
}

// Parse a bounded JSONL stream and retain only the account state and proof summary.
export async function replayCore(
  file,
  { signal, onProgress, at = Math.floor(Date.now() / 1000) } = {},
) {
  ensure(file.size > 0 && file.size <= MAX_HISTORY, "limit");
  let meta,
    prev = ANCHOR,
    bits = 12,
    time = 0,
    height = 0,
    work = 0,
    transactions = 0,
    supply = 0,
    windowStart = 0;
  const accounts = new Map();
  function line(text) {
    ensure(
      text.length <= 480 * 1024 &&
        text.length > 0 &&
        /^[\x20-\x7e]+$/.test(text),
      "limit",
    );
    const obj = JSON.parse(text);
    ensure(JSON.stringify(obj) === text, "format");
    if (!meta) {
      fields(obj, "genesis hash height network");
      ensure(
        obj.genesis === ANCHOR &&
          obj.network === CHAIN &&
          valid(obj.hash, 128) &&
          nat(obj.height) &&
          obj.height <= 100000,
        "genesis",
      );
      meta = obj;
      return;
    }
    const b = obj;
    fields(b, "bits chain height miner nonce prev root time txs");
    ensure(
      b.chain === CHAIN &&
        b.prev === prev &&
        b.height === height + 1 &&
        b.height <= meta.height,
      "link",
    );
    ensure(b.bits === bits && b.time > time, "difficulty");
    ensure(Array.isArray(b.txs) && b.txs.length <= 32, "limit");
    const ids = b.txs.map((tx) => signedTransfer(tx, accounts));
    prev = inspectHeader(b, ids, at);
    height++;
    transactions += ids.length;
    work += 2 ** bits;
    time = b.time;
    if (height % 16 === 1) windowStart = time;
    if (height % 16 === 0) {
      const span = time - windowStart;
      bits = Math.min(
        16,
        Math.max(10, bits + (span < 4500 ? 1 : span > 18000 ? -1 : 0)),
      );
    }
    const reward = Math.floor(
      (50 * UNIT) / 2 ** Math.min(40, Math.floor((height - 1) / 210000)),
    );
    supply += reward;
    credit(accounts, b.miner, reward);
    ensure(supply <= CAP && nat(work), "supply");
  }
  let tail = "",
    tick = performance.now();
  const cancel = () => {
    if (signal?.aborted) throw Error("cancelled");
  };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let offset = 0; offset < file.size; offset += 65536) {
    cancel();
    const chunk = await file.slice(offset, offset + 65536).arrayBuffer();
    cancel();
    const lines = (tail + decoder.decode(chunk, { stream: true })).split("\n");
    tail = lines.pop();
    ensure(tail.length <= 480 * 1024, "limit");
    for (const item of lines) {
      cancel();
      line(item);
      if (performance.now() - tick > 24) {
        onProgress?.(height, meta.height);
        await new Promise((resolve) => setTimeout(resolve, 0));
        tick = performance.now();
      }
    }
  }
  cancel();
  ensure(
    !tail &&
      !decoder.decode() &&
      meta &&
      height === meta.height &&
      prev === meta.hash,
    "incomplete",
  );
  let total = 0;
  for (const value of accounts.values()) total += value.balance;
  ensure(total === supply, "supply");
  onProgress?.(height, height);
  return { height, hash: prev, work, transactions, supply, accounts };
}
