import { readAddress, validAddress, reward, format } from "./network.mjs";
const tabs = new Set(["blocks", "transactions", "miners", "accounts"]);
export function resolveSearch(raw) {
  const q = raw
    .trim()
    .toLowerCase()
    .replace(/^#(?=\d+$)/, "");
  if (!q || tabs.has(q)) return { view: q || "overview", q: "", kind: "" };
  const parts = q.split("/");
  const [kind, value] = parts.length === 2 ? parts : ["", q];
  if (
    (kind === "" || kind === "block") &&
    /^\d{1,14}$/.test(value) &&
    Number(value) > 0
  )
    return { view: "details", q: String(Number(value)), kind: "block" };
  if ((kind === "" || kind === "block") && /^[a-f0-9]{128}$/.test(value))
    return { view: "details", q: value, kind: "block" };
  if (["", "address"].includes(kind) && value.startsWith("qbx5:")) {
    try {
      return { view: "details", q: readAddress(value), kind: "address" };
    } catch {
      return { view: "invalid", q, kind: "" };
    }
  }
  if (["", "address", "tx"].includes(kind) && validAddress(value))
    return { view: "details", q: value, kind };
  return { view: "invalid", q, kind: "" };
}
export function qbx(value) {
  const n = BigInt(value);
  if (n < 0n) return "−" + qbx(-n);
  const fraction = String(n % 100000000n)
    .padStart(8, "0")
    .replace(/0+$/, "");
  return String(n / 100000000n) + (fraction ? "." + fraction : "");
}
export function addressTotals(account) {
  const { sent, received } = account.stats;
  const earned = BigInt(account.balance) + BigInt(sent) - BigInt(received);
  if (earned < 0n) throw Error("Chain mismatch");
  return { sent: qbx(sent), received: qbx(received), rewards: qbx(earned) };
}
export function movements(
  rows,
  address = "",
  role = "all",
  transfersOnly = false,
) {
  return rows.flatMap((r) => {
    const items = [];
    if (
      r.txid &&
      role !== "mined" &&
      (!address ||
        (r.sender === address && role !== "received") ||
        (r.recipient === address && role !== "sent"))
    ) {
      items.push({
        row: r,
        kind:
          r.sender === address
            ? "sent"
            : r.recipient === address
              ? "received"
              : "transfer",
        from: r.sender,
        to: r.recipient,
        amount: format(r.amount),
        id: r.txid,
      });
    }
    if (
      !transfersOnly &&
      (!address || r.miner === address) &&
      (role === "all" || role === "mined")
    ) {
      items.push({
        row: r,
        kind: "reward",
        from: null,
        to: r.miner,
        amount: format(reward(r.height)),
        id: null,
      });
    }
    return items;
  });
}
export function detailParams(parsed, role, before) {
  const params = {};
  if (parsed.q) {
    params.q = parsed.q;
    params.role = role;
    params.summary = "1";
    if (parsed.kind) params.kind = parsed.kind;
  } else
    params.view =
      parsed.view === "transactions"
        ? "transfers"
        : ["miners", "accounts"].includes(parsed.view)
          ? "leaders"
          : parsed.view;
  if (before) params.before = String(before);
  return params;
}
