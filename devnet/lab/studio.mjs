/** Local Core 0.7 Studio. Private keys and signing prompts stay in the terminal. */
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Peer, call } from "./peer.mjs";
import {
  CHAIN,
  V7,
  check,
  actionTx,
  build,
  checkedAddress,
  addr,
  pubkey,
  fields,
} from "./protocol.mjs";
import {
  newWallet,
  walletAddress,
  unlock,
  init,
  loadConfig,
} from "./identity.mjs";
import { feeFor, debit } from "./vm.mjs";
import { createEditor } from "./vm-editor.mjs";

export function renderStudio() {
  const vm = readFileSync(new URL("./vm.mjs", import.meta.url), "utf8")
    .replaceAll("export ", "");
  return readFileSync(
    new URL("./studio.html", import.meta.url),
    "utf8",
  ).replace("/* VM-SHARED */", () => vm +
    "\nconst editor = (" + createEditor.toString() + ")({execute, feeFor, Revert});");
}

export async function server(dir, wallet, prompt) {
  check(V7, "Core 0.7 only");
  const owner = walletAddress(wallet),
    rpc = (cmd, data = {}) => call(dir, { cmd, ...data });
  const first = await rpc("status");
  check(first.network === CHAIN, "network mismatch");
  const tag = randomBytes(24).toString("hex");
  const page = renderStudio().replaceAll("QBX-devnet-v7", CHAIN).replace(
    'data-local=""',
    'data-local="' + tag + '"',
  );
  let busy = false,
    origin,
    host;
  const app = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const fail = (status, error) => {
      res.statusCode = status;
      res.end(JSON.stringify({ error }));
    };
    if (req.headers.host !== host) return fail(403, "host");
    if (req.method === "GET" && req.url === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(page);
      return;
    }
    if (
      req.method !== "POST" ||
      req.url !== "/local" ||
      req.headers.origin !== origin ||
      req.headers["x-qbx-studio"] !== tag ||
      req.headers["content-type"] !== "application/json"
    )
      return fail(403, "local only");
    try {
      const data = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        check(size <= 4096, "size");
        data.push(part);
      }
      const input = JSON.parse(Buffer.concat(data).toString("utf8"));
      const send = (r) => res.end(JSON.stringify(r));
      if (input.cmd === "view") {
        const [status, balance, state] = await Promise.all([
          rpc("status"),
          rpc("balance", { address: owner }),
          rpc("state", { prefix: input.prefix, after: input.after }),
        ]);
        return send({
          owner,
          address: checkedAddress(owner),
          pending: status.pending,
          peers: status.peers.length,
          balance,
          state,
        });
      }
      if (input.cmd === "portfolio") {
        fields(input, ["cmd", "cursor"]);
        try {
          const snapshot = await rpc("portfolio", { address: owner, cursor: input.cursor });
          check(snapshot.network === CHAIN && snapshot.address === owner, "portfolio identity");
          return send(snapshot);
        } catch (error) {
          if (error.message === "stale_cursor") return fail(409, "stale_cursor");
          throw error;
        }
      }
      if (input.cmd === "receipt") {
        const { id, state, confirmations, height } = await rpc("receipt", {
          id: input.id,
        });
        return send({ id, state, confirmations, height });
      }
      if (busy) return fail(409, "busy");
      busy = true;
      try {
        if (input.cmd === "block") {
          const { parent, txs } = await rpc("template");
          const result = await rpc("publish", {
            block: build(parent, owner, txs),
          });
          return send({ height: parent.height + 1, hash: result.id });
        }
        fields(input, ["cmd", "network", "action"]);
        check(input.cmd === "sign" && input.network === CHAIN, "network");
        const fee = feeFor(input.action);
        const { spendable, next } = await rpc("balance", { address: owner });
        if (spendable < debit({ action: input.action, fee }))
          return fail(400, "balance");
        console.error(
          "Verify action before signing. Base units / 签名前请核对操作，金额为最小单位",
          JSON.stringify({
            network: CHAIN,
            owner,
            action: input.action,
            fee,
            nonce: next,
          }),
        );
        const password = await prompt();
        if (!password || res.destroyed) return fail(400, "cancelled");
        const key = unlock(wallet, password);
        check(addr(pubkey(key)) === owner, "wallet changed");
        const tx = actionTx(key, input.action, next);
        return send(await rpc("submit", { tx }));
      } finally {
        busy = false;
      }
    } catch {
      fail(400, "rejected");
    }
  });
  app.requestTimeout = 15000;
  app.maxConnections = 12;
  await new Promise((ok, no) => {
    app.once("error", no);
    app.listen(0, "127.0.0.1", ok);
  });
  host = "127.0.0.1:" + app.address().port;
  origin = "http://" + host;
  return {
    origin,
    close() {
      app.close();
      app.closeAllConnections();
    },
  };
}

export async function launch(cmd, a, b, prompt) {
  const peers = [];
  let web;
  const stop = () => {
    web?.close();
    for (const peer of peers) peer.stop();
  };
  try {
    let dir = a,
      wallet = b;
    if (cmd === "sandbox") {
      dir = join(a, "node1");
      wallet = join(a, "studio.qwallet");
      if (!existsSync(a))
        init(a, 3, b === undefined ? 47100 : Number(b), "line");
      for (let i = 1; i <= 3; i++) {
        const cfg = loadConfig(join(a, "node" + i));
        check(
          Object.values(cfg.peers).every((p) => p.host === "127.0.0.1"),
          "Sandbox requires a local roster / 沙盒仅限本地节点",
        );
      }
      if (!existsSync(wallet)) {
        console.error("Create a new test wallet / 创建测试钱包");
        newWallet(wallet, await prompt(true));
      }
      for (let i = 1; i <= 3; i++) {
        const peer = new Peer(join(a, "node" + i));
        peers.push(peer);
        await peer.start();
      }
    }
    web = await server(dir, wallet, prompt);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return {
      network: CHAIN,
      studio: web.origin,
      signing:
        "Confirm in this terminal. Enter a blank line to cancel. / 请在此终端确认，直接回车可取消。",
    };
  } catch (e) {
    stop();
    throw e;
  }
}
