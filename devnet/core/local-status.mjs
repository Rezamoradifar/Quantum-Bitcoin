/** Unsigned, offline Core 0.7 telemetry only. No account data, RPC or chain changes. */
import { sha3_512 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export const STATUS_LIMIT = 4096;
const profiles = {
  standard: [32, 600, 120],
  capacity: [64, 600, 120],
  rapid: [64, 30, 6],
  velocity: [64, 10, 2],
};
const uint = (x) => Number.isSafeInteger(x) && x >= 0;
const exact = (obj, keys) => obj && typeof obj === "object" &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
function check(ok) {
  if (!ok) throw Error("invalid_status");
}

function issued(height) {
  let total = 0;
  for (let reward = 5000000000; height > 0 && reward; reward = Math.floor(reward / 2)) {
    total += reward * Math.min(height, 210000);
    height -= 210000;
  }
  return total;
}
function genesis(s, spacing, future) {
  return bytesToHex(sha3_512(utf8ToBytes(JSON.stringify([
    s.network, "genesis", 1, 2100000000000000, 210000, 5000000000, 16, spacing,
    future, 12, 10, 16, s.maxTx, s.maxTx === 32 ? 491520 : 983040,
    "ML-DSA-87", "SHA3-512", "QBX-VM1", "fees-1",
  ]))));
}

// Both dashboard export and direct /v1/status emit compact JSON. This check also
// excludes duplicate keys and numeric forms that round during JSON parsing.
export function readLocalStatus(text, now = Math.floor(Date.now()/1000)) {
  check(uint(now) && typeof text === "string" && text.length <= STATUS_LIMIT);
  const data = JSON.parse(text);
  check(text.trim() === JSON.stringify(data));
  let captured = null, s = data;
  if (data?.format === "QBX-status-1") {
    check(exact(data, ["format", "captured", "status"]));
    captured = data.captured;
    check(uint(captured) && captured > 0 && captured <= now + 3);
    s = data.status;
  }
  check(exact(s, ["network","node","uptime","pending","peers","profile","transport","maxTx","maxPool","head","resources"]));
  check(typeof s.profile === "string" && Object.hasOwn(profiles, s.profile));
  const [maxTx, spacing, future] = profiles[s.profile];
  check(s.network === "QBX-devnet-v7" + (s.profile === "standard" ? "" : "-" + s.profile));
  check(typeof s.node === "string" && /^node[1-9][0-9]?$/.test(s.node));
  check(["standard","hybrid"].includes(s.transport) && s.maxTx === maxTx && s.maxPool === 256);
  check(uint(s.peers) && s.peers <= 15 && uint(s.uptime) && uint(s.pending) && s.pending <= s.maxPool);
  check(exact(s.resources, ["rss","peakKiB","ledgerBytes"]) && Object.values(s.resources).every(uint));
  const h = s.head;
  check(exact(h, ["id","height","time","bits","next","work","supply"]));
  check(typeof h.id === "string" && /^[0-9a-f]{128}$/.test(h.id));
  check([h.height,h.time,h.bits,h.next,h.work,h.supply].every(uint));
  check(h.supply === issued(h.height));
  if (h.height === 0) {
    check(h.id === genesis(s,spacing,future) && !h.time && !h.work && h.bits === 12 && h.next === 12);
  } else {
    check(h.time >= h.height && h.time <= (captured ?? now) + future);
    check(h.bits >= 10 && h.bits <= 16 && h.next >= 10 && h.next <= 16);
    check(Math.abs(h.next-h.bits) <= (h.height % 16 === 0 ? 1 : 0));
    check(parseInt(h.id.slice(0,4),16) < 2 ** (16-h.bits));
    check(h.work >= h.height*1024 && h.work <= h.height*65536 && h.work % 1024 === 0);
    if (h.height <= 16) check(h.bits === 12 && h.work === h.height*4096);
  }
  return {captured, status: s};
}

export async function readLocalReports(files, now = Math.floor(Date.now()/1000)) {
  check(files.length > 0 && files.length <= 16);
  check(files.every(f => uint(f.size) && f.size > 0 && f.size <= STATUS_LIMIT));
  const rows = await Promise.all(files.map(async file => readLocalStatus(await file.text(), now)));
  check(new Set(rows.map(r => r.status.node)).size === rows.length);
  check(rows.every(r => r.status.network === rows[0].status.network));
  return rows.sort((a,b) => Number(a.status.node.slice(4)) - Number(b.status.node.slice(4)));
}

export function tipComparison(rows, now) {
  if (rows.length === 1) return "single";
  if (rows.some(r => !r.captured || r.captured > now || now-r.captured > 300)) return "undated-or-old";
  const heads = rows.map(r => r.status.head);
  if (heads.some(h => h.height !== heads[0].height)) return "different-heights";
  return heads.every(h => h.id === heads[0].id) ? "same-tip" : "different-tips";
}
