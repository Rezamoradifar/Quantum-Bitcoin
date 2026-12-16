// Narrow Core 0.7 gateway. Only the local web server connects to the Unix socket.
// No wallet files, passphrases, private keys or arbitrary node commands.
import http from "node:http";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { setEnvironmentData } from "node:worker_threads";
setEnvironmentData("qbx-devnet", 7);
const {
  CHAIN,
  PROFILE,
  VERSION,
  MAX_TX,
  UNIT,
  GENESIS,
  clock,
  fields,
  readAddress,
  checkedAddress,
  subsidy,
  header,
  merkle,
  hex,
  nat,
  txid,
  verifyTx,
  blockId,
} = await import("../lab/protocol.mjs");
const { call } = await import("../lab/peer.mjs");
if (
  CHAIN !== "QBX-devnet-v7" ||
  PROFILE !== "standard" ||
  process.getuid() === 0
)
  throw Error("Wrong network or service account");
const root = process.env.QBX_CLUSTER;
if (!root?.startsWith("/")) throw Error("Set the local cluster directory");
const nodes = ["node1", "node2", "node3"];
const actionSites = {
  balance: ["wallet", "mine"],
  receipt: ["wallet", "mine", "explorer", "testnet"],
  summary: ["wallet", "mine", "www", "network", "docs", "explorer", "testnet"],
  payment: ["wallet"],
  work: ["mine"],
  proof: ["mine"],
};
const siteMap = new Map(
  ["wallet", "mine", "docs", "explorer", "testnet"].map((h) => [
    "https://" + h + ".qbxchain.org",
    h,
  ]),
);
siteMap.set("https://qbxchain.org", "www");
siteMap.set("https://qbx.network", "network");
const allowed = process.env.QBX_WRITES === "enabled";
const ask = (node, cmd, options = {}) =>
  call(join(root, node), { cmd, ...options }, 4000);
const rpc = (cmd, options) => ask(nodes[0], cmd, options);
function fail(code, status = 400) {
  throw Object.assign(Error(code), { publicCode: code, status });
}
function check(v, code = "invalid", status = 400) {
  if (!v) fail(code, status);
}
function raw(address) {
  let result;
  try {
    result = readAddress(address);
  } catch {
    fail("address");
  }
  check(checkedAddress(result) === address, "address");
  return result;
}
function exact(obj, keys) {
  try {
    fields(obj, keys);
  } catch {
    fail("fields");
  }
}
let cached = null,
  expires = 0,
  waiting = null;
async function consensus() {
  const all = await Promise.all(nodes.map((n) => ask(n, "status")));
  const head = all[0].head;
  check(
    all.every(
      (n, i) =>
        n.node === nodes[i] &&
        n.network === CHAIN &&
        n.version === VERSION &&
        n.transport === "hybrid" &&
        n.peers.length === 2 &&
        n.head.id === head.id &&
        n.head.height === head.height &&
        n.peers.every((p) => p.tls === "TLSv1.3" && p.auth === "ml-dsa-87"),
    ),
    "sync",
    503,
  );
  check(
    head.height > 0 &&
      hex(head.id, 128) &&
      nat(head.supply) &&
      nat(head.next) &&
      head.id !== GENESIS.id,
    "sync",
    503,
  );
  return {
    height: head.height,
    hash: head.id,
    issued: head.supply,
    bits: head.next,
    reward: subsidy(head.height + 1),
    pending: all[0].pending,
    peers: 3,
    unit: UNIT,
    at: clock(),
  };
}
async function status() {
  if (cached && Date.now() < expires) return cached;
  if (!waiting)
    waiting = consensus()
      .then((r) => {
        cached = r;
        expires = Date.now() + 1400;
        return r;
      })
      .finally(() => (waiting = null));
  return waiting;
}
const jobs = new Map();
let busy = false,
  lastBlock = 0,
  active = 0;
async function serialized(cb) {
  check(!busy, "busy", 429);
  busy = true;
  try {
    return await cb();
  } finally {
    busy = false;
    expires = 0;
  }
}
async function dispatch(q, site, admin) {
  check(
    q &&
      typeof q === "object" &&
      typeof q.op === "string" &&
      Object.hasOwn(actionSites, q.op) &&
      actionSites[q.op].includes(site),
    "route",
    403,
  );
  switch (q.op) {
    case "summary":
      exact(q, ["op"]);
      return { ...(await status()), writes: admin && allowed };
    case "balance": {
      exact(q, ["op", "address"]);
      const a = raw(q.address);
      await status();
      const { balance, spendable, nonce, next } = await rpc("balance", {
        address: a,
      });
      return { address: q.address, balance, spendable, nonce, next };
    }
    case "receipt": {
      exact(q, ["op", "id"]);
      check(hex(q.id, 64));
      const { id, state, block, height, confirmations, tx } = await rpc(
        "receipt",
        { id: q.id },
      );
      check(id === q.id && ["confirmed", "pending", "unknown"].includes(state));
      if (state !== "confirmed") return { id, state };
      check(txid(tx) === id, "sync", 503);
      return { id, state, block, height, confirmations, type: tx.action[0] };
    }
  }
  check(admin && allowed, "readonly", 403);
  if (q.op === "payment") {
    exact(q, ["op", "tx"]);
    const t = q.tx;
    exact(t, ["chain", "pub", "action", "nonce", "fee", "sig"]);
    check(
      Array.isArray(t.action) &&
        t.action.length === 3 &&
        t.action[0] === "pay" &&
        hex(t.action[1], 64) &&
        nat(t.action[2]) &&
        t.action[2] > 0,
    );
    let from;
    try {
      from = verifyTx(t);
    } catch {
      fail("signature");
    }
    const id = txid(t);
    return serialized(async () => {
      await consensus();
      const r = await rpc("receipt", { id });
      if (r.state !== "unknown") return { id, state: r.state };
      const a = await rpc("balance", { address: from });
      check(a.next === t.nonce, "nonce", 409);
      check(a.spendable >= t.action[2] + t.fee, "funds", 409);
      const result = await rpc("submit", { tx: t });
      check(result.id === id, "receipt", 503);
      return { id, state: "pending" };
    });
  }
  if (q.op === "work") {
    exact(q, ["op", "address"]);
    const miner = raw(q.address);
    const tip = await consensus();
    check(clock() - lastBlock >= 10 && clock() - tip.at <= 5, "wait", 429);
    const { parent, txs } = await rpc("template");
    check(parent.id === tip.hash && txs.length <= MAX_TX, "sync", 503);
    const now = clock();
    check(now - parent.time >= 10, "wait", 429);
    const items = txs.map((t) => {
      verifyTx(t);
      return txid(t);
    });
    const b = {
      chain: CHAIN,
      height: parent.height + 1,
      prev: parent.id,
      time: now,
      bits: parent.next,
      miner,
      root: merkle(txs),
    };
    const job = randomBytes(16).toString("hex");
    for (const [k, v] of jobs)
      if (v.until < now || v.b.prev !== b.prev) jobs.delete(k);
    check(jobs.size < 128, "busy", 429);
    // Retain digests only. Re-fetch the exact candidate from the node for submission.
    jobs.set(job, { b, items, until: now + 90 });
    return {
      ...b,
      job,
      count: items.length,
      reward: subsidy(b.height),
      fees: txs.reduce((n, t) => n + t.fee, 0),
    };
  }
  exact(q, ["op", "job", "nonce"]);
  check(hex(q.job, 32) && nat(q.nonce) && q.nonce < 10000000);
  return serialized(async () => {
    const entry = jobs.get(q.job);
    jobs.delete(q.job);
    check(entry && entry.until >= clock(), "stale", 409);
    const tip = await consensus();
    const { parent, txs } = await rpc("template");
    check(
      tip.hash === parent.id &&
        parent.id === entry.b.prev &&
        txs.length === entry.items.length &&
        txs.every((t, i) => txid(t) === entry.items[i]),
      "stale",
      409,
    );
    check(
      clock() - lastBlock >= 10 && clock() - parent.time >= 10,
      "wait",
      429,
    );
    const block = { ...entry.b, txs, nonce: q.nonce };
    try {
      header(block, parent);
    } catch {
      fail("proof");
    }
    const id = blockId(block);
    const result = await rpc("publish", { block });
    check(
      result.adopted && result.detached === 0 && result.id === id,
      "stale",
      409,
    );
    lastBlock = clock();
    jobs.clear();
    return {
      height: block.height,
      hash: id,
      address: checkedAddress(block.miner),
      count: txs.length,
      reward: subsidy(block.height),
      fees: txs.reduce((sum, t) => sum + t.fee, 0),
    };
  });
}
const api = http.createServer(
  { maxHeaderSize: 4096, requestTimeout: 10000, headersTimeout: 8000 },
  async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify({ network: CHAIN, ...value }));
    };
    if (active >= 12) return send(429, { error: "busy" });
    active++;
    try {
      check(
        req.method === "POST" &&
          ["/api/core", "/owner/api/core"].includes(req.url),
        "route",
        404,
      );
      const origin = req.headers.origin,
        site = siteMap.get(origin);
      check(site && origin === "https://" + req.headers.host, "origin", 403);
      check(
        req.headers["content-type"] === "application/json" &&
          req.headers["x-qbx"] === "7",
        "type",
        415,
      );
      const length = Number(req.headers["content-length"]);
      check(
        Number.isSafeInteger(length) && length > 0 && length <= 16000,
        "size",
        413,
      );
      let data = "";
      for await (const chunk of req) {
        data += chunk.toString("latin1");
        check(data.length <= 16000, "size", 413);
      }
      check(data.length === length && /^[\x20-\x7e]+$/.test(data));
      let q;
      try {
        q = JSON.parse(data);
      } catch {
        fail("json");
      }
      const admin =
        req.url === "/owner/api/core" &&
        req.headers["x-qbx-role"] === "qbx" &&
        ["wallet", "mine"].includes(site);
      const value = await dispatch(q, site, admin);
      send(200, value);
    } catch (e) {
      send(e.status ?? 503, { error: e.publicCode ?? "unavailable" });
    } finally {
      active--;
    }
  },
);
api.maxConnections = 36;
if (
  process.env.LISTEN_PID === String(process.pid) &&
  process.env.LISTEN_FDS === "1"
)
  api.listen({ fd: 3 });
else if (process.env.QBX_TEST_SOCKET?.startsWith("/"))
  api.listen(process.env.QBX_TEST_SOCKET);
else throw Error("Missing local socket");
