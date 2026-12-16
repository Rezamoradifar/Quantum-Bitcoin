#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import {
  readFileSync,
  openSync,
  writeFileSync,
  closeSync,
  fsyncSync,
  unlinkSync,
  linkSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { feeFor, debit } from "./vm.mjs";
import { rehearsal } from "./readiness.mjs";
import { Peer, call } from "./peer.mjs";
import {
  CHAIN,
  V7,
  actionTx,
  fields,
  GENESIS,
  checkedAddress,
  readAddress,
  check,
  parseAmount,
  build,
  header,
  addr,
  pubkey,
  payment,
  verifyTx,
  sha,
} from "./protocol.mjs";
import { Ledger, checkBackup, restoreLedger } from "./ledger.mjs";
import {
  init,
  loadConfig,
  walletAddress,
  newWallet,
  unlock,
} from "./identity.mjs";

process.umask(0o077);
const [cmd, a, b, c, d, hostList] = process.argv.slice(2);
const basicHelp = `QBX Core 0.6.0 · Private devnet only / 仅限私有开发测试网
node qbx6.mjs doctor
node qbx6.mjs init ROOT [COUNT=3] [FIRST_PORT=46100] [discovery|line|isolated] [HOSTS.json]
node qbx6.mjs serve DIR
node qbx6.mjs wallet NEW_FILE
node qbx6.mjs address FILE
node qbx6.mjs check-address ADDRESS
node qbx6.mjs send DIR FILE TO AMOUNT
node qbx6.mjs review-payment DIR PLAN.json
node qbx6.mjs sign-payment FILE PLAN.json NEW_SIGNED.json
node qbx6.mjs relay-payment DIR SIGNED.json APPROVAL
node qbx6.mjs mine DIR ADDRESS
node qbx6.mjs status|pool|audit|backup-space|backup DIR
node qbx6.mjs report ROOT
node qbx6.mjs rehearse ROOT
node qbx6.mjs inspect ROOT
node qbx6.mjs balance DIR ADDRESS
node qbx6.mjs receipt DIR TXID
node qbx6.mjs block DIR HEIGHT
node qbx6.mjs export DIR NEW_FILE
node qbx6.mjs checkpoint DIR NEW_FILE [HEIGHT]
node qbx6.mjs check-backup FILE [SHA256]
node qbx6.mjs restore EMPTY_NODE_DIR BACKUP [SHA256]
Use a new wallet. Never enter real keys. / 请新建测试钱包，切勿输入真实密钥。`;
const help = V7
  ? basicHelp
      .replaceAll("qbx6", "qbx7")
      .replace("0.6.0", "0.7.0")
      .replace("46100", "47100") +
    `
node qbx7.mjs sandbox ROOT [FIRST_PORT=47100]
node qbx7.mjs studio DIR FILE
node qbx7.mjs quote REQUEST.json
node qbx7.mjs apply DIR FILE REQUEST.json
node qbx7.mjs state DIR [PREFIX] [AFTER]
Fees in base units / 手续费以最小单位计`
  : basicHelp;
function request(file) {
  check(V7, "Core 0.7 required");
  const raw = readFileSync(file, "utf8");
  check(raw.length < 4096, "request size");
  const data = JSON.parse(raw);
  fields(data, ["network", "action"]);
  check(data.network === CHAIN, "wrong network");
  const fee = feeFor(data.action);
  return { ...data, fee, debit: debit({ ...data, fee }) };
}
async function prompt(twice = false) {
  check(
    process.stdin.isTTY && process.stderr.isTTY,
    "interactive terminal required / 需要交互式终端",
  );
  const out = new Writable({
    write(_chunk, _enc, done) {
      done();
    },
  });
  const r = createInterface({
    input: process.stdin,
    output: out,
    terminal: true,
    historySize: 0,
  });
  r.on("SIGINT", () => {
    r.close();
    process.exit(130);
  });
  async function ask(msg) {
    process.stderr.write(msg + " ");
    const v = await r.question("");
    process.stderr.write("\n");
    return v;
  }
  try {
    const s = await ask("Test wallet passphrase / 测试钱包口令");
    if (twice)
      check(
        s === (await ask("Repeat / 请再次输入")),
        "passphrases differ / 口令不一致",
      );
    return s;
  } finally {
    r.close();
  }
}
async function writeNew(file, produce, beforeLink) {
  check(file, "Output file required / 请指定输出文件");
  const tmp = file + "." + randomUUID() + ".partial",
    fd = openSync(tmp, "wx", 0o600);
  try {
    const line = (o) => writeFileSync(fd, JSON.stringify(o) + "\n");
    const result = await produce(line);
    fsyncSync(fd);
    if (beforeLink) await beforeLink(result);
    linkSync(tmp, file);
    return result;
  } finally {
    closeSync(fd);
    unlinkSync(tmp);
  }
}
async function exportChain(dir, file) {
  return writeNew(
    file,
    async (line) => {
      const { head } = await call(dir, { cmd: "status" });
      line({
        network: CHAIN,
        genesis: GENESIS.id,
        height: head.height,
        hash: head.id,
      });
      const anchor = { height: head.height, hash: head.id };
      let cursor = GENESIS;
      while (cursor.height < anchor.height) {
        const blocks = await call(dir, {
          cmd: "export-page",
          after: cursor.height,
          ...anchor,
        });
        check(
          Array.isArray(blocks) &&
            blocks.length > 0 &&
            blocks.length <= 64 &&
            blocks.length <= anchor.height - cursor.height,
          "Invalid export page / 导出分页无效",
        );
        for (const block of blocks) {
          cursor = header(block, cursor);
          line(block);
        }
      }
      check(
        cursor.id === anchor.hash,
        "Chain changed during export / 导出期间主链已切换",
      );
      return anchor;
    },
    async ({ height, hash }) => {
      // A reorg can displace an otherwise consistent last page during fsync.
      // Normal growth past the chosen height is safe.
      const point = await call(dir, { cmd: "checkpoint", height });
      check(
        point.height === height &&
          point.hash === hash &&
          point.network === CHAIN,
        "Chain changed during export / 导出期间主链已切换",
      );
    },
  );
}
function doctor() {
  const openssl = execFileSync("openssl", ["version"], {
    encoding: "utf8",
  }).trim();
  const python = execFileSync("python3", ["--version"], {
    encoding: "utf8",
  }).trim();
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  verifyTx(payment(key, sha("qbx local dry run"), 1, 0));
  const dir = mkdtempSync(join(tmpdir(), "qbx-preflight-"));
  let sqlite;
  try {
    const db = new Ledger(join(dir, "check.sqlite"));
    try {
      sqlite = db.stmt("select sqlite_version() as v").get().v;
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return {
    network: CHAIN,
    genesis: GENESIS.id,
    node: process.version,
    openssl,
    python,
    sqlite,
    signVerify: "ML-DSA-87 OK",
  };
}
// Query the local control endpoints only. No raw config, lastError, certificates,
// host names, accounts or directory names are copied into a status report.
async function sample(root, inspect = false) {
  const pools = new Map();
  let blocks;
  check(root, "cluster folder required / 需要集群目录");
  const cfg = loadConfig(join(root, "node1"));
  const names = Object.keys(cfg.peers).sort(
    (a, b) => Number(a.slice(4)) - Number(b.slice(4)),
  );
  const nodes = await Promise.all(
    names.map(async (name) => {
      const dir = join(root, name);
      try {
        const current = loadConfig(dir);
        check(
          current.id === name &&
            current.peers.node1.pin === cfg.peers.node1.pin &&
            current.peers[name].pin === cfg.peers[name].pin,
          "roster",
        );
        const s = await call(
          dir,
          inspect
            ? { cmd: "inspect", history: name === "node1" }
            : { cmd: "status" },
          3500,
        );
        check(s.network === CHAIN && s.node === name && s.resources, "status");
        const { rss, peakKiB, ledgerBytes } = s.resources;
        if (inspect) {
          check(Array.isArray(s.ids) && s.pending === s.ids.length, "snapshot");
          pools.set(name, new Set(s.ids));
          if (name === "node1") blocks = s.blocks;
        }
        return {
          name,
          online: true,
          height: s.head.height,
          hash: s.head.id,
          peers: s.peers.map((p) => p.id).sort(),
          pending: s.pending,
          errors: s.stats.errors,
          reconnects: s.stats.reconnects,
          uptime: s.uptime,
          rss,
          peakKiB,
          ledgerBytes,
        };
      } catch {
        return { name, online: false };
      }
    }),
  );
  const report = {
    format: "QBX-status-1",
    network: CHAIN,
    at: Math.floor(Date.now() / 1000),
    nodes,
  };
  if (!inspect) return report;
  check(
    nodes[0].online && blocks,
    "Start node1 to inspect the chain / 请先启动 node1",
  );
  const pending = Array.from(pools.get("node1"), (id) => ({
    id,
    seen: nodes.filter((n) => n.online && pools.get(n.name)?.has(id)).length,
  }));
  return { format: "QBX-explorer-1", report, blocks, pending };
}
async function main() {
  const rpc = (cmd, opts = {}) =>
    call(
      a,
      { cmd, ...opts },
      cmd === "audit" || cmd === "backup" ? 120000 : 12000,
    );
  switch (cmd) {
    case "doctor":
      return doctor();
    case "init":
      return init(
        a,
        b === undefined ? 3 : Number(b),
        c === undefined ? (V7 ? 47100 : 46100) : Number(c),
        d,
        hostList === undefined
          ? undefined
          : JSON.parse(readFileSync(hostList, "utf8")),
      );
    case "serve": {
      const p = new Peer(a);
      await p.start();
      const close = () => p.stop();
      process.once("SIGTERM", close);
      process.once("SIGINT", close);
      return {
        node: p.id,
        network: CHAIN,
        height: p.db.head.height,
        ready: true,
      };
    }
    case "wallet":
      return { address: newWallet(a, await prompt(true)) };
    case "address": {
      const address = walletAddress(a);
      return { address, checked: checkedAddress(address) };
    }
    case "check-address": {
      const address = readAddress(a);
      return {
        network: CHAIN,
        address,
        checked: checkedAddress(address),
        checksumVerified: a.includes(":"),
      };
    }
    case "sandbox":
    case "studio":
      check(V7, "Core 0.7 required");
      return (await import("./studio.mjs")).launch(cmd, a, b, prompt);
    case "quote":
      return request(a);
    case "state":
      check(V7, "Core 0.7 required");
      return rpc("state", { prefix: b, after: c });
    case "apply": {
      const plan = request(c),
        from = walletAddress(b);
      const { spendable, next } = await rpc("balance", { address: from });
      check(spendable >= plan.debit, "insufficient available test balance");
      console.error(
        "Review before signing · base units / 签名前核对 · 最小单位",
        JSON.stringify({ ...plan, from, nonce: next }),
      );
      const key = unlock(b, await prompt());
      check(addr(pubkey(key)) === from, "wallet changed");
      const tx = actionTx(key, plan.action, next);
      return { ...(await rpc("submit", { tx })), fee: tx.fee };
    }
    case "review-payment":
      check(process.argv.length === 5, "review-payment DIR PLAN.json");
      return (await import("./wallet-pay.mjs")).reviewPayment(b, rpc);
    case "sign-payment":
      check(process.argv.length === 6, "sign-payment FILE PLAN.json NEW_SIGNED.json");
      return (await import("./wallet-pay.mjs")).signPayment(a, b, c, prompt, writeNew);
    case "relay-payment":
      check(process.argv.length === 6, "relay-payment DIR SIGNED.json APPROVAL");
      return (await import("./wallet-pay.mjs")).relayPayment(b, c, rpc);
    case "send": {
      const recipient = readAddress(c),
        amount = parseAmount(d),
        from = walletAddress(b);
      const { spendable, next } = await rpc("balance", { address: from });
      const fee = V7 ? feeFor(["pay", recipient, amount]) : 0;
      if (V7) console.error("Fee · base units / 手续费 · 最小单位", fee);
      check(spendable >= amount + fee, "insufficient available test balance");
      const key = unlock(b, await prompt());
      check(addr(pubkey(key)) === from, "wallet changed");
      return rpc("submit", { tx: payment(key, recipient, amount, next) });
    }
    case "mine": {
      const miner = readAddress(b);
      const { parent, txs } = await rpc("template");
      return rpc("publish", { block: build(parent, miner, txs) });
    }
    case "rehearse": {
      check(b === undefined, "Unexpected argument / 参数过多");
      const result = await rehearsal(a);
      if (!result.passed) process.exitCode = 2;
      return result;
    }
    case "report":
      return sample(a);
    case "inspect":
      return sample(a, true);
    case "status":
    case "audit":
    case "pool":
    case "backup-space":
    case "backup":
      return rpc(cmd);
    case "balance":
      return rpc(cmd, { address: readAddress(b) });
    case "receipt":
      return rpc(cmd, { id: b });
    case "block":
      return rpc(cmd, { height: Number(b) });
    case "checkpoint": {
      check(
        d === undefined &&
          (c === undefined ||
            (/^(0|[1-9][0-9]*)$/.test(c) && Number.isSafeInteger(Number(c)))),
        "Invalid checkpoint height / 检查点高度无效",
      );
      return writeNew(b, async (line) => {
        const point = await rpc(
          cmd,
          c === undefined ? {} : { height: Number(c) },
        );
        line(point);
        return point;
      });
    }
    case "export":
      return exportChain(a, b);
    case "check-backup":
      check(c === undefined, "Unexpected argument / 参数过多");
      return checkBackup(a, b);
    case "restore":
      check(d === undefined, "Unexpected argument / 参数过多");
      loadConfig(a);
      return restoreLedger(a, b, c);
    case undefined:
    case "--help":
    case "help":
      return help;
    default:
      throw Error(help);
  }
}
try {
  const r = await main();
  console.log(typeof r === "string" ? r : JSON.stringify(r, null, 2));
} catch (e) {
  console.error("QBX · " + e.message);
  process.exitCode = 1;
}
