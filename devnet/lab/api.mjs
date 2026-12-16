#!/usr/bin/env node
/** Loopback, read-only view over the active node's pinned local control channel. */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { createObserver, readJson } from "./qbx-observer.mjs";
import { setEnvironmentData } from "node:worker_threads";

if (import.meta.main) {
  const [, , version, dir, port = "0"] = process.argv;
  if (!/^[67]$/.test(version) || !dir || !/^\d{1,5}$/.test(port) || process.argv.length > 5) {
    console.error("Usage / 用法: [QBX_OBSERVER=roster.json] node api.mjs <6|7> <node-dir> [port]");
    process.exit(1);
  }
  setEnvironmentData("qbx-devnet", Number(version));
}

const { call } = await import("./peer.mjs");
const { CHAIN, V7, PROFILE, MAX_TX, MAX_POOL, addr, blockId, checkedAddress, hex, readAddress, txid } =
  await import("./protocol.mjs");

function status(s) {
  if (s.network !== CHAIN) throw Error("network_mismatch");
  const { network, node, uptime, pending } = s;
  const { id, height, time, bits, next, work, supply } = s.head;
  const { rss, peakKiB, ledgerBytes } = s.resources;
  return { network, node, uptime, pending, peers: s.peers.length,
    profile: PROFILE, transport: s.transport ?? "standard", maxTx: MAX_TX, maxPool: MAX_POOL,
    head: { id, height, time, bits, next, work, supply },
    resources: { rss, peakKiB, ledgerBytes } };
}
function header({ hash, prev, height, time, bits, miner, root, nonce, ids }) {
  return { hash, prev, height, time, bits, miner, root, nonce, ids };
}
function receipt({ id, state, height, confirmations, block, tx }) {
  const result = { network: CHAIN, id, state };
  if (state !== "confirmed") return result;
  const [type, to, amount] = V7 ? tx.action : ["pay", tx.to, tx.amount];
  return { ...result, height, confirmations, block, type, from: addr(tx.pub),
    nonce: tx.nonce, fee: V7 ? tx.fee : 0,
    ...(type === "pay" ? { to, amount } : {}) };
}

// Keep the full roster private. An observation only describes this moment.
function compare(local, head, report, configured) {
  const unknown = { state: "inconclusive", matching: 0, configured,
    threshold: Math.floor(configured / 2) + 1, depth: null };
  const conflict = { ...unknown, state: "conflict" };
  if (!report || report.height !== local.height) return unknown;
  if (report.state === "conflict") return conflict;
  if (!["unanimous", "majority"].includes(report.state)) return unknown;
  if (report.block !== local.block || report.transactions[0].id !== local.id ||
      report.transactions[0].observation !== "in-block" ||
      (report.tip.height === head.height && report.tip.id !== head.id)) return conflict;
  if (report.tip.height !== head.height || report.depth !== local.confirmations) return unknown;
  return { ...unknown, state: report.state, matching: report.matching, depth: report.depth };
}

export async function startApi(dir, {
  port = 0, observer,
  page = readFileSync(new URL("./dashboard.html", import.meta.url), "utf8"),
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535 ||
      (page !== undefined && typeof page !== "string")) throw Error("invalid_options");
  const rpc = (command) => call(dir, command, 5000);
  const own = status(await rpc({ cmd: "status" }));
  async function readBlock(height, request = rpc) {
    const body = await request({ cmd: "block", height });
    return { network: CHAIN, ...header({ ...body, hash: blockId(body), ids: body.txs.map(txid) }) };
  }
  let observe, configured, localPort;
  if (observer !== undefined) {
    if (observer?.network !== CHAIN ||
        Object.keys(observer).some(k => !["network","members","requireHybrid"].includes(k)) ||
        !Array.isArray(observer.members) ||
        observer.members.some(m => !m || Object.keys(m).some(k => !["node","port"].includes(k))))
      throw Error("invalid_observer");
    configured = observer.members.length;
    observe = createObserver({ ...observer, timeoutMs: 1000 }, async (target, path, deadline) => {
      // A roster may include this listener. Reuse its active read slot instead
      // of entering this HTTP handler recursively while all four slots are busy.
      if (target !== localPort) return readJson(target, path, deadline);
      const request = cmd => call(dir, cmd, deadline);
      if (path === "status") return status(await request({ cmd: "status" }));
      const match = /^blocks\/([1-9]\d*)$/.exec(path);
      if (!match) throw Error("unknown_read");
      return readBlock(Number(match[1]), request);
    });
  }
  async function lookupReceipt(id) {
    const read = async () => receipt(await rpc({ cmd: "receipt", id }));
    const first = await read();
    if (!observe || first.state !== "confirmed") return first;
    const report = await observe(first.height, [id]).catch(() => null);
    const current = status(await rpc({ cmd: "status" }));
    const local = await read();
    if (local.state !== "confirmed") return local;
    if (current.node !== own.node) throw Error("node_changed");
    return { ...local, agreement: compare(local, current.head, report, configured) };
  }
  const script = page && readFileSync(new URL("./client.mjs", import.meta.url));
  const hashes = [...page.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)]
    .map(([, js]) => "'sha256-" + createHash("sha256").update(js).digest("base64") + "'").join(" ");
  let origin, host, active = 0;
  const server = createServer({ headersTimeout: 5000, requestTimeout: 6000, maxHeaderSize: 8192 }, async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Security-Policy", `default-src 'none'; script-src 'self' ${hashes}; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`);
    const send = (data) => res.end(JSON.stringify(data));
    const fail = (code, error) => {
      res.statusCode = code;
      send({ error });
    };
    const h = req.headers;
    if (h.host !== host || (h.origin !== undefined && h.origin !== origin) ||
        (h["sec-fetch-site"] && !["none", "same-origin"].includes(h["sec-fetch-site"])))
      return fail(403, "local_only");
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return fail(405, "get_only");
    }
    if (h["transfer-encoding"] || (h["content-length"] && h["content-length"] !== "0"))
      return fail(400, "unexpected_body");
    const path = req.url;
    if (page && (path === "/" || path === "/client.mjs")) {
      res.setHeader("Content-Type", (path === "/" ? "text/html" : "text/javascript") + "; charset=utf-8");
      return res.end(path === "/" ? page : script);
    }
    // Leave control slots free for the node operator. Never relay arbitrary commands.
    if (active >= 4) return fail(429, "busy");
    active++;
    try {
      if (path === "/v1/status" || path === "/v1/tip") {
        const s = status(await rpc({ cmd: "status" }));
        return send(path.endsWith("tip") ? { network: CHAIN, ...s.head } : s);
      }
      if (path === "/v1/overview") {
        const s = await rpc({ cmd: "inspect", history: true });
        return send({ ...status(s), ids: s.ids, blocks: s.blocks.map(header) });
      }
      if (V7 && path.startsWith("/v1/portfolio/")) {
        const match = /^\/v1\/portfolio\/([A-Za-z0-9:]{1,100})(?:\?cursor=([A-Za-z0-9_-]{1,480}))?$/.exec(path);
        if (!match) return fail(400, "invalid_request");
        let address;
        try {
          address = readAddress(match[1]);
        } catch {
          return fail(400, "invalid_address");
        }
        try {
          return send(await rpc({ cmd: "portfolio", address, cursor: match[2] ?? null }));
        } catch (e) {
          if (e.message === "stale_cursor") return fail(409, "stale_cursor");
          if (e.message === "invalid_cursor") return fail(400, "invalid_cursor");
          throw e;
        }
      }
      const match = /^\/v1\/(blocks|balances|receipts)\/([^/]{1,100})$/.exec(path);
      if (!match) return fail(404, "not_found");
      const [, route, value] = match;
      if (route === "blocks") {
        const height = Number(value);
        if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(height))
          return fail(400, "invalid_height");
        try {
          return send(await readBlock(height));
        } catch (e) {
          if (e.message === "height unavailable") return fail(404, "unknown_height");
          throw e;
        }
      }
      if (route === "receipts") {
        if (!hex(value, 64)) return fail(400, "invalid_id");
        return send(await lookupReceipt(value));
      }
      let address;
      try {
        address = readAddress(value);
      } catch {
        return fail(400, "invalid_address");
      }
      const { balance, nonce, spendable, next } = await rpc({ cmd: "balance", address });
      return send({ network: CHAIN, address, checked: checkedAddress(address), balance, nonce, spendable, next });
    } catch {
      fail(503, "node_unavailable");
    } finally {
      active--;
    }
  });
  server.maxConnections = 24;
  server.setTimeout(10000);
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  localPort = server.address().port;
  host = "127.0.0.1:" + localPort;
  origin = "http://" + host;
  return { server, origin, close: () => new Promise(resolve => server.close(resolve)) };
}

if (import.meta.main) {
  try {
    const file = process.env.QBX_OBSERVER;
    const observer = file === undefined ? undefined : JSON.parse(readFileSync(file, "utf8"));
    const { origin } = await startApi(process.argv[3], { port: Number(process.argv[4] ?? 0), observer });
    console.log(JSON.stringify({ origin, network: CHAIN }));
  } catch {
    console.error("Check the running node, network, local port and optional QBX_OBSERVER file / 请检查运行中的节点、网络、本地端口和可选的 QBX_OBSERVER 文件");
    process.exitCode = 1;
  }
}
