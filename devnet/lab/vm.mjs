/** QBX VM 1 and native asset operations. No host calls, jumps or nested calls. */
const uint = (x) => Number.isSafeInteger(x) && x >= 0;
const positive = (x) => uint(x) && x > 0;
const id = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const label = (x) =>
  typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,31}$/.test(x);
const symbol = (x) =>
  typeof x === "string" && /^[A-Z][A-Z0-9]{1,9}$/.test(x) && x !== "QBX";
const decimals = (x) => uint(x) && x <= 8;
const shapes = new Map(
  Object.entries({
    pay: [id, positive],
    token: [label, symbol, decimals, positive],
    transfer: [id, id, positive],
    burn: [id, positive],
    approve: [id, id, uint, uint],
    spend: [id, id, id, positive],
    collection: [label, symbol, positive],
    mint: [id, positive, id, id],
    move: [id, positive, id],
    delegate: [id, positive, id],
    sell: [id, positive, positive],
    list: [id, positive, positive],
    buy: [id, positive],
    cancel: [id],
    deploy: [label, Array.isArray],
    call: [id, uint, uint],
    fund: [id, positive],
  }),
);
export class Revert extends Error {}
function must(ok, reason) {
  if (!ok) throw new Revert(reason);
}
const pushes = ["A", "B", "HEIGHT", "OWNER", "FUNDS"];
const binary = ["ADD", "SUB", "MUL", "LT", "EQ", "MIN"];
// Static stack validation makes every program finite and checks both bounds.
export function validateProgram(code) {
  must(
    Array.isArray(code) && code.length > 0 && code.length <= 64,
    "program length",
  );
  let depth = 0,
    write = false;
  for (const op of code) {
    if (
      uint(op) ||
      pushes.includes(op) ||
      (typeof op === "string" && /^GET[0-7]$/.test(op))
    )
      depth++;
    else if (binary.includes(op)) {
      must(depth >= 2, "stack underflow");
      depth--;
    } else if (op === "DUP") {
      must(depth >= 1, "stack underflow");
      depth++;
    } else {
      must(
        typeof op === "string" && /^(SET[0-7]|ASSERT|RELEASE|REFUND)$/.test(op),
        "unknown opcode",
      );
      must(depth >= 1, "stack underflow");
      depth--;
      if (op !== "ASSERT") write = true;
    }
    must(depth <= 16, "stack depth");
  }
  must(depth === 0 && write, "program result");
}
export function feeFor(a) {
  must(Array.isArray(a) && shapes.has(a[0]), "unknown action");
  const args = shapes.get(a[0]);
  must(
    a.length === args.length + 1 && args.every((f, i) => f(a[i + 1])),
    "action fields",
  );
  if (a[0] === "deploy") validateProgram(a[2]);
  const bytes = JSON.stringify(a).length;
  must(bytes <= 512, "action size");
  return (
    100 +
    2 * bytes +
    ({ token: 1000, collection: 1000, deploy: 1000, call: 640 }[a[0]] ?? 0)
  );
}
export function debit(t) {
  const n =
    t.fee + (["pay", "fund", "buy"].includes(t.action[0]) ? t.action[2] : 0);
  must(uint(n), "debit limit");
  return n;
}
export function execute(t, sender, tx, height, item) {
  const [op, key, x, y, z] = t.action;
  const entry = (k) => item("@" + k);
  const get = (k) => entry(k).data ?? null;
  const put = (k, v) => {
    if (v === null) delete entry(k).data;
    else entry(k).data = v;
  };
  const asset = (kind) => {
    const a = get("asset:" + key);
    must(a?.kind === kind, "unknown asset");
    return a;
  };
  const change = (who, amount) => {
    const k = "units:" + key + ":" + who;
    const value = (get(k) ?? 0) + amount;
    must(uint(value), "token balance");
    put(k, value || null);
  };
  const coin = (who, amount) => {
    const wallet = item(who);
    must(uint(wallet.balance + amount), "QBX balance");
    wallet.balance += amount;
  };
  const account = item(sender);
  must(account.nonce === t.nonce && uint(account.nonce + 1), "nonce");
  coin(sender, -debit(t));
  account.nonce++;
  if (op === "pay") {
    must(key !== sender, "same address");
    coin(key, x);
    return;
  }
  if (op === "token" || op === "collection" || op === "deploy") {
    const base = { issuer: sender, name: key };
    const data =
      op === "token"
        ? { ...base, kind: "QBX-20", symbol: x, decimals: y, supply: z }
        : op === "collection"
          ? { ...base, kind: "QBX-721", symbol: x, cap: y, minted: 0 }
          : {
              ...base,
              kind: "QBX-VM1",
              code: x,
              slots: Array(8).fill(0),
              calls: 0,
            };
    must(!get("asset:" + tx), "asset exists");
    put("asset:" + tx, data);
    if (op === "token") put("units:" + tx + ":" + sender, z);
    return;
  }
  if (["transfer", "burn", "approve", "spend", "sell"].includes(op)) {
    const token = asset("QBX-20");
    if (op === "transfer") {
      change(sender, -y);
      change(x, y);
    }
    if (op === "burn") {
      change(sender, -x);
      put("asset:" + key, { ...token, supply: token.supply - x });
    }
    if (op === "approve") {
      const k = "allow:" + key + ":" + sender + ":" + x;
      must((get(k) ?? 0) === y, "allowance changed");
      put(k, z || null);
    }
    if (op === "spend") {
      const k = "allow:" + key + ":" + x + ":" + sender;
      const limit = get(k) ?? 0;
      must(limit >= z, "allowance");
      change(x, -z);
      change(y, z);
      put(k, limit - z || null);
    }
    if (op === "sell") {
      change(sender, -x);
      put("offer:" + tx, {
        seller: sender,
        asset: key,
        kind: "QBX-20",
        units: x,
        price: y,
      });
    }
    return;
  }
  if (["mint", "delegate", "move", "list"].includes(op)) {
    const collection = asset("QBX-721"),
      k = "nft:" + key + ":" + x,
      nft = get(k);
    if (op === "mint") {
      must(
        collection.issuer === sender &&
          collection.minted < collection.cap &&
          !nft,
        "mint denied",
      );
      put(k, { owner: y, digest: z, delegate: null, listing: null });
      put("asset:" + key, { ...collection, minted: collection.minted + 1 });
      return;
    }
    must(
      nft &&
        !nft.listing &&
        (sender === nft.owner || (op === "move" && sender === nft.delegate)),
      "NFT authority",
    );
    if (op === "delegate")
      put(k, { ...nft, delegate: y === sender ? null : y });
    if (op === "move") put(k, { ...nft, owner: y, delegate: null });
    if (op === "list") {
      put(k, { ...nft, delegate: null, listing: tx });
      put("offer:" + tx, {
        seller: sender,
        asset: key,
        kind: "QBX-721",
        serial: x,
        price: y,
      });
    }
    return;
  }
  if (op === "buy" || op === "cancel") {
    const offer = get("offer:" + key);
    must(offer, "offer closed");
    if (op === "buy") {
      must(offer.seller !== sender && offer.price === x, "offer price");
      coin(offer.seller, x);
    } else must(sender === offer.seller, "offer owner");
    if (offer.kind === "QBX-20") {
      const k = "units:" + offer.asset + ":" + sender;
      const value = (get(k) ?? 0) + offer.units;
      must(uint(value), "token limit");
      put(k, value);
    } else {
      const k = "nft:" + offer.asset + ":" + offer.serial,
        nft = get(k);
      must(nft?.listing === key && nft.owner === offer.seller, "offer lock");
      put(k, { ...nft, owner: sender, listing: null, delegate: null });
    }
    put("offer:" + key, null);
    return;
  }
  const program = asset("QBX-VM1"),
    vault = entry("asset:" + key);
  if (op === "fund") {
    must(uint(vault.balance + x), "fund limit");
    vault.balance += x;
    return;
  }
  must(op === "call", "operation");
  const stack = [],
    slots = [...program.slots];
  for (const ins of program.code) {
    if (uint(ins)) stack.push(ins);
    else if (pushes.includes(ins))
      stack.push(
        {
          A: x,
          B: y,
          HEIGHT: height,
          OWNER: Number(sender === program.issuer),
          FUNDS: vault.balance,
        }[ins],
      );
    else if (ins === "DUP") stack.push(stack.at(-1));
    else if (ins.startsWith("GET")) stack.push(slots[Number(ins[3])]);
    else if (ins.startsWith("SET")) slots[Number(ins[3])] = stack.pop();
    else if (ins === "ASSERT") must(stack.pop() !== 0, "contract assertion");
    else if (ins === "RELEASE" || ins === "REFUND") {
      const value = stack.pop();
      must(value <= vault.balance, "contract funds");
      vault.balance -= value;
      if (value) coin(ins === "RELEASE" ? sender : program.issuer, value);
    } else {
      const b = stack.pop(),
        a = stack.pop();
      const v =
        ins === "ADD"
          ? a + b
          : ins === "SUB"
            ? a - b
            : ins === "MUL"
              ? a * b
              : ins === "LT"
                ? Number(a < b)
                : ins === "EQ"
                  ? Number(a === b)
                  : Math.min(a, b);
      must(uint(v), "contract arithmetic");
      stack.push(v);
    }
  }
  must(uint(program.calls + 1), "call limit");
  put("asset:" + key, { ...program, slots, calls: program.calls + 1 });
}
