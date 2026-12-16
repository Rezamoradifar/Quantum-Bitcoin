"use client";
import {
  useEffect,
  useState,
  useRef,
  useCallback,
  createContext,
  useContext,
} from "react";
import {
  Blocks,
  Gauge,
  ScanLine,
  Box,
  Activity,
  BookOpen,
  Download,
  Pickaxe,
  Wallet,
  LockKeyhole,
  Network,
  Menu,
  Copy,
  Check,
  CircleCheck,
  X,
  CircleAlert,
  Fingerprint,
  FileCheck2,
  Cpu,
  Coins,
  QrCode,
  RefreshCw,
  ChevronDown,
  KeyRound,
  Eye,
  EyeOff,
  Globe2,
  LayoutGrid,
  ShieldCheck,
  History,
  Send,
  HardDrive,
  Plus,
  Upload,
} from "lucide-react";
import {
  Station,
  BackupCheck,
  RequestCode,
  TransferDraft,
  useBook,
  Contacts,
} from "./Station";
import { inspectSigned, checkedSubmission } from "../core/signed-payment.mjs";
import { parseRequest, receipt } from "../core/station.mjs";
import { LedgerView, SearchBox, HomeLatest, BlockExtras } from "./LedgerView";
import { Pulse } from "./Pulse";
import { Domains } from "./Domains";
import { entryRoute } from "../core/domains.mjs";
import { CoreExplorer, CoreSearch } from "./CoreExplorer";
import { Downloads, MiningLinks, StudioLink } from "./Downloads";
import { selfCheck } from "../core/selfcheck.mjs";
import Seal, { Mark } from "./Seal";
import { Instrument } from "./Instrument";
import {
  addressFromHex,
  readAddress,
  checkedAddress,
  NETWORK,
  format,
  units,
  reward,
  mine,
  template,
  replay,
  blockId,
  txid,
  PERIOD,
} from "../core/network.mjs";
import {
  watchPasswords,
  clearPasswords,
  beginAction,
} from "../core/privacy.mjs";
import { createVault, openVault, checkVault, sign } from "../core/vault.mjs";
const Context = createContext(null);
const useApp = () => useContext(Context);
const storage = "qbx.v5.wallets";
const short = (v, n = 9) => (v ? v.slice(0, n) + "…" + v.slice(-n) : "—");
const localBuild = typeof __QBX_NODE__ !== "undefined" && __QBX_NODE__;
const pages = [
  "live",
  "explorer",
  "mining",
  "network",
  "downloads",
  "home",
  "protocol",
  "domains",
  "wallet",
];
const errors = {
  "Invalid request code": "收款请求无效，请使用测试网 0.5 版请求码。",
  "Backup belongs to a different wallet": "这份备份属于其他钱包。",
  "Invalid address": "请输入 qbx5 地址或 64 位十六进制地址。",
  "Address checksum or network mismatch": "地址校验码或网络不匹配。",
  "Invalid amount": "请输入大于零的金额，最多保留 8 位小数。",
  "Password cleared. Enter it again to continue.":
    "密码已清除，请重新输入以继续。",
  "Action cancelled while the page was hidden.": "页面转入后台，操作已取消。",
  "Review this transfer again.": "请重新核对这笔转账。",
  "Incorrect password or damaged backup": "密码错误或备份文件已损坏。",
  "Invalid backup": "备份文件无效。",
  "Use at least 12 characters": "密码至少需要 12 个字符。",
  "Insufficient balance": "余额不足。",
  "Self transfer": "收款地址与付款地址不能相同。",
  "Wrong nonce": "钱包状态已变更，请检查历史记录后再签名。",
  "Stale block": "链上已有新区块，请重新尝试。",
  "Mining stopped": "挖矿已停止。",
  "Node unavailable": "无法连接节点。",
  "Invalid search": "请输入区块高度、地址或完整哈希。",
  "Passwords do not match": "两次输入的密码不一致。",
  "Storage unavailable": "本机存储不可用。",
  "Invalid timestamp": "请检查设备时间，稍后再试。",
  "Submission unknown. Check history before retrying.":
    "无法确认是否已提交，请先检查历史记录再重试。",
  "Chain mismatch": "区块链与节点数据不一致。",
  "Invalid block": "区块无效。",
  "Invalid units": "单位数量无效。",
  "Invalid proof": "工作量证明无效。",
  "Invalid difficulty": "区块难度无效。",
  "Invalid signature": "签名无效。",
  "Invalid transfer": "转账无效。",
  "Invalid chain": "区块链无效。",
  "Invalid schema": "数据格式无效。",
  "Invalid height": "区块高度无效。",
  "Limit exceeded": "超出限制。",
  "Invalid JSON file": "JSON 文件无效。",
  "16 MiB limit": "文件大小上限为 16 MiB。",
  "Maximum file size is 16 MiB": "文件大小上限为 16 MiB。",
  "File unavailable": "无法读取文件。",
  "Try again": "请重试。",
};
function preferredLanguage() {
  const forced = new URLSearchParams(location.search)
    .get("lang")
    ?.toLowerCase();
  if (forced === "zh" || forced === "zh-cn") return true;
  if (forced === "en") return false;
  try {
    return localStorage.getItem("qbx.lang") === "zh-CN";
  } catch {
    return false;
  }
}
async function api(params = {}, block) {
  const r = await fetch("/api/chain?" + new URLSearchParams(params), {
    cache: "no-store",
    mode: "same-origin",
    redirect: "error",
    referrerPolicy: "same-origin",
    signal: AbortSignal.timeout(22000),
    ...(block
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-QBX-Network": NETWORK,
          },
          body: JSON.stringify(block),
        }
      : {}),
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw Error("Node unavailable");
  }
  if (!r.ok || (!block && data.network !== NETWORK))
    throw Error(data.error || "Node unavailable");
  return data;
}
// Shared by the hosted dashboard and the offline node UI.
async function refreshFeed({ requestRef, cached, dashboard, id, update, status }, manual) {
  const requests = requestRef.current;
  const seq = ++requests.latest;
  try {
    const current = cached.current;
    const reuse =
      dashboard &&
      !manual &&
      current &&
      Date.now() - current.snapshotAt < 60000;
    const request = dashboard
      ? { view: "live", ...(reuse ? { known: current.tip.hash } : {}) }
      : id
        ? { account: id }
        : {};
    const data = await api(request);
    if (seq !== requests.latest) return;
    if (dashboard) {
      const checkedAt = Date.now();
      if (data.unchanged && (!reuse || data.tip.hash !== current.tip.hash))
        throw Error("Chain mismatch");
      const next = data.unchanged
        ? { ...current, checkedAt }
        : { ...data, checkedAt, snapshotAt: checkedAt };
      if (
        !next.overview ||
        !Array.isArray(next.rows) ||
        next.rows.length !== Math.min(65, next.tip.height) ||
        (next.rows.length && next.rows[0].hash !== next.tip.hash)
      )
        throw Error("Chain mismatch");
      cached.current = next;
      update(next);
    } else update(data);
    status(true);
  } catch {
    if (seq === requests.latest) status(false);
  }
}

function save(name, data) {
  download(name, JSON.stringify(data), "application/json");
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
function CopyValue({ value, compact = false }) {
  const { t } = useApp();
  const [done, set] = useState(false);
  const ref = useRef();
  return (
    <button
      type="button"
      className={"copy " + (compact ? "compact" : "")}
      title={t("Copy", "复制")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 1800);
        } catch {
          window.prompt(t("Copy this value", "复制此内容"), value);
        }
      }}
    >
      <bdi ref={ref} dir="ltr">
        {compact ? short(value, 7) : value}
      </bdi>
      {done ? <Check size={17} /> : <Copy size={17} />}
    </button>
  );
}
function Notice({ bad = false, children }) {
  if (!children) return null;
  return (
    <div
      role={bad ? "alert" : "status"}
      className={"notice" + (bad ? " error" : "")}
    >
      {bad ? <CircleAlert /> : <CircleCheck />}
      <div>{children}</div>
    </div>
  );
}
function Title({ kicker, title, desc, motif = "nodes" }) {
  return (
    <div className="title q-section">
      <Instrument kind={motif} />
      <div className="eyebrow">{kicker}</div>
      <h1>{title}</h1>
      {desc && <p>{desc}</p>}
    </div>
  );
}
function barLink(q) {
  return "#explorer/" + encodeURIComponent(q);
}
function Stats() {
  const { t, tip } = useApp();
  return (
    <section className="stats">
      {[
        [
          Blocks,
          t("Block height", "区块高度"),
          tip?.height.toLocaleString("en-US"),
        ],
        [
          Coins,
          t("Issued supply", "已发行总量"),
          tip ? format(tip.supply) : null,
          "QBX",
        ],
        [
          Pickaxe,
          t("Next reward", "下一区块奖励"),
          tip ? format(reward(tip.height + 1)) : null,
          "QBX",
        ],
        [Cpu, t("Difficulty", "挖矿难度"), tip?.next, t("bits", "位")],
      ].map(([Icon, label, num, unit]) => (
        <div key={label}>
          <Icon />
          <div>
            <small>{label}</small>
            <strong dir="ltr">
              {num ?? "—"} {unit && <em>{unit}</em>}
            </strong>
          </div>
        </div>
      ))}
    </section>
  );
}
function normalizeNumber(value) {
  return value
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10))
    .replace("．", ".")
    .replace(/[\u06f0-\u06f9\u0660-\u0669]/g, (d) =>
      String(d.charCodeAt(0) % 16),
    )
    .replace("\u066b", ".");
}
function AddressCheck() {
  const { t } = useApp();
  const [input, setInput] = useState("");
  const raw = input.trim();
  let checked = "";
  if (raw) {
    try {
      checked = checkedAddress(readAddress(raw));
    } catch {
      // Only display a result for a valid address on this network.
    }
  }
  return (
    <details className="address-check">
      <summary>
        <ShieldCheck size={19} />
        {t("Check a receiving address", "核对收款地址")}
      </summary>
      <p>
        {t(
          "Use a public QBX 0.5 address only. The checksum catches typing errors. Confirm the owner separately.",
          "仅输入 QBX 0.5 公开地址。校验码可以发现输入错误，请另行确认收款人身份。",
        )}
      </p>
      <label>
        {t("Public test address", "公开测试地址")}
        <input
          dir="ltr"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          maxLength={150}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t(
            "qbx5 address or 64 hex digits",
            "qbx5 地址或 64 位十六进制字符",
          )}
        />
      </label>
      {raw && (
        <Notice bad={!checked}>
          {!checked
            ? t(
                "Invalid QBX 0.5 address. Check the network and checksum.",
                "QBX 0.5 地址无效。请检查网络和校验码。",
              )
            : raw.includes(":")
              ? t(
                  "QBX 0.5 network and checksum verified.",
                  "QBX 0.5 网络和校验码已通过验证。",
                )
              : t(
                  "This raw address has no network or checksum. Confirm it before using the qbx5 version below.",
                  "此原始地址不含网络信息或校验码。请先核对，再使用下面的 qbx5 地址。",
                )}
        </Notice>
      )}
      {checked && <CopyValue value={checked} />}
    </details>
  );
}
function SecurityChecks() {
  const { t } = useApp();
  const [results, setResults] = useState({});
  const active = useRef(null);
  const running = Object.values(results).includes("running");
  const count = Object.values(results).filter((r) => r === "passed").length;
  useEffect(() => () => active.current?.abort(), []);
  async function run() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setResults({});
    try {
      await selfCheck(
        (key, value) => setResults((old) => ({ ...old, [key]: value })),
        controller.signal,
      );
    } finally {
      active.current = null;
    }
  }
  const checks = [
    [
      "signature",
      Fingerprint,
      "ML-DSA-87",
      t("Transfer signatures", "转账签名"),
      t(
        "Sign a sample transfer and check that changing its amount invalidates the signature.",
        "签署示例转账，验证金额改变后签名是否失效。",
      ),
    ],
    [
      "backup",
      LockKeyhole,
      "AES-256-GCM",
      t("Encrypted backups", "加密备份"),
      t(
        "Restore a test wallet and check that an altered backup is rejected.",
        "恢复测试钱包，并验证被修改的备份会被拒绝。",
      ),
    ],
    [
      "block",
      Box,
      "SHA3-512",
      t("Block verification", "区块验证"),
      t(
        "Replay a test block and check that changing its proof makes the block invalid.",
        "重放测试区块，验证更改工作量证明后区块是否失效。",
      ),
    ],
  ];
  return (
    <section className="security" aria-labelledby="security-title">
      <div className="split">
        <h2 id="security-title">{t("Security checks", "安全检查")}</h2>
        <button className="btn check-cta" disabled={running} onClick={run}>
          <ScanLine />
          {running
            ? t("Checking…", "正在检查…")
            : Object.keys(results).length
              ? t("Run again", "重新检查")
              : t("Run checks", "运行检查")}
        </button>
      </div>
      <div className="security-grid">
        {checks.map(([key, Icon, algorithm, title, description]) => (
          <div className="check-item" key={key}>
            <div className="check-top">
              <Icon aria-hidden="true" />
              <strong>{algorithm}</strong>
              {results[key] && (
                <span className={"outcome " + results[key]}>
                  {results[key] === "running"
                    ? t("Running", "进行中")
                    : results[key] === "passed"
                      ? t("Passed", "通过")
                      : t("Failed", "未通过")}
                </span>
              )}
            </div>
            <h3>{title}</h3>
            <p>{description}</p>
          </div>
        ))}
      </div>
      <div className="check-note">
        <span role="status">
          {running ? (
            t("Running local checks…", "正在本地检查…")
          ) : Object.keys(results).length ? (
            <>
              {count} / 3{" "}
              {t(
                "checks passed on this device. These tests are not a security audit.",
                "项检查在本机通过。此测试不能替代安全审计。",
              )}
            </>
          ) : (
            t(
              "Uses temporary data on this device. Your wallet stays untouched.",
              "仅在此设备上使用临时数据，不会访问你的钱包。",
            )
          )}
        </span>
        <a className="link" href="#protocol">
          <FileCheck2 />
          {t("Review protocol", "查看协议")}
        </a>
      </div>
      <AddressCheck />
    </section>
  );
}

function Home() {
  const { t, zh, feed, tip } = useApp();
  return (
    <main>
      <section className="hero">
        <div className="wrap intro">
          <div className="heroCopy">
            <div className="eyebrow">
              <ShieldCheck aria-hidden="true" size={20} />
              {t("Post-quantum signatures", "后量子数字签名")}
            </div>
            <h1>
              {t("Quantum", "量子")}
              {t(" ", "")}
              <span>{t("Bitcoin", "比特币")}</span>
            </h1>
            <p>
              {t(
                "Sign with ML-DSA-87, keep your keys on your device and verify every block on the QBX private testnet.",
                "在 QBX 私有测试网上使用 ML-DSA-87 签名。密钥保留在你的设备上，每个区块都可独立验证。",
              )}
            </p>
            <div className="actions">
              <a className="btn primary" href="#wallet">
                <Wallet />
                {t("Open wallet", "打开钱包")}
              </a>
              <a className="btn ghost" href="#explorer">
                <Blocks />
                {t("Explore blocks", "浏览区块")}
              </a>
            </div>
            <small className="test-note">
              {t(
                "Test QBX has no monetary value.",
                "测试币 QBX 没有货币价值。",
              )}
            </small>
          </div>
          <Seal />
        </div>
      </section>
      <div className="wrap home">
        <Stats />
        {!localBuild && <StudioLink t={t} zh={zh} />}
        <SecurityChecks />
        <section className="lx lx-home">
          <div className="split">
            <h2>{t("QBX Explorer", "QBX 区块浏览器")}</h2>
            <a href="#explorer" className="link">
              {t("View explorer", "查看区块浏览器")}
            </a>
          </div>
          <SearchBox t={t} normalizeNumber={normalizeNumber} />
          {tip && <HomeLatest api={api} t={t} tip={tip} rows={feed.rows} />}
        </section>
        <div className="networkstrip">
          <a className="link" href="#network">
            <Activity />
            {t("Network activity", "网络动态")}
          </a>
          <a className="link" href="#network/peers">
            <Network />
            {t("Core peers", "核心节点")}
          </a>
          <a className="link" href="#network/guide">
            <BookOpen />
            {t("Quick start", "快速入门")}
          </a>
        </div>
      </div>
    </main>
  );
}
function BlockDetail({ row: r, block: b }) {
  const { t, tip } = useApp();
  const [checked, verify] = useState(null);
  function check() {
    try {
      receipt(r, b, tip);
      verify(true);
    } catch {
      verify(false);
    }
  }
  return (
    <section className="panel">
      <div className="split">
        <h2>
          {t("Block", "区块")} #{b.height}
        </h2>
        <button
          className="btn outline"
          onClick={() => save("QBX-" + b.height + ".json", b)}
        >
          <Download />
          {t("JSON", "JSON")}
        </button>
      </div>
      <BlockExtras row={r} block={b} tip={tip} t={t} />
      <dl>
        {[
          [t("Hash", "哈希"), r.hash],
          [t("Previous hash", "上一区块哈希"), b.prev],
          [t("Miner", "矿工"), b.miner],
          [t("Reward", "区块奖励"), format(reward(b.height)) + " QBX"],
          [t("Time UTC", "时间（UTC）"), new Date(b.time * 1000).toISOString()],
          [t("Nonce", "随机数"), b.nonce],
          [t("Work bits", "难度位数"), b.bits],
          [t("Confirmations", "确认数"), tip.height - b.height + 1],
          ...(b.tx
            ? [
                [t("Transaction ID", "交易 ID"), r.txid],
                [t("Sender", "发送方"), r.sender],
                [t("Recipient", "接收方"), r.recipient],
                [t("Amount", "金额"), format(r.amount) + " QBX"],
                [t("Signature", "签名"), "ML-DSA-87"],
              ]
            : []),
        ].map(([key, v]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>
              {typeof v === "string" && v.length >= 64 ? (
                <CopyValue value={v} />
              ) : (
                <bdi dir="ltr">{v}</bdi>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="actions">
        <button className="btn primary" onClick={check}>
          <ShieldCheck />
          {b.tx
            ? t("Check proof & signature", "验证工作量及签名")
            : t("Check proof", "验证工作量")}
        </button>
        {checked === true && (
          <button
            className="link"
            onClick={() => {
              try {
                save(
                  "QBX-test-receipt-" + r.height + ".json",
                  receipt(r, b, tip),
                );
              } catch {
                verify(false);
              }
            }}
          >
            <Download />
            {t("Test receipt", "测试回执")}
          </button>
        )}
      </div>
      {checked !== null && (
        <Notice bad={!checked}>
          {checked
            ? t(
                "Block proof and any included signature match. Replay the chain to check balances and ordering.",
                "区块工作量及所含签名验证通过。请重放区块链以验证余额与顺序。",
              )
            : t(
                "The local check failed. Refresh the block before proceeding.",
                "本地验证失败。请先刷新区块。",
              )}
        </Notice>
      )}
      <div className="actions">
        <a className="link" href={barLink(r.miner)}>
          {t("Miner history", "矿工历史")}
        </a>
        {b.tx && (
          <>
            <a className="link" href={barLink(r.sender)}>
              {t("Sender history", "发送方历史")}
            </a>
            <a className="link" href={barLink(r.recipient)}>
              {t("Recipient history", "收款方历史")}
            </a>
          </>
        )}
      </div>
      <hr />
      {b.height > 1 && (
        <a className="link" href={barLink(b.height - 1)}>
          {t("Previous block", "上一区块")}
        </a>
      )}{" "}
      {tip.height > b.height && (
        <a className="link" href={barLink(b.height + 1)}>
          {t("Next block", "下一区块")}
        </a>
      )}
    </section>
  );
}
function Explorer({ query }) {
  const { t, zh, tip, refresh, explain } = useApp();
  return (
    <LedgerView
      {...{
        t,
        zh,
        tip,
        refresh,
        explain,
        query,
        normalizeNumber,
        api,
        CopyValue,
        Notice,
        BlockDetail,
        Verifier,
        save,
        download,
      }}
    />
  );
}
function Verifier() {
  const { t, explain } = useApp(),
    [result, set] = useState(null),
    [err, error] = useState(""),
    [busy, wait] = useState(false);
  async function verify(file) {
    wait(true);
    set(null);
    error("");
    try {
      let blocks = [],
        target;
      if (file) {
        if (file.size > 16777216) throw Error("16 MiB limit");
        blocks = JSON.parse(await file.text());
      } else {
        let size = 0;
        do {
          const page = await api({ after: String(blocks.length) });
          target ??= page.tip;
          if (!page.blocks.length && blocks.length < target.height)
            throw Error("Chain mismatch");
          size += JSON.stringify(page.blocks).length;
          if (size > 16777216) throw Error("16 MiB limit");
          blocks.push(...page.blocks.slice(0, target.height - blocks.length));
        } while (blocks.length < target.height);
      }
      const { tip } = replay(blocks);
      if (
        target &&
        (target.hash !== tip.hash ||
          target.work !== tip.work ||
          target.supply !== tip.supply)
      )
        throw Error("Chain mismatch");
      set({ tip, blocks, file: !!file });
    } catch (e) {
      error(
        e instanceof SyntaxError
          ? "Invalid JSON file"
          : e.message || "Try again",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="panel">
      <h3>
        <FileCheck2 />
        {t("Verify a chain", "验证区块链")}
      </h3>
      <p>
        {t(
          "Recompute proofs, signatures, balances and issuance on this device. Choose the active node or a v5 JSON snapshot up to 16 MiB.",
          "在本机重新计算工作量证明、余额和发行量，并验证签名。可以从当前节点读取数据，也可以使用不超过 16 MiB 的 v5 JSON 快照。",
        )}
      </p>
      <details>
        <summary>
          {t("Exchange blocks with the Python node", "与 Python 节点交换区块")}
        </summary>
        <p>
          {t(
            "Verify and download a snapshot. Use the node package to extend it by one block, then check the new file here and review it before submission.",
            "验证并下载快照。使用节点程序在快照后添加一个区块，再在此检查新文件，核对内容后提交。",
          )}
        </p>
        <pre dir="ltr">
          python3 qbx.py extend snapshot.json ADDRESS next.json
        </pre>
        <a className="link" href="#protocol">
          {t("Node package", "节点软件包")}
        </a>
      </details>
      <div className="actions">
        <button disabled={busy} className="btn dark" onClick={() => verify()}>
          {busy
            ? t("Checking…", "正在验证…")
            : t("Verify live chain", "验证当前链")}
        </button>
        <label className="btn outline">
          <Upload />
          {t("Check a file", "检查文件")}
          <input
            className="visually"
            type="file"
            accept=".json"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files[0];
              if (f) verify(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <Notice bad>{explain(err)}</Notice>
      {result && (
        <>
          <Notice>
            {result.tip.height
              ? t("Verified blocks", "已验证区块数") + " • " + result.tip.height
              : t(
                  "Empty ledger. No proofs or signatures to check yet.",
                  "账本为空，暂时没有可验证的工作量证明或签名。",
                )}
          </Notice>
          {result.tip.height > 0 && <CopyValue value={result.tip.hash} />}
          <button
            className="link"
            onClick={() =>
              save("QBX-v5-" + result.tip.height + ".json", result.blocks)
            }
          >
            {t("Download snapshot", "下载快照")}
          </button>
          <Extension result={result} key={result.tip.hash} />
        </>
      )}
    </div>
  );
}
function Password({ name, label, existing = false }) {
  return (
    <label>
      {label}
      <input
        required
        type="password"
        dir="auto"
        minLength={12}
        maxLength={256}
        name={name}
        autoComplete={existing ? "current-password" : "new-password"}
        placeholder="••••••••••••"
      />
    </label>
  );
}
function usePrivateForm(mode, error) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    return watchPasswords(ref.current, () =>
      error("Password cleared. Enter it again to continue."),
    );
  }, [mode, error]);
  return ref;
}
function PrivacyNote() {
  const { t } = useApp();
  return (
    <small className="privacy-note">
      <ShieldCheck size={17} />
      {t(
        "Password fields clear when you leave this tab or after two minutes without input.",
        "切换到其他标签页或两分钟内没有输入时，密码栏会自动清空。",
      )}
    </small>
  );
}
function Setup({ close, canCancel }) {
  const { t, select, explain } = useApp();
  const [importing, change] = useState(false),
    [busy, wait] = useState(false),
    [err, error] = useState("");
  const formRef = usePrivateForm(importing, error);
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = new FormData(form);
    const action = beginAction();
    clearPasswords(form);
    wait(true);
    error("");
    try {
      const pass = fields.get("password");
      let vault;
      if (importing) {
        const f = fields.get("file");
        if (!f?.size || f.size > 3000) throw Error("Invalid backup");
        try {
          vault = checkVault(JSON.parse(await f.text()));
        } catch {
          throw Error("Invalid backup");
        }
        if (!action.active())
          throw Error("Action cancelled while the page was hidden.");
        const pair = await openVault(vault, pass);
        pair.secretKey.fill(0);
      } else {
        if (pass !== fields.get("again")) throw Error("Passwords do not match");
        vault = await createVault(pass);
      }
      if (!action.active() || !form.isConnected)
        throw Error("Action cancelled while the page was hidden.");
      select(vault);
      form.reset();
      close();
    } catch (e) {
      error(
        e instanceof SyntaxError
          ? "Invalid JSON file"
          : e.message || "Try again",
      );
    } finally {
      action.close();
      wait(false);
    }
  }
  return (
    <div className="columns">
      <section className="panel">
        <div className="tabs">
          <button
            className={!importing ? "on" : ""}
            disabled={busy}
            onClick={() => {
              change(false);
              error("");
            }}
          >
            {t("Create wallet", "创建钱包")}
          </button>
          <button
            className={importing ? "on" : ""}
            disabled={busy}
            onClick={() => {
              change(true);
              error("");
            }}
          >
            {t("Restore backup", "恢复备份")}
          </button>
        </div>
        <form ref={formRef} key={String(importing)} onSubmit={submit}>
          {importing && (
            <label>
              {t("QBX encrypted backup (.json)", "QBX 加密备份（.json）")}
              <input type="file" name="file" required accept=".json" />
            </label>
          )}
          <Password
            name="password"
            label={
              importing
                ? t("Backup password", "备份密码")
                : t(
                    "New password · 12 characters minimum",
                    "新密码（至少 12 个字符）",
                  )
            }
            existing={importing}
          />
          {!importing && (
            <Password name="again" label={t("Confirm password", "确认密码")} />
          )}
          <PrivacyNote />
          <Notice bad>{explain(err)}</Notice>
          <div className="actions">
            <button type="submit" className="btn dark" disabled={busy}>
              <KeyRound />
              {busy
                ? t("Working…", "处理中…")
                : importing
                  ? t("Restore wallet", "恢复钱包")
                  : t("Create wallet", "创建钱包")}
            </button>
            {canCancel && (
              <button
                type="button"
                className="btn outline"
                disabled={busy}
                onClick={close}
              >
                {t("Cancel", "取消")}
              </button>
            )}
          </div>
        </form>
      </section>
      <aside className="panel tinted">
        <LockKeyhole />
        <h2>{t("Your keys stay here", "密钥保存在本机")}</h2>
        <p>
          {t(
            "Your browser stores an encrypted wallet. Save the backup file and keep its password separately. You need both to restore it on another device.",
            "浏览器会在本机保存加密钱包。请下载备份文件，并将密码单独保管。在其他设备上恢复钱包时，两者缺一不可。",
          )}
        </p>
        <p>
          {t(
            "There is no password reset. Use a fresh test password. Never enter a seed phrase or an existing private key.",
            "密码无法重置。请为测试钱包设置全新密码，切勿输入助记词或现有私钥。",
          )}
        </p>
      </aside>
    </div>
  );
}
function useProof() {
  const { t, refresh, explain } = useApp();
  const [busy, wait] = useState(false),
    [receipt, set] = useState(null),
    [err, error] = useState("");
  const run = useRef(false);
  useEffect(
    () => () => {
      run.current = false;
    },
    [],
  );
  async function submit(miner, transfer) {
    if (run.current) return false;
    const action = beginAction();
    const available = () => run.current && action.active();
    function requireActive() {
      if (!available())
        throw Error("Action cancelled while the page was hidden.");
    }
    run.current = true;
    wait(true);
    set(null);
    error("");
    try {
      miner = readAddress(miner);
      const { tip, account } = await api({ account: miner });
      requireActive();
      let tx = null;
      if (transfer) {
        if (
          account?.address !== miner ||
          transfer.from !== miner ||
          transfer.network !== NETWORK ||
          transfer.expires <= Date.now()
        )
          throw Error("Review this transfer again.");
        if (transfer.nonce !== account.nonce) throw Error("Wrong nonce");
        if (transfer.amount > account.balance)
          throw Error("Insufficient balance");
        if (transfer.signed) {
          tx = checkedSubmission(transfer, account);
        } else {
          if (transfer.vault.address !== miner) throw Error("Invalid address");
          const pair = await openVault(transfer.vault, transfer.takePassword());
          try {
            requireActive();
            tx = sign(pair, transfer.to, transfer.amount, account.nonce);
          } finally {
            pair.secretKey.fill(0);
          }
        }
      }
      const began = performance.now();
      const block = await mine(template(tip, miner, tx), available);
      const took = Math.max(1, Math.round(performance.now() - began));
      requireActive();
      let result;
      try {
        result = await api({}, block);
      } catch (submissionError) {
        const id = blockId(block);
        const found = await api({ q: id }).catch(() => null);
        refresh();
        if (!found?.block || found.rows[0].hash !== id) {
          if (!found)
            throw Error("Submission unknown. Check history before retrying.");
          throw submissionError;
        }
        result = found.rows[0];
      }
      if (
        result.hash !== blockId(block) ||
        result.txid !== (tx ? txid(tx) : null)
      )
        throw Error("Chain mismatch");
      set({ ...result, took, attempts: block.nonce + 1 });
      refresh();
      return true;
    } catch (e) {
      error(
        e instanceof SyntaxError
          ? "Invalid JSON file"
          : e.message || "Try again",
      );
      return false;
    } finally {
      action.close();
      run.current = false;
      wait(false);
    }
  }
  const info = (
    <>
      <Notice bad>{explain(err)}</Notice>
      {receipt && (
        <Notice>
          <a href={barLink(receipt.txid ?? receipt.hash)}>
            {t("View confirmed block", "查看已确认的区块")} #{receipt.height}
          </a>
          <CopyValue compact value={receipt.txid ?? receipt.hash} />
          <small>
            {receipt.attempts.toLocaleString("en-US")}{" "}
            {t("hash attempts", "次哈希计算")} · {receipt.took} ms
          </small>
          <a href="#live">{t("See live dashboard", "查看实时面板")}</a>
        </Notice>
      )}
    </>
  );
  return {
    info,
    busy,
    submit,
    clear: () => {
      set(null);
      error("");
    },
  };
}
function Payment({ v, account, book }) {
  const { t, tip, explain, all } = useApp();
  const proof = useProof();
  const [pending, review] = useState(null),
    [err, error] = useState("");
  const formRef = usePrivateForm(!!pending, error);
  useEffect(() => {
    if (!pending || proof.busy) return;
    function expire() {
      if (formRef.current) clearPasswords(formRef.current);
      review(null);
      error("Review this transfer again.");
    }
    if (!account || account.nonce !== pending.nonce || account.balance < pending.amount) {
      expire();
      return;
    }
    const timer = setTimeout(expire, Math.max(0, pending.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, account, proof.busy, formRef]);
  async function submit(e) {
    e.preventDefault();
    error("");
    const form = e.currentTarget;
    if (pending) {
      const takePassword = () => {
        const input = form.elements.namedItem("pass");
        if (!input?.value || !form.isConnected)
          throw Error("Password cleared. Enter it again to continue.");
        const value = input.value;
        input.value = "";
        return value;
      };
      try {
        if (
          await proof.submit(v.address, { ...pending, takePassword, vault: v })
        ) {
          form.reset();
          review(null);
        }
      } finally {
        clearPasswords(form);
      }
      return;
    }
    const fields = new FormData(form);
    proof.clear();
    try {
      const input = fields.get("to"),
        to = readAddress(input),
        amount = units(normalizeNumber(fields.get("amount")));
      if (to === v.address) throw Error("Self transfer");
      if (!account || amount > account.balance)
        throw Error("Insufficient balance");
      review({
        from: v.address,
        network: NETWORK,
        checked: input.includes(":"),
        to,
        amount,
        nonce: account.nonce,
        expires: Date.now() + 120000,
      });
    } catch (e) {
      error(
        e instanceof SyntaxError
          ? "Invalid JSON file"
          : e.message || "Try again",
      );
    }
  }
  return (
    <section className="panel">
      <h3>
        <Send />
        {t("Send test QBX", "发送测试 QBX")}
      </h3>
      {account?.balance === 0 && (
        <p>
          {t(
            "Mine one block to fund this wallet.",
            "挖出一个区块即可为此钱包获得测试币。",
          )}{" "}
          <a className="link" href="#mining">
            {t("Open mining", "前往挖矿")}
          </a>
        </p>
      )}
      {!pending && (
        <TransferDraft t={t} save={save} sender={v.address} fill={({ to, amount }) => {
          const fields = formRef.current.elements;
          fields.namedItem("to").value = to;
          fields.namedItem("amount").value = amount;
          fields.namedItem("request").value = "";
          error("");
          proof.clear();
          fields.namedItem("to").focus();
        }} />
      )}
      <form ref={formRef} onSubmit={submit}>
        <div hidden={!!pending}>
          {book.entries.some((x) => x.address !== v.address) && (
            <label className="saved-select">
              {t("Saved recipients", "已保存的收款人")}
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value)
                    formRef.current.elements.namedItem("to").value =
                      e.target.value;
                  e.target.value = "";
                  error("");
                  proof.clear();
                }}
              >
                <option value="">
                  {t("Choose a saved address", "选择已保存的地址")}
                </option>
                {book.entries
                  .filter((x) => x.address !== v.address)
                  .map((x) => (
                    <option key={x.address} value={x.address}>
                      {x.label} · {short(x.address, 6)}
                    </option>
                  ))}
              </select>
              <ChevronDown size={18} />
            </label>
          )}
          <details className="paste-request">
            <summary>{t("Use a payment request", "使用收款请求")}</summary>
            <label>
              {t("Paste a v0.5 request code", "粘贴 0.5 版请求码")}
              <textarea
                spellCheck={false}
                name="request"
                dir="ltr"
                maxLength={140}
                placeholder="qbx-testnet-v5:…"
              />
            </label>
            <button
              type="button"
              className="link"
              onClick={(e) => {
                const f = formRef.current.elements;
                try {
                  const request = parseRequest(f.namedItem("request").value);
                  if (request.address === v.address)
                    throw Error("Self transfer");
                  f.namedItem("to").value = request.address;
                  f.namedItem("amount").value = request.amount;
                  f.namedItem("request").value = "";
                  error("");
                  proof.clear();
                  e.currentTarget.closest("details").open = false;
                  f.namedItem("to").focus();
                } catch (e) {
                  error(e.message);
                }
              }}
            >
              {t("Fill in transfer", "填入转账信息")}
            </button>
          </details>
          <label>
            {t("Recipient address", "接收地址")}
            <input
              name="to"
              dir="ltr"
              list="ownedWallets"
              spellCheck="false"
              placeholder={t(
                "qbx5 address or 64 hex digits",
                "qbx5 地址或 64 位十六进制字符",
              )}
              required
              maxLength={150}
            />
          </label>
          <datalist id="ownedWallets">
            {all
              .filter((x) => x.address !== v.address)
              .map((x) => (
                <option key={x.address} value={x.address} />
              ))}
          </datalist>
          <label>
            {t("Amount in QBX", "金额（QBX）")}
            <input
              name="amount"
              dir="ltr"
              autoComplete="off"
              inputMode="decimal"
              placeholder="0.00000000"
              required
              maxLength={18}
            />
          </label>
        </div>
        {pending && (
          <>
            <div className="review-net">
              <ShieldCheck size={18} />
              {pending.network}
            </div>
            <p>{t("Sender", "发送方")}</p>
            <CopyValue compact value={pending.from} />
            <p>{t("Recipient", "接收方")}</p>
            <CopyValue
              value={pending.checked ? checkedAddress(pending.to) : pending.to}
            />
            <small>
              {pending.checked
                ? t(
                    "Checksum verified. Confirm the full address with the recipient.",
                    "校验码通过。请与收款人核对完整地址。",
                  )
                : t(
                    "Raw address without a checksum. Confirm the full address and network.",
                    "原始地址没有校验码。请核对完整地址和网络。",
                  )}
            </small>
            <h2 dir="ltr">{format(pending.amount)} QBX</h2>
            <p>
              {t(
                "Signing also mines one block on this device. The sender receives the separate block reward of",
                "签名时，本机会同时挖出一个区块。发送方将另获区块奖励",
              )}{" "}
              <bdi>{tip && format(reward(tip.height + 1))} QBX</bdi>
              {t(". ", "。")}
              {t("Transfer fee is zero.", "本次转账免手续费。")}
            </p>
            <Password
              name="pass"
              label={t("Wallet password", "钱包密码")}
              existing
            />
            <PrivacyNote />
          </>
        )}
        <Notice bad>{explain(err)}</Notice>
        <div className="actions">
          <button
            className="btn dark"
            disabled={proof.busy || !account?.balance}
          >
            {proof.busy
              ? t("Processing…", "正在处理…")
              : pending
                ? t("Sign & mine one block", "签名并挖出一个区块")
                : t("Review transfer", "核对转账")}
          </button>
          {pending && (
            <button
              type="button"
              className="btn outline"
              disabled={proof.busy}
              onClick={() => {
                review(null);
                proof.clear();
              }}
            >
              {t("Edit", "修改")}
            </button>
          )}
        </div>
      </form>
      {proof.info}
    </section>
  );
}
function SignedImport() {
  const { t, explain } = useApp();
  const proof=useProof();
  const [order,review]=useState(null), [error,problem]=useState("");
  const [busy,reading]=useState(false);
  const [address,setAddress]=useState(""), [number,show]=useState(null);
  const seq=useRef(0);
  useEffect(()=>{
    function clear() {
      ++seq.current;
      review(null);
      reading(false);
      show(null);
    }
    const hide=()=>{if(document.hidden) clear()};
    document.addEventListener("visibilitychange",hide);
    return ()=>{++seq.current; document.removeEventListener("visibilitychange",hide)};
  },[]);
  useEffect(()=>{
    if(!order) return;
    const id=setTimeout(()=>{review(null); problem("Review this transfer again.")},
      Math.max(0,order.expires-Date.now()));
    return ()=>clearTimeout(id);
  },[order]);
  async function load(file) {
    const current=++seq.current;
    problem(""); review(null); show(null); proof.clear(); reading(true);
    try {
      if(file) {
        const data=await inspectSigned(file, api);
        if(seq.current===current) review(data);
      } else {
        if(!address.trim().startsWith("qbx5:")) throw Error("Address checksum or network mismatch");
        const raw=readAddress(address);
        const data=await api({account:raw});
        if(data.account?.address!==raw || !Number.isSafeInteger(data.account.nonce))
          throw Error("Chain mismatch");
        if(seq.current===current) show(data.account.nonce);
      }
    } catch(e) {
      if(seq.current===current) problem(Object.hasOwn(errors,e.message)?e.message:"Invalid transfer");
    } finally { if(seq.current===current) reading(false); }
  }
  return <details className="draft-tools signed-import" onToggle={e=>{
    if(!e.currentTarget.open){++seq.current; review(null); reading(false); show(null); problem("")}
  }}>
    <summary>{t("Offline signing & signed transfers","离线签名与已签名转账")}</summary>
    <p>{t("Use a disposable Web 0.5 wallet. Open QBX-Offline-Wallet.html from the node ZIP on the offline device. Keep your encrypted backup and password there.","请使用临时网页版 0.5 钱包。在离线设备上打开节点压缩包中的 QBX-Offline-Wallet.html，加密备份与密码留在离线设备上。")}</p>
    {!localBuild && <a className="link" href="#downloads/node">{t("Get the offline wallet","下载离线钱包")}</a>}
    <fieldset disabled={busy||proof.busy}>
      <label>{t("Public sender address","发送方公开地址")}
        <input dir="ltr" spellCheck={false} autoComplete="off" maxLength={96} value={address}
          placeholder="qbx5:…" onChange={e=>{setAddress(e.target.value);show(null);problem("")}} />
      </label>
      <button className="btn outline" disabled={!address.trim()} onClick={()=>load(null)}>
        {t("Look up next nonce","查询下一个交易序号")}
      </button>
      {number!==null && <strong>{t("Next nonce","下一个交易序号")} · {number}</strong>}
      <label>{t("Open a signed Web 0.5 transfer (.json)","打开已签名的网页版 0.5 转账文件（.json）")}
        <input type="file" accept=".json,application/json" onChange={e=>{
          const file=e.target.files?.[0]; e.target.value=""; if(file)load(file);
        }}/>
      </label>
    </fieldset>
    {busy && <Notice>{t("Checking the account…","正在核对账户…")}</Notice>}
    <Notice bad>{explain(error)}</Notice>
    {order && <div>
      <small>{t("Verified signature · Web 0.5","签名已验证 · 网页版 0.5")}</small>
      <strong>{format(order.amount)} QBX</strong>
      <small>{t("Sender","发送方")}</small><CopyValue value={checkedAddress(order.from)}/>
      <small>{t("Recipient","收款方")}</small><CopyValue value={checkedAddress(order.to)}/>
      <small>{t("Transaction ID","交易标识")}</small><CopyValue value={order.id}/>
      <p>{t("Nonce","交易序号")} {order.nonce}</p>
      <p className="draft-warning">{t("Compare both addresses and the ID with your offline device. The sender receives the separate block reward. The review lasts two minutes. The signed file itself does not expire.","请在离线设备上核对双方地址和交易标识。区块奖励另付发送方。核对窗口为两分钟，签名文件本身不会过期。")}</p>
      <div className="actions">
        <button className="btn primary" disabled={proof.busy} onClick={async()=>{
          const ok=await proof.submit(order.from,order);
          review(null);
          if(ok)problem("");
        }}>{t("Submit & mine one block","提交并挖出一个区块")}</button>
        <button className="btn outline" disabled={proof.busy} onClick={()=>review(null)}>{t("Cancel","取消")}</button>
      </div>
    </div>}
    {proof.info}
  </details>;
}
function WalletPage() {
  const { t, active: v, all, select, feed, tip, explain } = useApp();
  const book = useBook();
  const [masked, mask] = useState(false);
  const [adding, add] = useState(false),
    [qr, show] = useState(false);
  const close = () => add(false);
  const account =
    tip && feed?.account?.address === v?.address ? feed?.account : null;
  return (
    <main className="wrap content">
      <Title
        motif="vault"
        kicker={t("Encrypted on this device", "在本机加密")}
        title={t("Testnet wallet", "测试网钱包")}
        desc={t(
          "Test units only. This wallet cannot receive Bitcoin or other currencies.",
          "仅限测试币。此钱包不能接收比特币或其他货币。",
        )}
      />
      <SignedImport />
      {!v && <TransferDraft t={t} save={save} />}
      {adding || !v ? (
        <Setup close={close} canCancel={!!v} />
      ) : (
        <>
          <div className="chooser">
            <label>
              <select
                aria-label={t("Select wallet", "选择钱包")}
                value={v.address}
                onChange={(e) => {
                  select(all.find((x) => x.address === e.target.value));
                  show(false);
                }}
              >
                {all.map((x) => (
                  <option key={x.address} value={x.address}>
                    {short(x.address, 10)}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </label>
            <button className="btn outline" onClick={() => add(true)}>
              <Plus />
              {t("Add wallet", "添加钱包")}
            </button>
          </div>
          <div className="columns">
            <section className="panel vault">
              <div className="eyebrow">
                <LockKeyhole />
                {t("Test balance", "测试币余额")}
                <button
                  className="icon mask"
                  aria-pressed={masked}
                  aria-label={
                    masked
                      ? t("Show balance", "显示余额")
                      : t("Hide balance", "隐藏余额")
                  }
                  onClick={() => mask(!masked)}
                >
                  {masked ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              <h2 dir="ltr">
                {masked ? "••••••" : account ? format(account.balance) : "—"}{" "}
                <em>QBX</em>
              </h2>
              <small>
                {t("Next nonce", "下一个交易序号")} · {account?.nonce ?? "—"}
              </small>
              <small>
                {t("Receiving address with checksum", "带校验码的收款地址")}
              </small>
              <CopyValue value={checkedAddress(v.address)} />
              <details>
                <summary>
                  {t("Raw address for older wallets", "旧版钱包的原始地址")}
                </summary>
                <CopyValue value={v.address} />
              </details>
              <div className="actions">
                <button className="btn primary" onClick={() => show(!qr)}>
                  <QrCode />
                  {qr ? t("Close QR", "关闭二维码") : t("Receive", "收款")}
                </button>
                <a href={barLink(v.address)} className="btn ghost">
                  <History />
                  {t("History", "历史记录")}
                </a>
              </div>
              {qr && (
                <RequestCode
                  key={v.address}
                  t={t}
                  address={v.address}
                  CopyValue={CopyValue}
                  normalizeNumber={normalizeNumber}
                />
              )}
              <hr />
              <p>
                {t(
                  "Back up each wallet before clearing browser data. Keep the password in a separate place.",
                  "清除浏览器数据之前，请备份每个钱包，并将密码单独保管。",
                )}
              </p>
              <button
                className="link"
                onClick={() =>
                  save("QBX-backup-" + v.address.slice(0, 12) + ".json", v)
                }
              >
                <Download />
                {t("Download encrypted backup", "下载加密备份")}
              </button>
              <BackupCheck
                key={v.address}
                address={v.address}
                t={t}
                explain={explain}
                usePrivateForm={usePrivateForm}
                Notice={Notice}
                Password={Password}
              />
              <Contacts book={book} t={t} Notice={Notice} />
            </section>
            <Payment v={v} key={v.address} account={account} book={book} />
          </div>
        </>
      )}
    </main>
  );
}
function Mining() {
  const { t, active, tip } = useApp();
  const proof = useProof();
  const [addr, set] = useState(() => active?.address ? checkedAddress(active.address) : "");
  return (
    <main className="wrap content">
      <Title
        motif="proof"
        kicker="SHA3-512"
        title={t("Mine a test block", "挖出测试区块")}
        desc={t(
          "Each click runs a single proof of work on this device. The node checks the result before crediting the reward.",
          "每次点击只在本机完成一次工作量证明。节点验证通过后才会发放奖励。",
        )}
      />
      <div className="columns">
        <section className="panel">
          <h3>
            <Pickaxe />
            {t("CPU mining", "CPU 挖矿")}
          </h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              proof.submit(addr);
            }}
          >
            <label>
              {t("Reward address", "奖励地址")}
              <textarea
                required
                spellCheck="false"
                dir="ltr"
                rows="3"
                maxLength={150}
                value={addr}
                readOnly={proof.busy}
                onChange={(e) => {
                  set(e.target.value);
                  proof.clear();
                }}
              />
            </label>
            {active ? (
              <button
                className="link"
                type="button"
                disabled={proof.busy}
                onClick={() => {
                  proof.clear();
                  set(checkedAddress(active.address));
                }}
              >
                {t("Use my active wallet", "使用当前钱包")}
              </button>
            ) : (
              <a href="#wallet" className="link">
                {t("Create a test wallet", "创建测试钱包")}
              </a>
            )}
            <div className="actions">
              <button
                className="btn dark"
                disabled={!tip || proof.busy || !addr}
              >
                <Cpu />
                {proof.busy
                  ? t("Mining…", "正在挖矿…")
                  : t("Mine one block", "挖一个区块")}
              </button>
            </div>
            {proof.info}
          </form>
        </section>
        <aside className="panel tinted">
          <h3>
            <Coins />
            {t("Next block reward", "下一区块奖励")}
          </h3>
          <h2 dir="ltr">{tip ? format(reward(tip.height + 1)) : "—"} QBX</h2>
          <p>
            {t(
              "The reward halves every 210,000 blocks. This private testnet uses a low difficulty for testing and has no market value.",
              "每 210,000 个区块，奖励减半。该私有测试网的挖矿难度较低，测试币没有市场价值。",
            )}
          </p>
          <a className="link" href="#explorer">
            {t("Check recent blocks", "查看最新区块")}
          </a>
        </aside>
      </div>
      <MiningLinks t={t} />
    </main>
  );
}
function Extension({ result }) {
  const { t, tip, refresh, explain } = useApp();
  const [err, error] = useState(""),
    [busy, wait] = useState(false),
    [accepted, accept] = useState(null);
  if (!result.file || !tip) return null;
  const block = result.blocks.at(-1);
  async function submit() {
    error("");
    wait(true);
    try {
      const r = await api({}, block);
      if (r.hash !== result.tip.hash) throw Error("Chain mismatch");
      accept(r);
      refresh();
    } catch (e) {
      error(
        e instanceof SyntaxError
          ? "Invalid JSON file"
          : e.message || "Try again",
      );
    } finally {
      wait(false);
    }
  }
  if (accepted)
    return (
      <Notice>
        <a href={barLink(accepted.hash)}>
          {t("Block accepted", "区块已接受")} #{accepted.height}
        </a>
      </Notice>
    );
  if (result.tip.hash === tip.hash)
    return (
      <Notice>
        {t("This snapshot matches the active chain.", "快照与当前链一致。")}
      </Notice>
    );
  if (!block || tip.height + 1 !== block.height || block.prev !== tip.hash)
    return (
      <Notice bad>
        {t(
          "Valid snapshot on a different tip. Only a direct one-block extension can be submitted.",
          "快照有效，但链顶不同。只能提交紧接当前链的单个新区块。",
        )}
      </Notice>
    );
  const sender = block.tx ? addressFromHex(block.tx.pub) : null;
  return (
    <section className="proposal">
      <h3>
        {t("Review proposed block", "核对待提交区块")} #{block.height}
      </h3>
      <p>
        {t(
          "The following public block data will be sent to the private validator.",
          "以下公开区块数据将发送至私有验证节点。",
        )}
      </p>
      <dl>
        <div>
          <dt>{t("Miner", "矿工")}</dt>
          <dd>
            <CopyValue value={block.miner} />
          </dd>
        </div>
        <div>
          <dt>{t("Reward", "区块奖励")}</dt>
          <dd dir="ltr">{format(reward(block.height))} QBX</dd>
        </div>
        {block.tx ? (
          <>
            <div>
              <dt>{t("From", "发送方")}</dt>
              <dd>
                <CopyValue value={sender} />
              </dd>
            </div>
            <div>
              <dt>{t("To", "接收方")}</dt>
              <dd>
                <CopyValue value={block.tx.to} />
              </dd>
            </div>
            <div>
              <dt>{t("Amount", "金额")}</dt>
              <dd dir="ltr">{format(block.tx.amount)} QBX</dd>
            </div>
          </>
        ) : (
          <div>{t("No transfer in this block", "此区块不含转账。")}</div>
        )}
      </dl>
      <button className="btn dark" disabled={busy} onClick={submit}>
        {t("Submit this block", "提交此区块")}
      </button>
      <Notice bad>{explain(err)}</Notice>
    </section>
  );
}
function Utilities() {
  const { t, explain } = useApp();
  const [watts, power] = useState("90"),
    [rate, cost] = useState("0.12"),
    [fileHash, set] = useState(""),
    [msg, error] = useState("");
  const n = Number(watts),
    c = Number(rate);
  async function checksum(f) {
    set("");
    error("");
    if (!f) return;
    if (f.size > 16 * 1024 * 1024) {
      error("Maximum file size is 16 MiB");
      return;
    }
    try {
      const hash = new Uint8Array(
        await crypto.subtle.digest("SHA-256", await f.arrayBuffer()),
      );
      set(Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""));
    } catch {
      error("File unavailable");
    }
  }
  return (
    <div className="columns utility">
      <section className="panel">
        <h3>
          <Cpu />
          {t("Electricity cost", "电费估算")}
        </h3>
        <p>
          {t(
            "Daily estimate for continuous use. Actual test mining is on demand.",
            "按设备全天连续运行估算每日电费。实际测试仅在你发起操作时挖矿。",
          )}
        </p>
        <label>
          {t("Device power in watts", "设备功率（瓦）")}
          <input
            type="number"
            min="0"
            max="1000000"
            value={watts}
            onChange={(e) => power(e.target.value)}
          />
        </label>
        <label>
          {t("USD per kWh", "每千瓦时电价（美元）")}
          <input
            type="number"
            min="0"
            step="0.01"
            value={rate}
            onChange={(e) => cost(e.target.value)}
          />
        </label>
        <h2 dir="ltr">
          {watts &&
          rate &&
          n >= 0 &&
          c >= 0 &&
          Number.isFinite(n * c * 24) &&
          n <= 1000000 &&
          c <= 10000
            ? "$" + ((n * 24 * c) / 1000).toFixed(2)
            : "—"}
        </h2>
      </section>
      <section className="panel">
        <h3>
          <FileCheck2 />
          {t("File integrity", "文件完整性")}
        </h3>
        <p>
          {t(
            "Calculate a local SHA-256 digest and compare it with a trusted checksum. This does not identify the publisher.",
            "在本机计算 SHA-256 摘要，并与可信的校验值比对。此操作无法确认发布者身份。",
          )}
        </p>
        <label>
          {t("Select a file up to 16 MiB", "选择文件（最大 16 MiB）")}
          <input type="file" onChange={(e) => checksum(e.target.files[0])} />
        </label>
        {fileHash && <CopyValue value={fileHash} />}
        <Notice bad>{explain(msg)}</Notice>
      </section>
    </div>
  );
}

function ServerBundle({ t }) {
  return (
    <details>
      <summary>
        {t("Run the full Linux bundle", "运行完整的 Linux 软件包")}
      </summary>
      <p>
        {t(
          "Start three local Core 0.6 peers and the separate 0.5 web wallet on one Linux machine. The wallet only displays the 0.5 ledger. Use Python 3.10+, Node.js 24 and OpenSSL 3.5+.",
          "在同一台 Linux 计算机上启动三个本地 0.6 版核心节点和独立的 0.5 版网页钱包。钱包只显示 0.5 版账本。请使用 Python 3.10 以上版本、Node.js 24 和 OpenSSL 3.5 以上版本。",
        )}
      </p>
      <div className="actions">
        <a className="btn dark" href="/QBX-Server.zip" download>
          <Download />
          {t("Linux bundle", "Linux 完整包")}
        </a>
        <a className="link" href="/QBX-Server.sha256" download>
          {t("Bundle checksum", "完整包校验值")}
        </a>
      </div>
      <p>
        {t(
          "Save both files together and run these commands without extracting the ZIP.",
          "将两个文件保存到同一目录，直接运行以下命令，无需解压。",
        )}
      </p>
      <pre dir="ltr">
        {
          "sha256sum -c QBX-Server.sha256\npython3 QBX-Server.zip --check\npython3 QBX-Server.zip"
        }
      </pre>
      <p>
        {t(
          "After QBX READY, open 127.0.0.1:3005 on that machine. Ctrl+C stops all four processes. Run the last command again to resume.",
          "出现 QBX READY 后，在该计算机上打开 127.0.0.1:3005。按 Ctrl+C 停止四个进程。再次运行最后一条命令即可恢复。",
        )}
      </p>
    </details>
  );
}

function Protocol() {
  const { t } = useApp();
  const [era, set] = useState(1);
  return (
    <main className="wrap content">
      <Title
        motif="chain"
        kicker={localBuild ? "QBX 0.5.0" : "QBX"}
        title={t("Protocol & node", "协议与节点")}
        desc={t(
          "A private test ledger and an independent node implementation. No public mainnet, real funds or independent security audit.",
          "私有测试账本和独立节点实现。公开主网尚未上线，不涉及真实资金，也尚未完成独立安全审计。",
        )}
      />
      {!localBuild && (
        <section className="panel devnet-kit">
          <div>
            <h3>
              <Blocks />
              {t(
                "QBX Core 0.6.0 · Private P2P network",
                "QBX Core 0.6.0 · 私有点对点网络",
              )}
            </h3>
            <p>
              {t(
                "Run a separate test network on Linux with Node.js 24, Python 3 and OpenSSL 3.5. Create fresh test wallets. The wallet and explorer on this site stay on version 0.5.",
                "在 Linux 上使用 Node.js 24、Python 3 和 OpenSSL 3.5 运行独立测试网络。请新建测试钱包。本站的钱包和区块浏览器仍使用 0.5 版本。",
              )}
            </p>
            <div className="actions">
              <a className="btn dark" href="/QBX-Core-0.6.0.zip" download>
                <Download />
                {t("Download Core", "下载核心程序")}
              </a>
              <a className="link" href="/QBX-Core-0.6.0-tests.txt">
                <FileCheck2 />
                {t("Test report", "测试报告")}
              </a>
              <a className="link" href="/QBX-Core-0.6.0.sha256" download>
                {t("SHA-256 checksum", "SHA-256 校验值")}
              </a>
            </div>
            <ServerBundle t={t} />
          </div>
          <div className="bench-results">
            <div className="eyebrow">
              {t("Local test results", "本地测试结果")}
            </div>
            <dl>
              <div>
                <dt>{t("Nodes in one test", "单次测试节点数")}</dt>
                <dd>5</dd>
              </div>
              <div>
                <dt>{t("Blocks synced", "已同步区块")}</dt>
                <dd>65</dd>
              </div>
              <div>
                <dt>{t("Transfers verified", "已验证转账")}</dt>
                <dd>2,048</dd>
              </div>
              <div>
                <dt>{t("Recovery test", "恢复测试")}</dt>
                <dd>{t("1,024 blocks", "1,024 个区块")}</dd>
              </div>
              <div>
                <dt>{t("Standard checks", "常规检查")}</dt>
                <dd>26 / 26</dd>
              </div>
              <div>
                <dt>{t("Recovery checks", "恢复检查")}</dt>
                <dd>10 / 10</dd>
              </div>
            </dl>
          </div>
        </section>
      )}
      <div className="columns">
        <section className="panel">
          <h3>
            <Network />
            {t("Network rules", "网络规则")}
          </h3>
          <dl>
            {[
              [t("Chain ID", "链 ID"), NETWORK],
              [t("Signature", "签名"), "ML-DSA-87"],
              [t("Proof of work", "工作量证明"), "SHA3-512"],
              [t("Supply cap", "发行上限"), "21,000,000 QBX"],
              [t("Premine", "预挖量"), "0 QBX"],
              [t("Base unit", "最小单位"), "0.00000001 QBX"],
              [t("Target interval", "目标出块间隔"), t("600 s", "600 秒")],
              [
                t("Retarget window", "难度调整周期"),
                t("16 blocks", "16 个区块"),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd dir="ltr">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="panel tinted">
          <h3>
            <HardDrive />
            {t("Run your own node", "运行自己的节点")}
          </h3>
          <p>
            {t(
              "The package includes an offline web interface, local node, encrypted CLI wallet, peer sync, tests and a bilingual guide. Requires Python 3.10+ and OpenSSL 3.5+ on Linux.",
              "软件包包含离线网页、本地节点、加密命令行钱包、节点同步功能、测试和双语指南。请在 Linux 上使用 Python 3.10 或更高版本及 OpenSSL 3.5 或更高版本。",
            )}
          </p>
          {localBuild ? (
            <p>
              {t(
                "You are using the local Python node. Compare snapshots in Explorer.",
                "你正在使用本地 Python 节点。可以在区块浏览器中比对快照。",
              )}
            </p>
          ) : (
            <>
              <a className="btn dark" href="/QBX-Node-0.5.0.zip" download>
                <Download />
                {t("Download node", "下载节点")}
              </a>
              <pre dir="ltr">
                python3 -m unittest -v{"\n"}python3 qbx.py serve --web
              </pre>
              <a className="link" href="/QBX-Node-0.5.0.sha256" download>
                {t("SHA-256 checksum", "SHA-256 校验值")}
              </a>
            </>
          )}
        </section>
      </div>
      <section className="panel">
        <h3>
          <Coins />
          {t("Issuance schedule", "发行计划")}
        </h3>
        <p>
          {t(
            "Each era lasts 210,000 blocks. Rewards round down to whole base units.",
            "每个周期包含 210,000 个区块。奖励按最小单位向下取整。",
          )}
        </p>
        <label>
          {t("Era", "周期")} {era}
          <input
            type="range"
            min="1"
            max="34"
            dir="ltr"
            value={era}
            onChange={(e) => set(+e.target.value)}
          />
        </label>
        <div className="split">
          <code>
            #{((era - 1) * PERIOD + 1).toLocaleString("en-US")} – #
            {(era * PERIOD).toLocaleString("en-US")}
          </code>
          <bdi dir="ltr">
            {format(reward((era - 1) * PERIOD + 1))} QBX / {t("block", "区块")}
          </bdi>
        </div>
      </section>
      <Utilities />
      <section className="panel">
        <h3>
          <BookOpen />
          {t("Technical notes", "技术说明")}
        </h3>
        {[
          [
            t("What runs on this site?", "网站如何运行？"),
            t(
              "A single hosted validator accepts the first valid block at each height. It keeps persistent balances and blocks. Local Python peers can exchange and validate chains by total work. They do not automatically join this hosted ledger. Use an explorer export for independent verification.",
              "单个托管验证节点在每个高度接受第一个有效区块，并持久保存区块和余额。本地 Python 节点可交换区块链，并按累计工作量选择有效链。它们不会自动加入此托管账本。可以从区块浏览器导出快照进行独立验证。",
            ),
          ],
          [
            t("How are keys protected?", "如何保护密钥？"),
            t(
              "The browser generates a new 32-byte seed and encrypts it with AES-256-GCM. PBKDF2-SHA256 uses a fresh salt and 600,000 iterations. Only the public key and signature appear with a transfer. Browser backups and CLI key files have separate formats.",
              "浏览器生成 32 字节的随机种子，通过 AES-256-GCM 加密。PBKDF2-SHA256 使用独立的随机盐并迭代 600,000 次。交易中仅公开公钥和签名，不会包含私钥。浏览器备份与命令行密钥文件的格式不同。",
            ),
          ],
          [
            t("When will a block appear?", "何时会产生新区块？"),
            t(
              "Mining starts only when requested. A transfer mines one block with at most one payment. The protocol adjusts between 10 and 16 proof bits. Ten minutes is a target, not a timer.",
              "挖矿仅在你发起操作时开始。每次转账会挖出一个区块，每个区块最多包含一笔转账。难度在 10 至 16 位之间调整。10 分钟是目标出块间隔，实际时间可能不同。",
            ),
          ],
          [
            t("Can I use earlier versions?", "是否兼容旧版本？"),
            t(
              "This network has a new identifier and address format. Keep version 0.3 files separate. No previous balance was moved.",
              "此网络使用新的链 ID 和地址格式。请单独保管 0.3 版文件，旧版余额未迁移。",
            ),
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
        <div className="actions">
          <a
            href="https://csrc.nist.gov/pubs/fips/204/final"
            target="_blank"
            rel="noreferrer"
            className="link"
          >
            NIST FIPS 204
          </a>
          <a
            href={t("/QBX-Protocol.txt", "/QBX-Protocol-zh-CN.txt")}
            className="link"
            target="_blank"
            rel="noreferrer"
          >
            {t("Protocol specification", "协议规范")}
          </a>
        </div>
      </section>
    </main>
  );
}
export default function App() {
  const [drawer, toggle] = useState(false);
  const [more,setMore]=useState(false);
  const extraNav=useRef(null);
  useEffect(()=>{
    if(!more&&!drawer)return;
    function close(e){ if(e.key==="Escape"|| (e.type==="pointerdown" && !e.target.closest(".topline nav, .hamburger"))){setMore(false);toggle(false);if(e.key==="Escape"&&more)extraNav.current?.focus()} }
    document.addEventListener("keydown",close);document.addEventListener("pointerdown",close);
    return ()=>{document.removeEventListener("keydown",close);document.removeEventListener("pointerdown",close)};
  },[more,drawer]);
  const [zh, language] = useState(false),
    [path, setPath] = useState("live"),
    [coreFilter, filterCore] = useState(""),
    [all, saveAll] = useState([]),
    [feed, update] = useState(null),
    [online, status] = useState(null),
    [storageErr, problem] = useState(false);
  const t = (en, chinese) => (zh ? chinese : en),
    active = all[0],
    id = active?.address;
  const explain = (message) =>
    message
      ? zh
        ? errors[message] || "操作失败，请检查输入内容和网络连接。"
        : message
      : "";
  function switchLanguage() {
    const next = zh ? "en" : "zh-CN";
    language(!zh);
    try {
      localStorage.setItem("qbx.lang", next);
    } catch {}
    const url = new URL(location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.set("lang", next);
      history.replaceState(history.state, "", url);
    }
  }
  useEffect(() => {
    function go() {
      const path = entryRoute(location, localBuild);
      setPath(path);
      setMore(false);
      if (path !== "live/core") filterCore("");
      toggle(false);
      window.scrollTo(0, 0);
    }
    function restore() {
      try {
        const list = JSON.parse(localStorage.getItem(storage) || "[]");
        if (!Array.isArray(list)) throw Error();
        saveAll(list.map(checkVault));
        problem(false);
      } catch {
        problem(true);
      }
    }
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      go();
      restore();
      language(preferredLanguage());
    });
    function sync(event) {
      if (event.key === "qbx.lang") language(preferredLanguage());
      if (event.key === storage || event.key === null) restore();
    }
    window.addEventListener("hashchange", go);
    window.addEventListener("storage", sync);
    return () => {
      mounted = false;
      window.removeEventListener("hashchange", go);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = zh ? "zh-CN" : "en";
    document.documentElement.dir = "ltr";
    document.title = zh
      ? localBuild
        ? "QBX • 本地测试网"
        : "QBX • 量子比特币测试网"
      : localBuild
        ? "QBX • Local testnet"
        : "QBX • Quantum Bitcoin Testnet";
    const description = document.querySelector('meta[name="description"]');
    if (description)
      description.content = zh
        ? "私有测试网支持 ML-DSA-87 签名转账、工作量证明和独立区块验证。"
        : "A private test network for ML-DSA-87 transfers, proof of work and independent block verification.";
  }, [zh]);
  const requestRef = useRef({ latest: 0 });
  const cached = useRef(null);
  const coreMode = path === "live/core";
  const dashboard = !coreMode && path.split("/")[0] === "live";
  const refresh = useCallback(
    (manual = true) => refreshFeed({ requestRef, cached, dashboard, id, update, status }, manual),
    [id, dashboard],
  );
  useEffect(() => {
    if (coreMode) return;
    const requests = requestRef.current;
    let timer,
      closed = false,
      pending = false;
    const poll = async (force = false) => {
      if (closed || pending) return;
      clearTimeout(timer);
      if (!document.hidden) {
        pending = true;
        await refresh(force);
        pending = false;
      }
      if (!closed) timer = setTimeout(() => poll(), dashboard ? 5000 : 12000);
    };
    const resume = () => {
      if (!document.hidden) poll(true);
    };
    poll(true);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      closed = true;
      requests.latest++;
      clearTimeout(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh, dashboard, coreMode]);
  function select(v) {
    try {
      if (storageErr) throw Error();
      const existing = JSON.parse(localStorage.getItem(storage) || "[]").map(
        checkVault,
      );
      const next = [v, ...existing.filter((x) => x.address !== v.address)];
      localStorage.setItem(storage, JSON.stringify(next));
      saveAll(next);
    } catch {
      throw Error("Storage unavailable");
    }
  }
  const page = pages.includes(path.split("/")[0]) ? path.split("/")[0] : "home",
    query = path.split("/").slice(1).join("/");
  const tip = online ? feed?.tip : null;
  const labels = [
    t("Dashboard", "面板"),
    t("Explorer", "区块浏览器"),
    t("Mining", "挖矿"),
    t("Network", "网络"),
    t("Downloads", "下载"),
    t("About QBX", "关于 QBX"),
    t("Protocol", "协议"),
    t("Domains", "域名"),
    t("Wallet", "钱包"),
  ];
  const icons = [
    Gauge,
    Blocks,
    Pickaxe,
    Activity,
    Download,
    ShieldCheck,
    BookOpen,
    LayoutGrid,
  ];
  const dashboardHeader = page === "live" && !coreMode;
  function linkFor(p) {
    const i=pages.indexOf(p), Icon=icons[i];
    return <a key={p} title={labels[i]} aria-label={labels[i]} href={"#"+p}
      aria-current={page===p?"page":undefined} onClick={()=>{toggle(false);setMore(false)}}>
      <Icon size={18}/><span>{labels[i]}</span></a>
  }
  return (
    <Context.Provider
      value={{ t, zh, tip, feed, active, all, select, refresh, explain }}
    >
      <header className={"topline q-header"+(dashboardHeader?" q-front":"")}>
        <div className="wrap head">
          <a
            className="brand"
            dir="ltr"
            href="#live"
            onClick={() => toggle(false)}
          >
            <Mark />
            <span>QBX</span>
          </a>
          <nav className={drawer ? "open" : ""}>
            {pages.slice(0,5).map(linkFor)}
            <div className="q-nav-extra">
              <button ref={extraNav} aria-expanded={more} aria-controls="q-more-links"
                className={pages.slice(5,-1).includes(page)?"extra-active":""}
                onClick={()=>setMore(!more)}>{t("More","更多")} <ChevronDown size={14}/></button>
              <div className={more?"expanded":""} id="q-more-links">{pages.slice(5,-1).map(linkFor)}</div>
            </div>
          </nav>
          {!dashboardHeader && page!=="explorer" && <div className="top-search lx">
            {coreMode ? (
              <CoreSearch t={t} value={coreFilter} set={filterCore} />
            ) : (
              <SearchBox compact key={path} normalizeNumber={normalizeNumber} t={t} />
            )}
          </div>}
          <div className="controls">
            {coreMode ? (
              <div className="status">{t("Read only", "只读")} · Core</div>
            ) : (
              <div className={"status " + (online ? "live" : "")}>
                <i />
                {online === null
                  ? t("Connecting", "连接中")
                  : online
                    ? localBuild
                      ? t("Local", "本地")
                      : t("Private testnet", "私有测试网")
                    : t("Offline", "离线")}
              </div>
            )}
            <button
              className="lang"
              type="button"
              lang={zh ? "en" : "zh-CN"}
              title={zh ? "Switch to English" : "切换至简体中文"}
              onClick={switchLanguage}
            >
              <Globe2 size={17} />
              {zh ? "EN" : "中文"}
            </button>
            <a
              href="#wallet"
              className="btn navwallet"
              onClick={() => toggle(false)}
            >
              <Wallet />
              {labels.at(-1)}
            </a>
            <button
              className="icon hamburger"
              aria-label={t("Menu", "菜单")}
              aria-expanded={drawer}
              onClick={() => toggle(!drawer)}
            >
              {drawer ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {!coreMode && online === false && (
        <div className="banner">
          {t(
            "Network unavailable. Balances are hidden.",
            "网络不可用，余额已隐藏。",
          )}{" "}
          <button className="link" onClick={refresh}>
            <RefreshCw />
            {t("Retry", "重试")}
          </button>
        </div>
      )}
      {storageErr && (
        <div className="banner">
          {t(
            "Wallet storage is unavailable or damaged. No local records were overwritten.",
            "钱包存储不可用或已损坏。未覆盖任何本地记录。",
          )}
        </div>
      )}
      {coreMode ? (
        <CoreExplorer
          t={t}
          zh={zh}
          localBuild={localBuild}
          CopyValue={CopyValue}
          query={coreFilter}
          clearQuery={() => filterCore("")}
        />
      ) : page === "live" ? (
        <Pulse
          normalizeNumber={normalizeNumber}
          t={t}
          zh={zh}
          feed={online && feed?.overview ? feed : null}
          online={online}
          refresh={refresh}
          localBuild={localBuild}
        />
      ) : page === "downloads" ? (
        <Downloads t={t} zh={zh} localBuild={localBuild} query={query} />
      ) : page === "home" ? (
        <Home />
      ) : page === "explorer" ? (
        <Explorer key={query} query={query} />
      ) : page === "network" ? (
        <Station
          t={t}
          zh={zh}
          tip={tip}
          refresh={refresh}
          api={api}
          localBuild={localBuild}
          CopyValue={CopyValue}
          Notice={Notice}
          Title={Title}
          query={query}
        />
      ) : page === "domains" ? (
        <main className="qd-page">
          <Domains t={t} standalone />
        </main>
      ) : page === "wallet" ? (
        <WalletPage />
      ) : page === "mining" ? (
        <Mining key={id} />
      ) : (
        <Protocol />
      )}
      <div
        className="mobilebar"
        role="navigation"
        aria-label={t("Shortcuts", "快捷导航")}
      >
        {[
          ["live", Gauge, t("Live", "实时")],
          ["explorer", Blocks, t("Explore", "浏览")],
          ["wallet", Wallet, t("Wallet", "钱包")],
          ["mining", Pickaxe, t("Mine", "挖矿")],
          ["downloads", Download, t("Downloads", "下载")],
        ].map(([key, Icon, label]) => (
          <a
            key={key}
            href={"#" + key}
            aria-current={page === key ? "page" : undefined}
            onClick={() => toggle(false)}
          >
            <Icon size={21} />
            {label}
          </a>
        ))}
      </div>
      <footer>
        <div className="wrap">
          <a className="brand" dir="ltr" href="#home">
            <Mark />
            <span>QBX</span>
          </a>
          <small>
            {t(
              "Private testnet • No monetary value",
              "私有测试网 · 测试币无实际价值",
            )}
          </small>
          <a href="#live">{t("Live dashboard", "实时面板")}</a>
          <a href="#downloads">{t("Downloads", "下载")}</a>
          {!localBuild && <a href={"/QBX-Studio.html?lang="+(zh?"zh-CN":"en")}>{t("Studio","工作台")}</a>}
          <a href="#domains">{t("Domains", "域名")}</a>
          <a href="#protocol">QBX 0.5.0</a>
        </div>
      </footer>
    </Context.Provider>
  );
}
