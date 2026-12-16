import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { QRCodeSVG } from "qrcode.react";
import {
  ShieldCheck,
  Wallet,
  Blocks,
  Pickaxe,
  Activity,
  House,
  BookOpen,
  ArrowUpRight,
  Copy,
  Check,
  LockKeyhole,
  Download,
  RefreshCw,
  Globe,
  ArrowRight,
  ChevronRight,
  Menu,
  X,
  Box,
  Network,
  ScanLine,
  ArrowUp,
  ArrowDown,
  Eye,
  Clock,
  KeyRound,
  FileUp,
} from "lucide-react";
import Seal, { Mark } from "../app/Seal";
import {
  chain,
  create,
  inspect,
  checked,
  raw,
  validate,
  quote,
  sign,
} from "./wallet.mjs";

const hosts = {
  home: "qbxchain.org",
  wallet: "wallet.qbxchain.org",
  mine: "mine.qbxchain.org",
  docs: "docs.qbxchain.org",
  network: "qbx.network",
  explorer: "explorer.qbxchain.org",
  testnet: "testnet.qbxchain.org",
};
const host = location.hostname;
const page = Object.keys(hosts).find((k) => hosts[k] === host) || "home";
const owner =
  location.pathname === "/owner/" && ["mine", "wallet"].includes(page);
const adminLink = (k, s = "") =>
  "https://" + hosts[k] + "/owner/" + (zh ? "?lang=zh-CN" : "") + s;
const zh = new URLSearchParams(location.search).get("lang") === "zh-CN";
const t = (a, b) => (zh ? b : a);
if (typeof document !== "undefined") document.documentElement.lang = zh ? "zh-CN" : "en";
const link = (k, s = "") =>
  "https://" + hosts[k] + "/" + (zh ? "?lang=zh-CN" : "") + s;
const paper = zh ? "/whitepaper-zh" : "/whitepaper";
const pdf = zh ? "/QBX-Whitepaper-ZH.pdf" : "/QBX-Whitepaper.pdf";
const paperLabel = t("Whitepaper", "白皮书");
function PaperLinks() {
  return (
    <div className="paperLinks">
      <a href={paper}><BookOpen />{paperLabel}</a>
      <a href={pdf} download><Download />{t("Download PDF", "下载 PDF")}</a>
    </div>
  );
}
const names = {
  home: t("Home", "首页"),
  wallet: t("Wallet", "钱包"),
  mine: t("Mining", "挖矿"),
  explorer: t("Explorer", "浏览器"),
  network: t("Network", "网络"),
  docs: t("Docs", "文档"),
  testnet: t("Testnet", "测试网"),
};
const icons = {
  home: House,
  wallet: Wallet,
  mine: Pickaxe,
  explorer: Blocks,
  network: Network,
  docs: BookOpen,
  testnet: Activity,
};
const text = {
  length: ["Use 12 to 256 characters.", "请输入 12 至 256 个字符。"],
  same: ["Enter a different recipient.", "请使用其他收款地址。"],
  funds: [
    "Insufficient available balance for this amount and fee.",
    "可用余额不足以支付金额与手续费。",
  ],
  nonce: [
    "The payment sequence changed. Review again.",
    "交易序号已变，请重新核对。",
  ],
  amount: [
    "Enter a positive amount with up to 8 decimals.",
    "请输入正数，最多八位小数。",
  ],
  address: [
    "Check the full qbx7 address and checksum.",
    "请检查完整 qbx7 地址与校验码。",
  ],
  match: ["The two passphrases differ.", "两次输入的口令不同。"],
  file: [
    "Select an encrypted Core 0.7 wallet backup.",
    "请选择核心 0.7 加密钱包备份。",
  ],
  unlock: ["Wrong passphrase or damaged backup.", "口令错误或备份已损坏。"],
  signature: [
    "The signature was rejected. Check your wallet.",
    "签名未通过验证，请检查钱包。",
  ],
  storage: [
    "Browser storage is unavailable. Check your privacy settings.",
    "浏览器存储不可用，请检查隐私设置。",
  ],
  unavailable: [
    "Connection lost. Check the current state before retrying.",
    "连接中断，请先确认状态再重试。",
  ],
  sync: ["Waiting for the three nodes to agree.", "正在等待三个节点同步。"],
  stale: [
    "The block changed or work expired. Request a new block.",
    "区块已变化或任务已过期，请重新请求。",
  ],
  proof: [
    "The proof was rejected. Check the chain before retrying.",
    "工作量证明被拒，请检查区块链。",
  ],
  wait: [
    "Wait at least 10 seconds between test blocks.",
    "测试区块间隔至少 10 秒。",
  ],
  busy: ["Please wait a moment before trying again.", "请稍后再试。"],
  readonly: [
    "Transfers and mining are restricted. You can still check balances.",
    "转账和挖矿受限，仍可查询余额。",
  ],
  receipt: [
    "Check the transaction ID before submitting another payment.",
    "请先核对交易 ID 再提交。",
  ],
  backup: ["Save the encrypted backup first.", "请先保存加密备份。"],
};
function message(e) {
  const a = text[e?.message] || text.unavailable;
  return t(...a);
}
const num = (x) => (Number.isSafeInteger(x) ? x.toLocaleString("en-US") : "—");
const coins = (x) =>
  Number.isSafeInteger(x)
    ? (BigInt(x) / 100000000n).toLocaleString("en-US") +
      ("." + String(x % 1e8).padStart(8, "0")).replace(/\.?0+$/, "")
    : "—";
const short = (s) => (s ? s.slice(0, 12) + "…" + s.slice(-9) : "—");
const fmt = (d) =>
  new Date(d).toLocaleTimeString(zh ? "zh-CN" : "en-GB", { hour12: false });
async function api(op, args = {}) {
  const response = await fetch(owner ? "/owner/api/core" : "/api/core", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-QBX": "7" },
    cache: "no-store",
    mode: "same-origin",
    credentials: owner ? "same-origin" : "omit",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({ op, ...args }),
  });
  if (response.status === 429) throw Error("busy");
  const data = await response.json();
  if (!response.ok || data.error || data.network !== chain)
    throw Error(data.error || "unavailable");
  return data;
}
function useLoad(fn, dep, ms = 6500) {
  const [x, set] = useState({}),
    [n, bump] = useState(0);
  useEffect(() => {
    let alive = true,
      timer;
    async function load() {
      if (!document.hidden)
        try {
          const data = await fn();
          if (alive) set({ data, ts: Date.now() });
        } catch (e) {
          if (alive) set({ error: message(e) });
        }
      if (alive) timer = setTimeout(load, ms);
    }
    const show = () => {
      if (!document.hidden) bump((x) => x + 1);
    };
    document.addEventListener("visibilitychange", show);
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", show);
    };
  }, [dep, n]);
  return [x, () => bump((x) => x + 1)];
}
function Address({ value }) {
  const [ok, set] = useState(false);
  const ref = useRef();
  return (
    <div className="code">
      <code ref={ref}>{value}</code>
      <button
        className="icon"
        aria-label={t("Copy", "复制")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set(true);
            setTimeout(() => set(false), 1600);
          } catch {
            const r = document.createRange();
            r.selectNodeContents(ref.current);
            window.getSelection().removeAllRanges();
            window.getSelection().addRange(r);
          }
        }}
      >
        {ok ? <Check /> : <Copy />}
      </button>
    </div>
  );
}
function Note({ error, children }) {
  return error || children ? (
    <div
      role={error ? "alert" : "status"}
      className={"note " + (error ? "error" : "")}
    >
      {error || children}
    </div>
  ) : null;
}
function Header({ live }) {
  const [opened, open] = useState(false);
  const nav = (list) =>
    list.map((k) => {
      const Icon = icons[k];
      return (
        <a
          key={k}
          href={(owner && ["wallet", "mine"].includes(k) ? adminLink : link)(k)}
          aria-current={page === k ? "page" : undefined}
        >
          <Icon />
          {names[k]}
        </a>
      );
    });
  const lang = new URL(location.href);
  if (zh) lang.searchParams.delete("lang");
  else lang.searchParams.set("lang", "zh-CN");
  return (
    <>
      <header>
        <div className="wrap between">
          <a className="brand" href={link("home")}>
            <Mark />
            QBX
          </a>
          <nav className={opened ? "open" : ""}>
            {nav(["home", "explorer", "mine", "network", "docs"])}
            <a href={paper}><BookOpen />{paperLabel}</a>
            <a href={link("testnet")}>
              {names.testnet} <ArrowUpRight />
            </a>
          </nav>
          <div className="row controls">
            <a className="lang" href={lang.href}>
              <Globe />
              {zh ? "English" : "简体中文"}
            </a>
            <a
              className="button primary compact"
              href={(owner ? adminLink : link)("wallet")}
            >
              <Wallet />
              {names.wallet}
            </a>
            <button
              className="icon menu"
              onClick={() => open(!opened)}
              aria-label={t("Menu", "菜单")}
              aria-expanded={opened}
            >
              {opened ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <nav className="bottom">
        {nav(["home", "explorer", "wallet", "mine", "network"])}
      </nav>
      <div className="rail">
        <div className="wrap between">
          <span className={"led " + (live ? "on" : "")}>
            {live ? t("Live testnet", "实时测试网") : t("Testnet", "测试网")}
          </span>
          <span>
            {t("Test QBX has no monetary value.", "测试币没有货币价值。")}
          </span>
        </div>
      </div>
    </>
  );
}
function Stats({ d }) {
  return (
    <section className="stats panel">
      {[
        [t("Block height", "区块高度"), num(d?.height), ""],
        [t("Issued supply", "已发行"), coins(d?.issued), "QBX"],
        [t("Next reward", "下一区块奖励"), coins(d?.reward), "QBX"],
        [t("Difficulty", "难度"), num(d?.bits), "bits"],
      ].map(([label, v, u]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>
            {v} <i>{u}</i>
          </strong>
        </div>
      ))}
    </section>
  );
}
function NetworkView({ d, snap, full }) {
  const recent =
    snap &&
    snap.synced &&
    snap.age + performance.now() - snap.received < 30000 &&
    snap.age + performance.now() - snap.received > -10000;
  const current =
    recent && snap.nodes.every((n) => n.online && n.hash === d?.hash);
  return (
    <>
      <div className="between title">
        <h2>{t("Network activity", "网络动态")}</h2>
        <a href={link("explorer")}>
          {names.explorer} <ArrowUpRight />
        </a>
      </div>
      <div className="netgrid">
        <section className="panel">
          <div className="between">
            <b>{t("Latest blocks", "最新区块")}</b>
            <span className="mono">{current ? fmt(snap.capturedAt) : "—"}</span>
          </div>
          {current ? (
            snap.blocks.slice(0, full ? 12 : 5).map((b) => (
              <a
                href={link("explorer", "#block-" + b.height)}
                className="block"
                key={b.hash}
              >
                <Box />
                <div>
                  <b>#{num(b.height)}</b>
                  <code>{short(b.hash)}</code>
                </div>
                <div>
                  <span>{b.transactions.length} TX</span>
                  <code>{fmt(b.timestamp)}</code>
                </div>
                <ChevronRight />
              </a>
            ))
          ) : (
            <p>{t("Waiting for a fresh snapshot…", "正在等待最新快照…")}</p>
          )}
        </section>
        <div className="stack">
          <section className="panel">
            <div className="between">
              <b>{t("Core nodes", "核心节点")}</b>
              <span className="green mono">{current ? "3 / 3" : "—"}</span>
            </div>
            {current &&
              snap.nodes.map((n) => (
                <div className="peer" key={n.node}>
                  <span className="led on">{n.node}</span>
                  <code>#{n.height}</code>
                  <span>
                    {n.peers} {t("peers", "对等节点")}
                  </span>
                </div>
              ))}
            <p>
              {t("Three nodes on one host.", "三个节点位于同一台主机。")}{" "}
              {t("Pending", "待处理")} · {num(d?.pending)}
            </p>
          </section>
          <section className="panel">
            <small>{t("Endurance trial", "持续运行测试")}</small>
            <h3>
              {recent
                ? zh
                  ? {
                      running: "运行中",
                      passed: "已通过",
                      failed: "失败",
                      interrupted: "中断",
                    }[snap.trial.state] || "未确认"
                  : snap.trial.state
                : "—"}
            </h3>
            <progress
              max={72}
              value={recent ? snap.trial.elapsedMs / 3600000 : 0}
            />
            <div className="between">
              <span>
                {recent ? (snap.trial.elapsedMs / 3600000).toFixed(2) : "—"} /
                72 h
              </span>
              <span>
                {t("Verified", "已验证")} ·{" "}
                {recent ? snap.trial.verifiedHours.join(" / ") || "—" : "—"}
              </span>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
function Home({ d }) {
  const [feed] = useLoad(
    async () => {
      let r = await fetch("/chain.json", {
        cache: "no-store",
        credentials: "omit",
        signal: AbortSignal.timeout(9000),
      });
      let j = await r.json();
      if (j.network !== chain || j.nodes.length !== 3) throw Error("sync");
      return {
        ...j,
        age: Date.parse(r.headers.get("date")) - Date.parse(j.capturedAt),
        received: performance.now(),
      };
    },
    "chain",
    6000,
  );
  return (
    <>
      {page === "home" ? (
        <section className="hero">
          <div className="kicker">
            <ShieldCheck />
            {t("Post-quantum signatures", "后量子数字签名")}
          </div>
          <h1>
            {t("Quantum", "量子")}
            <br />
            <em>{t("Bitcoin", "比特币")}</em>
          </h1>
          <Seal />
          <p>
            {t(
              "Explore the QBX testnet, a private blockchain using ML-DSA-87 signatures. Track blocks and balances on Core 0.7.",
              "查看采用 ML-DSA-87 签名的 QBX 私有测试网。在核心 0.7 上查询区块和余额。",
            )}
          </p>
          <div className="buttons">
            <a className="button primary" href={link("wallet")}>
              <Wallet />
              {t("Open wallet", "打开钱包")}
            </a>
            <a className="button" href={link("explorer")}>
              <Blocks />
              {names.explorer}
            </a>
          </div>
          <PaperLinks />
          <div className="heroLinks row">
            <a href={link("mine")}>
              <Pickaxe />
              {names.mine}
            </a>
            <a href={link("testnet")}>
              <Activity />
              {names.testnet}
            </a>
            <a href={link("docs")}>
              <BookOpen />
              {names.docs}
            </a>
          </div>
        </section>
      ) : (
        <div className="intro">
          <small>QBX · Core 0.7</small>
          <h1>{t("Network", "网络")}</h1>
          <p>{chain} · ML-DSA-87 · SHA3-512</p>
          <p>{t("Compare the three Core nodes, the common tip and the separate 72-hour endurance trial.", "查看三个核心节点的链头一致性与独立的 72 小时耐久测试。")}</p>
        </div>
      )}
      <Stats d={d} />
      <div className="unitLine">
        <a href={paper + "#unit"}>1 QBX = 100,000,000 Qit <ArrowUpRight /></a>
        {d && <a href={link("explorer", "#block-" + d.height)}>
          {t("Latest block", "最新区块")} #{num(d.height)} <ArrowUpRight />
        </a>}
      </div>
      <Note error={feed.error} />
      <NetworkView d={d} snap={feed.data} full={page === "network"} />
      {page === "home" && <section className="panel stack aboutQbx">
        <h2>{t("About the QBX testnet", "关于 QBX 测试网")}</h2>
        <p>{t("Quantum Bitcoin (QBX) is an experimental ledger independent of Bitcoin. Three nodes on one host verify payments, native assets and small VM1 contracts. Visitors can inspect blocks and addresses. Only the operator can send test payments or mine a block.", "量子比特币（QBX）是独立于比特币的实验性账本。同一主机上的三个节点验证付款、原生资产与小型 VM1 合约。访客可查看区块与地址，仅管理员可发送测试付款或出块。")}</p>
        <div className="row"><a href={paper + "#security"}>{t("Security model", "安全模型")}</a><a href={paper + "#ai"}>{t("AI risks", "人工智能风险")}</a><a href={paper + "#unit"}>{t("Qit converter", "Qit 换算")}</a></div>
      </section>}
      <section className="panel promo between">
        <div>
          <small>QBX Studio · Core 0.7</small>
          <h2>{t("Tokens, NFTs & contracts", "代币、NFT 与合约")}</h2>
          <p>
            {t(
              "Prepare and simulate unsigned VM1 actions offline.",
              "离线准备并模拟未签名的 VM1 操作。",
            )}
          </p>
        </div>
        <a className="button" href="/QBX-Studio.html" download>
          <Download />
          {t("Offline Studio", "离线工作台")}
        </a>
      </section>
    </>
  );
}

function PageIntro({ title, children }) {
  return (
    <div className="intro">
      <small>
        <span className="led on">
          {owner ? t("Owner access", "管理员权限") : t("Read only", "只读")}
        </span>{" "}
        · CORE 0.7
      </small>
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}
function Lookup() {
  const [addr, set] = useState(""),
    [id, pick] = useState(""),
    [err, warn] = useState("");
  const [data] = useLoad(
    () => (id ? api("balance", { address: id }) : null),
    id,
    10000,
  );
  return (
    <section className="panel stack">
      <h2>{t("Look up a balance", "查询余额")}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            raw(addr.trim());
            pick(addr.trim());
            warn("");
          } catch (e) {
            warn(message(e));
            pick("");
          }
        }}
      >
        <label>
          {t("Public address", "公开地址")}
          <input
            value={addr}
            onChange={(e) => set(e.target.value)}
            placeholder="qbx7:…"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck="false"
            maxLength="79"
          />
        </label>
        <button className="button">
          <ScanLine />
          {t("Check balance", "查询")}
        </button>
      </form>
      <Note error={err || data.error} />
      {id && id === data.data?.address && (
        <>
          <Address value={id} />
          <h3>{coins(data.data.balance)} QBX</h3>
          <span className="mono">{num(data.data.balance)} Qit</span>
        </>
      )}
    </section>
  );
}
function Watch({ d }) {
  return (
    <>
      <PageIntro
        title={
          page === "mine"
            ? t("Testnet mining", "测试网挖矿")
            : t("Wallet explorer", "钱包查询")
        }
      >
        {page === "mine"
          ? t("Follow the SHA3-512 proof of work difficulty and next block reward. Only the operator can mine test blocks.", "查看 SHA3-512 工作量证明难度与下一区块奖励。仅管理员可在此生成测试区块。")
          : t("Look up a qbx7 address to see confirmed balances in QBX and Qit. Only the operator can submit payments.", "输入 qbx7 地址查询以 QBX 和 Qit 计量的已确认余额。仅管理员可提交付款。")}
      </PageIntro>
      <Stats d={d} />
      <div className="cols">
        <Lookup />
        <section className="panel stack">
          <small>{t("Chain tip", "链顶")}</small>
          <h2>#{num(d?.height)}</h2>
          {d && <Address value={d.hash} />}
          <p>
            {t("Pending transactions", "待处理交易")} · {num(d?.pending)}
          </p>
          <a href={link("explorer")}>
            {t("View latest activity", "查看最新活动")} <ArrowUpRight />
          </a>
        </section>
      </div>
      <a className="ownerLink" rel="nofollow" href={adminLink(page)}>
        <LockKeyhole />
        {t("Operator sign in", "管理员登录")}
      </a>
    </>
  );
}
const vaultKey = "qbx.core7.wallet.1",
  receiptKey = "qbx.core7.receipt.";
function backup(v) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(v, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "QBX-Core7-" + v.address.slice(0, 12) + ".qwallet";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
function Setup({ onDone }) {
  const [mode, choose] = useState("new"),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const restore = mode === "restore";
  async function install(e) {
    e.preventDefault();
    if (busy) return;
    wait(true);
    warn("");
    const form = e.currentTarget,
      fields = form.elements;
    try {
      const pass = fields.pass.value;
      let vault;
      if (restore) {
        const file = fields.backup.files[0];
        if (!file || file.size > 8192) throw Error("file");
        try {
          vault = inspect(JSON.parse(await file.text()));
        } catch {
          throw Error("file");
        }
        await validate(vault, pass);
      } else {
        if (pass !== fields.again.value) throw Error("match");
        vault = await create(pass);
      }
      if (localStorage.getItem(vaultKey)) throw Error("storage");
      try {
        localStorage.setItem(vaultKey, JSON.stringify(vault));
      } catch {
        throw Error("storage");
      }
      form.reset();
      onDone(vault);
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="cols">
      <section className="panel stack">
        <div className="tabs">
          {["new", "restore"].map((m, i) => (
            <button
              disabled={busy}
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                choose(m);
                warn("");
              }}
            >
              {i ? t("Restore", "恢复") : t("New wallet", "新建钱包")}
            </button>
          ))}
        </div>
        <form key={mode} onSubmit={install}>
          {restore && (
            <label>
              {t("Encrypted Core 0.7 backup", "核心 0.7 加密备份")}
              <input type="file" name="backup" required />
            </label>
          )}
          <label>
            {t("Wallet passphrase", "钱包口令")}
            <input
              type="password"
              autoComplete={restore ? "off" : "new-password"}
              name="pass"
              minLength="12"
              maxLength="256"
              placeholder={t("12 or more characters", "至少 12 个字符")}
              required
            />
          </label>
          {!restore && (
            <label>
              {t("Repeat passphrase", "确认口令")}
              <input
                name="again"
                type="password"
                autoComplete="new-password"
                minLength="12"
                maxLength="256"
                required
              />
            </label>
          )}
          <Note error={error} />
          <button className="button primary" disabled={busy}>
            {restore ? <FileUp /> : <KeyRound />}
            {busy
              ? "…"
              : restore
                ? t("Restore wallet", "恢复钱包")
                : t("Create test wallet", "创建测试钱包")}
          </button>
        </form>
      </section>
      <section className="panel stack">
        <ShieldCheck className="accent" />
        <h2>{t("Your device signs", "设备本地签名")}</h2>
        <p>
          {t(
            "Choose a separate passphrase for this test wallet. Download the encrypted backup before mining. Clearing browser data removes the local copy.",
            "为测试钱包设置单独口令。挖矿前下载加密备份。清除浏览器数据会移除本地副本。",
          )}
        </p>
        <p>
          {t(
            "Use Core 0.7 Standard only. Earlier browser balances cannot be imported. Never use keys for real funds.",
            "仅支持核心 0.7 标准版。旧版浏览器余额无法导入。请勿使用真实资产的密钥。",
          )}
        </p>
      </section>
    </div>
  );
}
function Receipt({ id, onChange }) {
  const [r] = useLoad(() => api("receipt", { id }), id, 6500);
  const info = r.data?.id === id ? r.data : null;
  useEffect(() => {
    if (info?.state === "confirmed") onChange();
  }, [id, info?.state]);
  return (
    <section className="panel stack">
      <small>{t("Transaction receipt", "交易回执")}</small>
      <h3>
        {info
          ? {
              pending: t("Pending", "待处理"),
              confirmed: t("Confirmed", "已确认"),
              unknown: t("Not seen yet", "暂未找到"),
            }[info.state]
          : t("Checking…", "查询中…")}
      </h3>
      <Address value={id} />
      <Note error={r.error} />
      {info?.state === "confirmed" ? (
        <span>
          #{info.height} · {info.confirmations} {t("confirmations", "次确认")}
        </span>
      ) : (
        <p>
          {t(
            "Check this ID before resending. A pending transfer needs a block.",
            "请在重新发送前核对 ID。待处理转账需要新区块确认。",
          )}
        </p>
      )}
    </section>
  );
}
function Pay({ v, account, onSent, enabled }) {
  const [to, dest] = useState(""),
    [value, amount] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [preview, review] = useState(null);
  const from = checked(v.address);
  useEffect(() => {
    const clear = () => {
      if (document.hidden) review(null);
    };
    document.addEventListener("visibilitychange", clear);
    return () => document.removeEventListener("visibilitychange", clear);
  }, []);
  async function plan(e) {
    e.preventDefault();
    warn("");
    wait(true);
    try {
      const q = quote(from, to.trim(), value.trim());
      const a = await api("balance", { address: from });
      if (q.total > a.spendable) throw Error("funds");
      review({ ...q, from, nonce: a.next });
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  async function confirm(e) {
    e.preventDefault();
    if (!preview || busy || !enabled) return;
    warn("");
    wait(true);
    const el = e.currentTarget.elements.signpass,
      pass = el.value;
    el.value = "";
    let id;
    try {
      const a = await api("balance", { address: from });
      if (a.next !== preview.nonce) throw Error("nonce");
      if (a.spendable < preview.total) throw Error("funds");
      const signed = await sign(v, pass, preview);
      if (document.hidden) throw Error("busy");
      id = signed.id;
      localStorage.setItem(receiptKey + from, id);
      const result = await api("payment", { tx: signed.tx });
      if (result.id !== id) throw Error("receipt");
      dest("");
      amount("");
      review(null);
      onSent(id);
    } catch (e) {
      if (id) {
        onSent(id);
        review(null);
      }
      if (["funds", "nonce"].includes(e.message)) review(null);
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel stack">
      <h2>
        {preview
          ? t("Review transfer", "核对转账")
          : t("Send test QBX", "发送测试币")}
      </h2>
      {!preview ? (
        <form onSubmit={plan}>
          <label>
            {t("Recipient", "收款人")}
            <textarea
              value={to}
              rows={3}
              maxLength="79"
              placeholder="qbx7:…"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck="false"
              onChange={(e) => dest(e.target.value)}
              required
            />
          </label>
          <label>
            {t("Amount", "金额")} · QBX
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => amount(e.target.value)}
              placeholder="0.00000000"
              required
            />
          </label>
          <button
            disabled={!enabled || busy || !account}
            className="button primary"
          >
            {t("Review transfer", "核对转账")}
            <ArrowRight />
          </button>
        </form>
      ) : (
        <form onSubmit={confirm}>
          <span>{t("To", "收款地址")}</span>
          <Address value={preview.to} />
          <div className="table">
            {[
              [t("Amount", "金额"), preview.amount],
              [t("Fee", "手续费"), preview.fee],
              [t("Total", "合计"), preview.total],
            ].map(([k, v]) => (
              <div key={k} className="between">
                <span>{k}</span>
                <b>{coins(v)} QBX <small>({num(v)} Qit)</small></b>
              </div>
            ))}
          </div>
          <label>
            {t("Wallet passphrase", "钱包口令")}
            <input
              type="password"
              name="signpass"
              minLength="12"
              autoComplete="off"
              required
            />
          </label>
          <button disabled={busy || !enabled} className="button primary">
            <ArrowUp />
            {busy ? "…" : t("Sign and send", "签名并发送")}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => {
              review(null);
              warn("");
            }}
          >
            {t("Cancel", "取消")}
          </button>
        </form>
      )}
      <Note error={error} />
    </section>
  );
}
function WalletPage({ d, reload }) {
  const [v, set] = useState(() => {
    try {
      const stored = localStorage.getItem(vaultKey);
      return stored ? inspect(JSON.parse(stored)) : null;
    } catch {
      return false;
    }
  });
  const from = v ? checked(v.address) : null;
  const [result, refresh] = useLoad(
    () => (from ? api("balance", { address: from }) : null),
    from,
  );
  const [id, track] = useState(
    () => from && localStorage.getItem(receiptKey + from),
  );
  const [saved, save] = useState(false);
  const account = from && result.data?.address === from ? result.data : null;
  const changed = () => {
    refresh();
    reload();
  };
  if (v === false) return <Note error={message(Error("storage"))} />;
  if (!v)
    return (
      <Setup
        onDone={(vault) => {
          set(vault);
          track(localStorage.getItem(receiptKey + checked(vault.address)));
        }}
      />
    );
  return (
    <div className="cols">
      <div className="stack">
        <section className="panel stack vault">
          <div className="between">
            <small>{t("Available balance", "可用余额")}</small>
            <button aria-label="Refresh" className="icon" onClick={changed}>
              <RefreshCw />
            </button>
          </div>
          <h2 className="amount">
            {coins(account?.spendable)} <i>QBX</i>
          </h2>
          <div>
            {t("Confirmed balance", "已确认余额")} · {coins(account?.balance)}{" "}
            QBX
          </div>
          {account && <span className="mono">{num(account.balance)} Qit</span>}
          <Note error={result.error} />
          <div className="qr">
            <QRCodeSVG size={142} value={from} marginSize={3} />
          </div>
          <small>{t("Receive address", "收款地址")}</small>
          <Address value={from} />
          <button
            className="button"
            onClick={() => {
              backup(v);
              save(true);
            }}
          >
            <Download />
            {t("Download encrypted backup", "下载加密备份")}
          </button>
          <a className="button primary" href={adminLink("mine", "#" + from)}>
            <Pickaxe />
            {t("Mine to this wallet", "挖矿至此钱包")}
          </a>
          <button
            className="muted"
            onClick={() => {
              if (!saved) return alert(message(Error("backup")));
              if (
                confirm(
                  t(
                    "Remove the encrypted wallet from this browser? You will need the backup and passphrase.",
                    "移除此浏览器上的加密钱包？恢复需要备份和口令。",
                  ),
                )
              ) {
                localStorage.removeItem(vaultKey);
                location.reload();
              }
            }}
          >
            {t("Switch wallet", "切换钱包")}
          </button>
        </section>
      </div>
      <div className="stack">
        <Pay
          v={v}
          enabled={d?.writes}
          account={account}
          onSent={(s) => {
            track(s);
            changed();
          }}
        />
        {id && <Receipt id={id} onChange={changed} />}
      </div>
    </div>
  );
}

function Mining({ d, reload }) {
  const [address, set] = useState(() => location.hash.slice(1)),
    [stage, step] = useState(""),
    [error, warn] = useState(""),
    [tries, count] = useState(0),
    [found, result] = useState(null);
  const worker = useRef(null);
  useEffect(() => () => worker.current?.terminate(), []);
  async function mine(e) {
    e.preventDefault();
    if (stage || !d?.writes) return;
    warn("");
    result(null);
    count(0);
    try {
      const a = address.trim(),
        miner = raw(a);
      if (
        !confirm(
          t(
            "Use this device to mine one test block for this address?",
            "使用此设备为下列地址挖一个测试区块？",
          ) +
            "\n\n" +
            a,
        )
      )
        return;
      step(t("Requesting work…", "正在获取任务…"));
      const task = await api("work", { address: a });
      if (
        task.chain !== chain ||
        task.miner !== miner ||
        task.height !== d.height + 1
      )
        throw Error("stale");
      step(t("Calculating proof…", "计算工作量证明…"));
      const proof = await new Promise((ok, no) => {
        const p = new Worker("/proof.js");
        worker.current = p;
        p.onerror = () => no(Error("proof"));
        p.onmessage = ({ data }) => {
          if (data.error) no(Error(data.error));
          else if (data.tries) count(data.tries);
          else ok(data);
        };
        p.postMessage(task);
      });
      count(proof.nonce + 1);
      step(t("Verifying block…", "验证区块…"));
      const b = await api("proof", { job: task.job, nonce: proof.nonce });
      if (b.hash !== proof.hash || b.address !== a || b.height !== task.height)
        throw Error("proof");
      result(b);
      setTimeout(reload, 1500);
    } catch (e) {
      warn(message(e));
    } finally {
      worker.current?.terminate();
      worker.current = null;
      step("");
    }
  }
  return (
    <>
      <Stats d={d} />
      <div className="cols">
        <section className="panel stack">
          <div className="between">
            <h2>{t("Mine one block", "挖一个区块")}</h2>
            <Pickaxe className="accent" />
          </div>
          <form onSubmit={mine}>
            <label>
              {t("Reward address", "奖励地址")}
              <textarea
                value={address}
                disabled={!!stage}
                rows={3}
                onChange={(e) => set(e.target.value)}
                maxLength="79"
                placeholder="qbx7:…"
                autoCapitalize="none"
                spellCheck="false"
                required
              />
            </label>
            <div className="between">
              <span>{t("Pending transactions", "待处理交易")}</span>
              <b>{num(d?.pending)}</b>
            </div>
            <button className="button primary" disabled={!!stage || !d?.writes}>
              <Pickaxe />
              {stage || t("Mine one block", "挖一个区块")}
            </button>
            <a href={adminLink("wallet")}>
              <Wallet />
              {t("Open operator wallet", "打开管理员钱包")}
            </a>
          </form>
          {!!tries && <code>{num(tries)} hashes</code>}
          <Note error={error} />
        </section>
        <section className="panel stack">
          {found ? (
            <>
              <small className="led on">
                {t("Block accepted", "已接收区块")}
              </small>
              <h2>#{found.height}</h2>
              <Address value={found.hash} />
              <h3>+{coins(found.reward + found.fees)} QBX</h3>
              <span>
                {found.count} TX · {t("Fees", "手续费")} {coins(found.fees)} QBX
              </span>
              <a href={link("explorer", "#block-" + found.height)}>
                {names.explorer}
                <ArrowUpRight />
              </a>
            </>
          ) : (
            <>
              <small>SHA3-512</small>
              <h2>{t("Device mining", "设备挖矿")}</h2>
              <p>
                {t(
                  "Your device computes a single proof after confirmation. The node checks it before crediting the reward and fees. Allow 10 seconds between blocks.",
                  "确认后设备只计算一次区块证明，节点验证后记入奖励和手续费。每个区块至少间隔 10 秒。",
                )}
              </p>
              <p>
                {t(
                  "Keep this tab open. You can check the result in the explorer.",
                  "请保持页面打开，可在浏览器中查看结果。",
                )}
              </p>
            </>
          )}
        </section>
      </div>
    </>
  );
}
function Docs() {
  return (
    <>
      <PageIntro title={t("Developer guide", "开发指南")}>
        {t(
          "Core 0.7 Standard · Three nodes on one host. Use a disposable wallet.",
          "核心 0.7 标准版 · 三个节点位于同一台主机。请使用测试钱包。",
        )}
      </PageIntro>
      <div className="cols">
        <div className="panel stack">
          <h2>{t("Network tools", "网络工具")}</h2>
          <PaperLinks />
          {[
            [link("explorer"), t("Block explorer", "区块浏览器")],
            [link("wallet"), t("Address lookup", "地址查询")],
            [link("network"), t("Node status", "节点状态")],
            [paper + "#unit", t("Qit converter", "Qit 换算")],
            [paper + "#blocks", t("Network rules", "网络规则")],
            [paper + "#contracts", t("Contracts & VM1", "合约与 VM1")],
            [paper + "#security", t("Security model", "安全模型")],
            [paper + "#ai", t("AI risks", "人工智能风险")],
          ].map(([url, label]) => (
            <a href={url} key={url} className="between item">
              {label}
              <ArrowUpRight />
            </a>
          ))}
        </div>
        <section className="panel stack">
          <h2>{t("Core downloads", "下载核心软件")}</h2>
          <p>
            {t(
              "The local kit starts an independent ledger. It cannot change the hosted testnet.",
              "本机软件包创建独立账本，无法更改托管测试网。",
            )}
          </p>
          {[
            "QBX-Core-0.7.0.zip",
            "QBX-Core-0.7.0.sha256",
            "QBX-Studio.html",
          ].map((name) => (
            <a key={name} href={"/" + name} download className="button">
              <Download />
              {name}
            </a>
          ))}
          <p>
            {t(
              "The test network is experimental. Only the operator can broadcast a signed payment or submit a block.",
              "本网络仅供测试。只有管理员可广播签名付款或提交区块。",
            )}
          </p>
          <a href="/NOTICE.txt">{t("Third-party notices", "第三方许可")}</a>
        </section>
      </div>
    </>
  );
}
export function App() {
  const [info, reload] = useLoad(() => api("summary"), page, 6200);
  const d = info.data;
  useEffect(() => {
    if (document.querySelector('link[rel="canonical"]')) return;
    document.title =
      page === "home"
        ? "QBX · Quantum Bitcoin"
        : "QBX · " + names[page] + " · Testnet";
  }, []);
  return (
    <>
      <Header live={!!d} />
      <main className="wrap">
        <Note error={info.error} />
        {page === "home" || page === "network" ? (
          <Home d={d} />
        ) : page === "docs" ? (
          <Docs />
        ) : !owner ? (
          <Watch d={d} />
        ) : (
          <>
            <PageIntro
              title={
                page === "mine"
                  ? t("Mining", "挖矿")
                  : t("Core wallet", "核心钱包")
              }
            >
              {t(
                "Test units only. Save an encrypted backup before closing a private window.",
                "仅限测试币。关闭隐私浏览窗口前请保存加密备份。",
              )}
            </PageIntro>
            {d && !d.writes && <Note error={message(Error("readonly"))} />}
            {page === "wallet" ? (
              <WalletPage d={d} reload={reload} />
            ) : (
              <Mining d={d} reload={reload} />
            )}
          </>
        )}
      </main>
      <footer>
        <div className="wrap between">
          <a className="brand" href={link("home")}>
            <Mark />
            QBX
          </a>
          <a href={link("docs")}>{names.docs}</a>
          <a href={paper}>
            {paperLabel} <ArrowUpRight />
          </a>
          <a href={link("network")}>{names.network}</a>
        </div>
      </footer>
    </>
  );
}
if (typeof document !== "undefined") createRoot(document.getElementById("root")).render(<App />);
