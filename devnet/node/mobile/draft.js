// Fixed public fields only. This module is also used by the local offline page.
// SHA-256 detects file damage. It cannot authenticate the recipient.
const KIND = "QBX-unsigned-draft-1";
const NETWORK = "QBX-testnet-v5";
const DAY = 86400000;
export const MAX_DRAFT_BYTES = 512;

function check(ok) {
  if (!ok) throw Error("Invalid draft");
}

function decimal(text) {
  const match = /^(0|[1-9][0-9]{0,7})(?:\.([0-9]{1,8}))?$/.exec(text);
  check(match);
  const fraction = (match[2] || "").replace(/0+$/, "");
  const atoms = Number(match[1]) * 100000000 + Number(fraction.padEnd(8, "0"));
  check(atoms > 0 && atoms <= 2100000000000000);
  return match[1] + (fraction ? "." + fraction : "");
}

// Only accept public network-tagged input. A plain 64-digit value might be a key.
// A checked address still needs the wallet's SHA3 check before it can be used.
export function draftFields(input, amount) {
  check(typeof input === "string" && input.length <= 140 && typeof amount === "string" && amount.length <= 18);
  const value = input.trim();
  const request = /^qbx-testnet-v5:([a-f0-9]{64})(?:\?amount=([0-9.]{1,18}))?$/.exec(value);
  check(request || /^qbx5:[a-f0-9]{64}:[a-f0-9]{8}$/.test(value));
  const embedded = request?.[2] && decimal(request[2]);
  const number = amount.trim().replace(/[０-９]/g, c => String(c.charCodeAt(0) - 0xff10)).replace("．", ".");
  const canonical = decimal(number || embedded || "");
  check(!embedded || canonical === embedded);
  return { recipient: request ? "qbx-testnet-v5:" + request[1] : value, amount: canonical };
}

async function checksum(body) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
}

export async function makeDraft(input, amount, now = Date.now()) {
  check(Number.isSafeInteger(now) && now > 0 && Number.isSafeInteger(now + DAY));
  const body = { format: KIND, network: NETWORK, ...draftFields(input, amount), created: now, expires: now + DAY };
  return { ...body, sha256: await checksum(body) };
}

export async function readDraft(file, now = Date.now()) {
  check(file?.size > 0 && file.size <= MAX_DRAFT_BYTES);
  const text = await file.text();
  check(text.length <= MAX_DRAFT_BYTES);
  const value = JSON.parse(text);
  check(Number.isSafeInteger(now) && value?.created <= now && now < value?.expires);
  const draft = await makeDraft(value.recipient, value.amount, value.created);
  // This format is canonical. Unknown fields, duplicate names and edits fail.
  check(text === JSON.stringify(draft));
  return draft;
}
