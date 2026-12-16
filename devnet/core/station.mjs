import {
  NETWORK,
  units,
  format,
  reward,
  validAddress,
  readAddress,
  checkedAddress,
  requireRule,
  UNIT,
  CAP,
  txid,
  blockId,
  hasher,
  meets,
  checkTransfer,
} from "./network.mjs";
const nat = (n) => Number.isSafeInteger(n) && n >= 0;
const ok = (x) => requireRule(x, "Invalid report");
function keys(x, list) {
  ok(
    x &&
      typeof x === "object" &&
      !Array.isArray(x) &&
      Object.keys(x).sort().join(" ") === list,
  );
}
// Strictly read the export format, with no ledger writes or network calls.
export function readReport(input) {
  ok(typeof input === "string" && input.length <= 65536);
  const x = JSON.parse(input);
  keys(x, "at format network nodes");
  ok(
    x.network === "QBX-devnet-v6" &&
      x.format === "QBX-status-1" &&
      nat(x.at) &&
      x.at > 0 &&
      x.at <= 253402300799,
  );
  ok(Array.isArray(x.nodes) && x.nodes.length >= 2 && x.nodes.length <= 16);
  const names = x.nodes.map((n, i) => "node" + (i + 1));
  x.nodes.forEach((n, i) => {
    ok(n?.name === names[i] && typeof n.online === "boolean");
    if (!n.online) {
      keys(n, "name online");
      return;
    }
    keys(
      n,
      "errors hash height ledgerBytes name online peakKiB peers pending reconnects rss uptime",
    );
    ok(typeof n.hash === "string" && /^[a-f0-9]{128}$/.test(n.hash));
    ok(
      Array.isArray(n.peers) &&
        new Set(n.peers).size === n.peers.length &&
        n.peers.every((id) => id !== n.name && names.includes(id)),
    );
    ok(
      [
        n.height,
        n.pending,
        n.errors,
        n.reconnects,
        n.uptime,
        n.rss,
        n.peakKiB,
        n.ledgerBytes,
      ].every(nat),
    );
    ok(n.pending <= 256);
  });
  const online = x.nodes.filter((n) => n.online);
  const matching =
    online.length >= 2 &&
    online.every(
      (n) => n.hash === online[0].hash && n.height === online[0].height,
    );
  const reached = new Set();
  function visit(n) {
    if (!n || reached.has(n.name)) return;
    reached.add(n.name);
    for (const peer of online)
      if (n.peers.includes(peer.name) && peer.peers.includes(n.name))
        visit(peer);
  }
  visit(online[0]);
  return {
    ...x,
    online: online.length,
    matching,
    connected: reached.size === names.length,
  };
}
export function activity(samples, limit) {
  requireRule(
    [16, 32, 64].includes(limit) && Array.isArray(samples),
    "Invalid height",
  );
  let volume = 0n,
    count = 0,
    elapsed = 0,
    intervals = 0;
  const bars = samples
    .slice(0, limit)
    .map((row, i) => {
      const older = samples[i + 1];
      requireRule(
        nat(row.height) &&
          row.height > 0 &&
          nat(row.time) &&
          nat(row.bits) &&
          (!older ||
            (row.height === older.height + 1 && row.time > older.time)),
        "Chain mismatch",
      );
      const seconds = older ? row.time - older.time : null;
      if (seconds !== null) {
        elapsed += seconds;
        intervals++;
      }
      if (row.amount !== null) {
        requireRule(
          nat(row.amount) && row.amount > 0 && row.amount <= CAP,
          "Invalid amount",
        );
        count++;
        volume += BigInt(row.amount);
      }
      return { ...row, seconds };
    })
    .reverse();
  const dec = String(volume % BigInt(UNIT))
    .padStart(8, "0")
    .replace(/0+$/, "");
  return {
    bars,
    count,
    volume: String(volume / BigInt(UNIT)) + (dec ? "." + dec : ""),
    average: intervals ? Math.round(elapsed / intervals) : null,
  };
}
// A request is inert text. It can only fill in fields for manual review.
export function makeRequest(address, amount) {
  requireRule(validAddress(address), "Invalid address");
  return (
    NETWORK.toLowerCase() +
    ":" +
    address +
    (amount.trim() ? "?amount=" + format(units(amount)) : "")
  );
}
export function parseRequest(text) {
  const m = /^qbx-testnet-v5:([a-f0-9]{64})(?:\?amount=([0-9.]{1,18}))?$/.exec(
    text.trim(),
  );
  requireRule(m, "Invalid request code");
  return { address: m[1], amount: m[2] ? format(units(m[2])) : "" };
}
// Revalidate every unsigned draft against the full wallet rules. A digest only
// detects accidental damage. A request supplied as plain text has no checksum.
export function reviewDraft(draft, sender, now = Date.now()) {
  requireRule(
    draft?.format === "QBX-unsigned-draft-1" && draft.network === NETWORK &&
    Number.isSafeInteger(draft.created) && draft.created > 0 &&
    draft.created <= now && now < draft.expires &&
    draft.expires === draft.created + 86400000 &&
    typeof draft.recipient === "string" && typeof draft.amount === "string",
    "Invalid draft",
  );
  const checked = draft.recipient.startsWith("qbx5:");
  const address = checked
    ? readAddress(draft.recipient)
    : parseRequest(draft.recipient).address;
  const amount = format(units(draft.amount));
  requireRule(
    draft.recipient === (checked ? checkedAddress(address) : makeRequest(address, "")) &&
    draft.amount === amount, "Invalid draft",
  );
  requireRule(address !== sender, "Self transfer");
  return { to: checked ? draft.recipient : address, amount };
}
export function validateBook(value) {
  requireRule(
    Array.isArray(value) &&
      value.length <= 50 &&
      new Set(value.map((x) => x?.address)).size === value.length &&
      value.every(
        (x) =>
          validAddress(x?.address) &&
          typeof x.label === "string" &&
          x.label.trim() === x.label &&
          x.label.length > 0 &&
          x.label.length <= 32 &&
          !/[\p{C}]/u.test(x.label),
      ),
    "Invalid contact",
  );
  return value.map(({ address, label }) => ({ address, label }));
}
export function receipt(row, block, tip) {
  requireRule(
    block.chain === NETWORK &&
      nat(block.height) &&
      block.height > 0 &&
      row.height === block.height &&
      block.height <= tip.height &&
      block.miner === row.miner &&
      validAddress(block.miner) &&
      block.bits === row.bits &&
      block.time === row.time &&
      nat(block.nonce) &&
      nat(block.bits) &&
      block.bits >= 10 &&
      block.bits <= 16 &&
      blockId(block) === row.hash &&
      meets(hasher(block)(block.nonce), block.bits),
    "Invalid proof",
  );
  const tx = block.tx;
  if (tx) {
    // Signature and proof only. Balance and nonce ordering require full replay.
    const from = checkTransfer(tx, { balance: CAP, nonce: tx.nonce });
    requireRule(
      from === row.sender &&
        txid(tx) === row.txid &&
        tx.to === row.recipient &&
        tx.amount === row.amount,
      "Invalid transfer",
    );
  } else
    requireRule(
      row.txid === null &&
        row.amount === null &&
        row.sender === null &&
        row.recipient === null,
      "Invalid transfer",
    );
  return {
    network: NETWORK,
    testOnly: true,
    height: row.height,
    hash: row.hash,
    timeUTC: new Date(row.time * 1000).toISOString(),
    miner: row.miner,
    rewardQBX: format(reward(row.height)),
    transaction: row.txid,
    from: row.sender,
    to: row.recipient,
    amountQBX: tx ? format(tx.amount) : null,
    observedTip: tip.hash,
    confirmations: tip.height - row.height + 1,
  };
}
export function pageCsv(rows, zh = false) {
  const headers = zh
    ? "测试网,区块高度,UTC 时间,区块哈希,矿工,奖励 QBX,交易 ID,发送方,收款方,转账 QBX"
    : "Test network,Height,Time UTC,Block hash,Miner,Reward QBX,Transaction ID,Sender,Recipient,Transfer QBX";
  const lines = rows.map((r) => {
    requireRule(
      validAddress(r.miner) &&
        /^[a-f0-9]{128}$/.test(r.hash) &&
        (r.txid === null
          ? r.sender === null && r.recipient === null && r.amount === null
          : [r.txid, r.sender, r.recipient].every(validAddress)),
      "Invalid block",
    );
    return [
      NETWORK,
      r.height,
      new Date(r.time * 1000).toISOString(),
      r.hash,
      r.miner,
      format(reward(r.height)),
      r.txid,
      r.sender,
      r.recipient,
      r.txid ? format(r.amount) : "",
    ].join(",");
  });
  return "\uFEFF" + [headers, ...lines].join("\r\n") + "\r\n";
}
