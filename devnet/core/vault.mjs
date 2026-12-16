import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";
import {
  bytesToHex as hex,
  hexToBytes as bin,
  utf8ToBytes as bytes,
} from "@noble/hashes/utils.js";
import {
  address,
  NETWORK,
  requireRule,
  message,
  validAddress,
} from "./network.mjs";
export const VERSION = "QBX-v5-AES256GCM-PBKDF2SHA256-600000";
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
async function key(pass, salt) {
  const k = await crypto.subtle.importKey(
    "raw",
    bytes(pass.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    k,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
function params(a, iv) {
  return {
    name: "AES-GCM",
    iv,
    additionalData: bytes(VERSION + ":" + NETWORK + ":" + a),
  };
}
export function checkVault(v) {
  const match = (s, l) =>
    typeof s === "string" && s.length === l && /^[a-f0-9]+$/.test(s);
  requireRule(
    v &&
      v.version === VERSION &&
      validAddress(v.address) &&
      match(v.salt, 32) &&
      match(v.iv, 24) &&
      match(v.ciphertext, 96) &&
      Object.keys(v).sort().join(",") === "address,ciphertext,iv,salt,version",
    "Invalid backup",
  );
  return v;
}
export async function createVault(pass) {
  requireRule(
    pass.trim().length >= 12 && pass.length <= 256,
    "Use at least 12 characters",
  );
  const salt = random(16),
    iv = random(12),
    seed = random(32);
  try {
    const pair = dsa.keygen(seed),
      a = address(pair.publicKey);
    pair.secretKey.fill(0);
    const data = await crypto.subtle.encrypt(
      params(a, iv),
      await key(pass, salt),
      seed,
    );
    return {
      version: VERSION,
      address: a,
      salt: hex(salt),
      iv: hex(iv),
      ciphertext: hex(new Uint8Array(data)),
    };
  } finally {
    seed.fill(0);
  }
}
export async function openVault(v, pass) {
  checkVault(v);
  try {
    const seed = new Uint8Array(
      await crypto.subtle.decrypt(
        params(v.address, bin(v.iv)),
        await key(pass, bin(v.salt)),
        bin(v.ciphertext),
      ),
    );
    try {
      const pair = dsa.keygen(seed);
      if (address(pair.publicKey) !== v.address) {
        pair.secretKey.fill(0);
        throw Error();
      }
      return pair;
    } finally {
      seed.fill(0);
    }
  } catch {
    throw Error("Incorrect password or damaged backup");
  }
}
export function sign(pair, to, amount, nonce) {
  const t = { chain: NETWORK, pub: hex(pair.publicKey), to, amount, nonce };
  return { ...t, sig: hex(dsa.sign(message(t), pair.secretKey)) };
}
