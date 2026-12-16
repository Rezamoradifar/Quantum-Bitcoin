// Matches the Core 0.7 Standard wallet file and canonical payload.
import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";
import { sha3_256 } from "@noble/hashes/sha3.js";
import {
  bytesToHex as hex,
  hexToBytes as bin,
  utf8ToBytes as bytes,
  concatBytes,
} from "@noble/hashes/utils.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { feeFor } from "../lab/vm.mjs";
export const chain = "QBX-devnet-v7";
const digest = (a) => hex(sha3_256(bytes(JSON.stringify(a))));
const prefix = "3034020100300b060960864801650304031304228020";
const address = (pub) => digest([chain, "address", hex(pub)]);
const isHex = (s, n) =>
  typeof s === "string" && s.length === n && /^[a-f0-9]+$/.test(s);
export function checked(raw) {
  if (!isHex(raw, 64)) throw Error("address");
  return (
    "qbx7:" + raw + ":" + digest([chain, "address-check", raw]).slice(0, 8)
  );
}
export function raw(s) {
  if (typeof s !== "string" || s.length !== 78 || checked(s.slice(5, 69)) !== s)
    throw Error("address");
  return s.slice(5, 69);
}
export function inspect(v) {
  if (
    !v ||
    v.network !== chain ||
    v.v !== 1 ||
    !isHex(v.address, 64) ||
    !isHex(v.salt, 32) ||
    !isHex(v.iv, 24) ||
    !isHex(v.box, 108) ||
    !isHex(v.tag, 32) ||
    Object.keys(v).sort().join() !== "address,box,iv,network,salt,tag,v"
  )
    throw Error("file");
  return v;
}
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
async function key(pass, salt) {
  if (typeof pass !== "string" || pass.trim().length < 12 || pass.length > 256)
    throw Error("length");
  const k = await scryptAsync(pass.normalize("NFC"), salt, {
    N: 32768,
    r: 8,
    p: 1,
    dkLen: 32,
    maxmem: 67108864,
  });
  try {
    return await crypto.subtle.importKey("raw", k, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } finally {
    k.fill(0);
  }
}
function options(iv, a) {
  return {
    name: "AES-GCM",
    iv,
    additionalData: bytes(JSON.stringify([chain, 1, a])),
  };
}
export async function create(pass) {
  const seed = random(32),
    salt = random(16),
    iv = random(12),
    der = concatBytes(bin(prefix), seed);
  try {
    const pair = dsa.keygen(seed);
    pair.secretKey.fill(0);
    const a = address(pair.publicKey);
    const buffer = new Uint8Array(
      await crypto.subtle.encrypt(options(iv, a), await key(pass, salt), der),
    );
    return inspect({
      v: 1,
      network: chain,
      address: a,
      salt: hex(salt),
      iv: hex(iv),
      box: hex(buffer.slice(0, -16)),
      tag: hex(buffer.slice(-16)),
    });
  } finally {
    der.fill(0);
    seed.fill(0);
  }
}
async function withSecret(v, pass, fn) {
  inspect(v);
  const k = await key(pass, bin(v.salt));
  let der, keys;
  try {
    der = new Uint8Array(
      await crypto.subtle.decrypt(
        options(bin(v.iv), v.address),
        k,
        bin(v.box + v.tag),
      ),
    );
    if (hex(der.subarray(0, 22)) !== prefix) throw Error("file");
    keys = dsa.keygen(der.subarray(22));
    if (address(keys.publicKey) !== v.address) throw Error("file");
    return fn(keys);
  } catch {
    throw Error("unlock");
  } finally {
    keys?.secretKey.fill(0);
    der?.fill(0);
  }
}
export const validate = (v, pass) => withSecret(v, pass, () => true);
export function quote(from, to, value) {
  if (from === to) throw Error("same");
  raw(from);
  const recipient = raw(to);
  const m = /^(0|[1-9]\d{0,7})(?:\.(\d{1,8}))?$/.exec(value);
  if (!m) throw Error("amount");
  const amount = Number(m[1]) * 1e8 + Number((m[2] || "").padEnd(8, "0"));
  if (amount < 1 || amount > 21000000e8) throw Error("amount");
  const action = ["pay", recipient, amount],
    fee = feeFor(action);
  return { action, fee, amount, total: amount + fee, to };
}
export async function sign(v, pass, review) {
  const { action, fee, nonce } = review;
  if (
    !Number.isSafeInteger(nonce) ||
    nonce < 0 ||
    action[0] !== "pay" ||
    fee !== feeFor(action) ||
    checked(action[1]) !== review.to ||
    action[2] !== review.amount ||
    review.from !== checked(v.address)
  )
    throw Error("fields");
  return withSecret(v, pass, ({ publicKey, secretKey }) => {
    const pub = hex(publicKey),
      payload = [chain, "action", pub, action, fee, nonce],
      msg = bytes(JSON.stringify(payload));
    const signature = dsa.sign(msg, secretKey);
    if (!dsa.verify(signature, msg, publicKey)) throw Error("signature");
    const sig = hex(signature);
    return {
      tx: { chain, pub, action, fee, nonce, sig },
      id: digest([...payload, sig]),
    };
  });
}
