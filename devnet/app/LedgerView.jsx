"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Activity,
  Blocks,
  Box,
  Coins,
  Copy,
  Check,
  Search,
  ArrowRight,
  X,
  Download,
  Pickaxe,
  Users,
  QrCode,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  ArrowRightLeft,
  BookOpen,
  ChartNoAxesCombined,
  CircleCheck,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  resolveSearch,
  qbx,
  addressTotals,
  movements,
  detailParams,
} from "../core/explorer.mjs";
import { format, reward, validAddress, NETWORK } from "../core/network.mjs";
import { pageCsv, receipt } from "../core/station.mjs";
import { Contacts, useBook } from "./Station";
const route = (key = "") => "#explorer" + (key ? "/" + key : "");
const accountLink = (a) => route("address/" + a);
const txLink = (id) => route("tx/" + id);
const short = (s, n = 7) => s.slice(0, n) + "…" + s.slice(-n);
const integer = (n) => n.toLocaleString("en-US");
const utc = (seconds) =>
  new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ") +
  " UTC";
// One shared tick for all the visible block and transfer ages.
const clocks = new Set();
let clockTimer, clockSeconds = 0;
const clockValue = () => clockSeconds;
const serverClock = () => 0;
function tick() {
  if (document.hidden) return;
  clockSeconds = Math.floor(Date.now() / 1000);
  clocks.forEach((notify) => notify());
}
function subscribeTime(notify) {
  if (!clocks.size) {
    tick();
    clockTimer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
  }
  clocks.add(notify);
  return () => {
    clocks.delete(notify);
    if (!clocks.size) {
      clearInterval(clockTimer);
      document.removeEventListener("visibilitychange", tick);
    }
  };
}
export function Age({ seconds, t }) {
  const now = useSyncExternalStore(subscribeTime, clockValue, serverClock);
  const delta = Math.max(0, now - seconds);
  const label =
    delta < 60
      ? delta + t("s ago", " 秒前")
      : delta < 3600
        ? Math.floor(delta / 60) + t("m ago", " 分钟前")
        : delta < 86400
          ? Math.floor(delta / 3600) + t("h ago", " 小时前")
          : Math.floor(delta / 86400) + t("d ago", " 天前");
  return (
    <time
      dateTime={new Date(seconds * 1000).toISOString()}
      title={utc(seconds)}
    >
      {now ? label : utc(seconds)}
    </time>
  );
}
function Address({ value }) {
  return (
    <a title={value} className="lx-hash" href={accountLink(value)}>
      {short(value)}
    </a>
  );
}
function Share({ t, path }) {
  const [done, set] = useState(false);
  return (
    <button
      type="button"
      className="link"
      onClick={async () => {
        const url = new URL(location.href);
        url.search = "";
        if (document.documentElement.lang === "zh-CN")
          url.searchParams.set("lang", "zh-CN");
        url.hash = route(path);
        try {
          await navigator.clipboard.writeText(url.href);
          set(true);
          setTimeout(() => set(false), 1800);
        } catch {
          window.prompt(
            t("Copy explorer link", "复制区块浏览器链接"),
            url.href,
          );
        }
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? t("Copied", "已复制") : t("Copy link", "复制链接")}
    </button>
  );
}
export function SearchBox({ t, query = "", normalizeNumber = String, hero = false, compact = false }) {
  const [term, type] = useState(query),
    [error, fail] = useState(false);
  const parsed = resolveSearch(normalizeNumber(term));
  function go(e) {
    e.preventDefault();
    if (parsed.view === "invalid") {
      fail(true);
      return;
    }
    const value = parsed.q
      ? (parsed.kind && parsed.kind !== "block" ? parsed.kind + "/" : "") +
        parsed.q
      : parsed.view === "overview"
        ? ""
        : parsed.view;
    location.hash = route(value);
  }
  return (
    <div className="lx-search">
      <form className="find" onSubmit={go}>
        <Search />
        <input
          autoComplete="off"
          autoCapitalize="none"
          maxLength={150}
          spellCheck={false}
          aria-label={t("Search chain", "搜索区块链")}
          value={term}
          onChange={(e) => {
            type(e.target.value);
            fail(false);
          }}
          placeholder={compact ? t("Search", "搜索") : hero ? t("Block, transaction ID or address", "搜索区块、交易 ID 或地址") : t(
            "Address, TX ID, height or hash",
            "地址、交易 ID、区块高度或哈希",
          )}
        />
        {term && (
          <button
            type="button"
            className="icon"
            aria-label={t("Clear", "清除")}
            onClick={() => {
              type("");
              fail(false);
            }}
          >
            <X size={18} />
          </button>
        )}
        <button className="btn primary" aria-label={t("Search", "搜索")}>
          {hero ? <ArrowRight size={22} /> : <><Search size={20} />
          <span>{t("Search", "搜索")}</span></>}
        </button>
      </form>
      {error && (
        <p role="alert">
          {t(
            "Check the address and its qbx5 checksum, or enter a block height, block hash or transfer ID.",
            "请检查地址和 qbx5 校验码，或输入区块高度、区块哈希或交易 ID。",
          )}
        </p>
      )}
      {validAddress(parsed.q) && !parsed.kind && (
        <div className="lx-resolve">
          <a href={accountLink(parsed.q)}>{t("Find address", "查找地址")}</a>
          <a href={txLink(parsed.q)}>{t("Find transaction", "查找交易")}</a>
        </div>
      )}
    </div>
  );
}
function Cube({ full }) {
  return (
    <svg viewBox="0 0 64 68" width="57" height="62" aria-hidden="true">
      <path d="M3 19 32 3 61 19 32 35Z" fill={full ? "#54ffb0" : "#9de6e1"} />
      <path d="M3 19 32 35V65L3 49Z" fill={full ? "#1aa16b" : "#327d74"} />
      <path d="M61 19 32 35V65L61 49Z" fill={full ? "#0d6a3d" : "#194940"} />
      <path
        d="M3 19 32 35 61 19M32 35V65M3 29 32 45 61 29M3 39 32 55 61 39M13 14 42 30V59M23 8 52 24V54M51 14 22 30V59M41 8 12 24V54"
        stroke="#fff9"
        strokeWidth=".8"
        fill="none"
      />
    </svg>
  );
}
function Intro({ t, tip, overview, rows }) {
  const recent = rows.slice(0, 8);
  return (
    <>
      <div className="lx-metrics">
        {[
          [
            Blocks,
            t("Block height", "区块高度"),
            integer(tip.height),
            integer(overview.blocksDay) + t(" in 24h", " 个区块 · 24 小时"),
            "blocks",
          ],
          [
            ArrowRightLeft,
            t("Transactions", "转账交易"),
            integer(overview.transfers),
            integer(overview.transfersDay) + t(" in 24h", " 笔转账 · 24 小时"),
            "transactions",
          ],
          [
            Users,
            t("Addresses", "地址数"),
            integer(overview.addresses),
            t("View balances", "查看余额"),
            "accounts",
          ],
          [
            Coins,
            t("24h volume", "24 小时转账量"),
            qbx(overview.dayVolume) + " QBX",
            t("Transfers only", "仅转账"),
            "transactions",
          ],
        ].map(([Icon, label, num, detail, tab]) => (
          <a key={label} href={route(tab)}>
            <small>
              <Icon size={18} />
              {label}
            </small>
            <strong>{num}</strong>
            <small>{detail}</small>
          </a>
        ))}
      </div>
      {recent.length > 0 && (
        <section className="lx-strip">
          <div className="lx-mined">
            <small>{t("Last block", "最新区块")}</small>
            <strong>
              <Age t={t} seconds={recent[0].time} />
            </strong>
            <a className="link" href="#network">
              <Activity />
              {t("View charts", "查看图表")}
            </a>
          </div>
          <div className="lx-rail">
            {recent.map((r) => (
              <a key={r.height} href={route(r.height)} title={r.hash}>
                <b>#{r.height}</b>
                <Cube full={!!r.txid} />
                <small>
                  {r.txid
                    ? t("1 transfer", "1 笔转账")
                    : t("Reward only", "仅奖励")}
                </small>
              </a>
            ))}
          </div>
          <div className="lx-next">
            <small>{t("Next reward", "下一区块奖励")}</small>
            <strong>{format(reward(tip.height + 1))} QBX</strong>
            <small>
              {t("Difficulty", "难度")} · {tip.next}
              {t(" bits", " 位")}
            </small>
          </div>
        </section>
      )}
    </>
  );
}
function NoData({ t, type }) {
  const first = type === "first",
    tx = type === "tx";
  return (
    <div className="lx-blank">
      <Box size={31} />
      <h3>
        {first
          ? t("Ready for the first block", "等待第一个区块")
          : tx
            ? t("No transfers yet", "暂无转账")
            : t("No matching records", "没有匹配记录")}
      </h3>
      <p>
        {first
          ? t(
              "Mine one block with a test address to start the chain.",
              "使用测试地址挖出第一个区块，启动区块链。",
            )
          : tx
            ? t(
                "Confirmed transfers will appear here. Mining rewards are listed separately.",
                "此处显示已确认的转账。挖矿奖励单独列出。",
              )
            : t(
                "Check the search or choose a different filter.",
                "请检查搜索内容或选择其他筛选条件。",
              )}
      </p>
      <a className="link" href={first ? "#mining" : tx ? "#wallet" : route()}>
        {first
          ? t("Open mining", "前往挖矿")
          : tx
            ? t("Open wallet", "打开钱包")
            : t("Explorer home", "浏览器首页")}
      </a>
    </div>
  );
}
function BoxTitle({ t, title, Icon, tab }) {
  return (
    <div className="lx-title">
      <h3>
        <Icon size={22} />
        {title}
      </h3>
      {tab && <a href={route(tab)}>{t("View all", "查看全部")}</a>}
    </div>
  );
}
function BlockList({ t, rows, compact = false }) {
  return (
    <div className="lx-list">
      {rows.map((r) => (
        <article key={r.height} className="lx-blockrow">
          <a
            href={route(r.height)}
            className="lx-cubelink"
            aria-label={t("Block", "区块") + " " + r.height}
          >
            <Cube full={!!r.txid} />
          </a>
          <div>
            <a href={route(r.height)}>#{r.height}</a>
            <small>
              <Age t={t} seconds={r.time} />
            </small>
          </div>
          <div>
            <small>{t("Miner", "矿工")}</small>
            <Address value={r.miner} />
          </div>
          {!compact && (
            <div className="lx-extra">
              <small>{t("Block hash", "区块哈希")}</small>
              <a className="lx-hash" href={route(r.hash)}>
                {short(r.hash, 9)}
              </a>
            </div>
          )}
          <div className="lx-amount">
            <b>{format(reward(r.height))} QBX</b>
            <small>
              {r.txid ? (
                <a href={txLink(r.txid)}>{t("1 transfer", "1 笔转账")}</a>
              ) : (
                t("Reward only", "仅奖励")
              )}
            </small>
          </div>
        </article>
      ))}
    </div>
  );
}
function FlowList({ t, items, tip }) {
  return (
    <div className="lx-list">
      {items.map(({ row: r, kind, id, from, to, amount }) => (
        <article key={r.height + kind} className="lx-move">
          <div className="lx-line">
            <a href={id ? txLink(id) : route(r.height)} className="lx-hash">
              {id ? short(id, 9) : t("Block reward", "区块奖励")}
            </a>
            <a href={route(r.height)} className="lx-height">
              #{r.height}
            </a>
            <small>
              <Age t={t} seconds={r.time} />
            </small>
          </div>
          <div className="lx-line lx-value">
            <div className="lx-path">
              {from ? (
                <Address value={from} />
              ) : (
                <span>{t("Issuance", "发行")}</span>
              )}
              <span className="lx-to">{t("to", "至")}</span>
              <Address value={to} />
            </div>
            <b className={kind === "sent" ? "lx-out" : "lx-in"}>
              {kind === "sent" ? "−" : kind === "transfer" ? "" : "+"}
              {amount} QBX
            </b>
          </div>
          <small className="lx-confirm">
            <CircleCheck size={14} />
            {integer(tip.height - r.height + 1)}{" "}
            {tip.height === r.height
              ? t("confirmation", "次确认")
              : t("confirmations", "次确认")}
          </small>
        </article>
      ))}
    </div>
  );
}
export function Latest({ t, tip, rows, transfers }) {
  return (
    <div className="lx-duo">
      <section className="lx-card">
        <BoxTitle
          t={t}
          Icon={Blocks}
          title={t("Latest blocks", "最新区块")}
          tab="blocks"
        />
        {rows.length ? (
          <BlockList t={t} rows={rows.slice(0, 6)} compact />
        ) : (
          <NoData type="first" t={t} />
        )}
      </section>
      <section className="lx-card">
        <BoxTitle
          t={t}
          Icon={ReceiptText}
          title={t("Latest transactions", "最新交易")}
          tab="transactions"
        />
        {transfers.length ? (
          <FlowList
            t={t}
            items={movements(transfers.slice(0, 4), "", "all", true)}
            tip={tip}
          />
        ) : (
          <NoData t={t} type="tx" />
        )}
      </section>
    </div>
  );
}
export function HomeLatest({ api, t, tip, rows }) {
  const [result, set] = useState(null);
  useEffect(() => {
    let live = true;
    let timer;
    const request = () =>
      api({ view: "transfers" })
        .then((data) => {
          if (live) set(data);
        })
        .catch(() => {
          if (live) {
            set({ error: true });
            timer = setTimeout(request, 30000);
          }
        });
    request();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, tip.hash]);
  if (result?.error)
    return (
      <p role="status">
        {t("Transaction feed unavailable.", "交易列表暂时不可用。")}
      </p>
    );
  if (result?.tip.hash !== tip.hash)
    return <p role="status">{t("Fetching transactions…", "正在读取交易…")}</p>;
  return <Latest t={t} tip={tip} rows={rows} transfers={result.rows} />;
}
function Rankings({ data, t, miners }) {
  const entries = miners ? data.miners : data.accounts;
  return (
    <section className="lx-card">
      <BoxTitle
        t={t}
        Icon={miners ? Pickaxe : Users}
        title={
          miners
            ? t("Top miners by blocks", "按出块数排名的矿工")
            : t("Top balances", "余额排名")
        }
      />
      {!entries.length ? (
        <NoData t={t} type="first" />
      ) : (
        <>
          <p className="lx-caption">
            {t(
              "Up to 20 addresses on this private test ledger.",
              "最多显示此私有测试账本上的 20 个地址。",
            )}
          </p>
          {entries.map((r, i) => (
            <div className="lx-rank" key={r.address}>
              <span>{i + 1}</span>
              <Address value={r.address} />
              <div>
                <small>
                  {miners
                    ? t("Last block", "最新区块")
                    : t("Sent transfers", "转出笔数")}
                </small>
                {miners ? (
                  <a href={route(r.latest)}>#{r.latest}</a>
                ) : (
                  integer(r.nonce)
                )}
              </div>
              <div className="lx-amount">
                <b>
                  {miners
                    ? integer(r.blocks) +
                      (r.blocks === 1
                        ? t(" block", " 个区块")
                        : t(" blocks", " 个区块"))
                    : format(r.balance) + " QBX"}
                </b>
                <progress
                  max={miners ? data.tip.height : data.tip.supply || 1}
                  value={miners ? r.blocks : r.balance}
                  aria-label={
                    miners
                      ? t("Block share", "出块占比")
                      : t("Supply share", "发行量占比")
                  }
                />
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
function AddressDetail({
  t,
  account,
  role,
  onFilter,
  book,
  CopyValue,
  Notice,
}) {
  const total = addressTotals(account),
    stats = account.stats;
  return (
    <section className="lx-card lx-account">
      <div className="lx-title">
        <h3>
          <QrCode size={23} />
          {t("Address", "地址")}
        </h3>
        <Share t={t} path={"address/" + account.address} />
      </div>
      <div className="lx-accountintro">
        <QRCodeSVG
          value={account.address}
          marginSize={4}
          size={116}
          title={t("QBX address", "QBX 地址")}
        />
        <div>
          <small>{t("Test balance", "测试币余额")}</small>
          <h2>{format(account.balance)} QBX</h2>
          <CopyValue value={account.address} />
        </div>
      </div>
      <div className="lx-totals">
        {[
          [t("Received", "转入"), total.received],
          [t("Sent", "转出"), total.sent],
          [t("Mining rewards", "挖矿奖励"), total.rewards],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v} QBX</strong>
          </div>
        ))}
      </div>
      {stats.earliest && (
        <div className="lx-interval">
          <span>
            {t("First block", "首个区块")}{" "}
            <a href={route(stats.earliest)}>#{stats.earliest}</a>
          </span>
          <span>
            {t("Last block", "最新区块")}{" "}
            <a href={route(stats.latest)}>#{stats.latest}</a>
          </span>
        </div>
      )}
      <Contacts t={t} book={book} initial={account.address} Notice={Notice} />
      <div className="choices rolefilter">
        {[
          ["all", t("All blocks", "全部区块"), stats.events],
          ["sent", t("Sent", "转出"), stats.outgoing],
          ["received", t("Received", "转入"), stats.incoming],
          ["mined", t("Mined", "挖矿"), stats.mined],
        ].map(([key, title, n]) => (
          <button
            key={key}
            aria-pressed={key === role}
            onClick={() => onFilter(key)}
          >
            {title} · {integer(n)}
          </button>
        ))}
      </div>
    </section>
  );
}
export function Transaction({
  t,
  tip,
  row: r,
  block: b,
  CopyValue,
  Notice,
  save,
}) {
  const [checked, verify] = useState(null);
  const link = "tx/" + r.txid;
  const check = (download = false) => {
    try {
      const item = receipt(r, b, tip);
      verify(true);
      if (download) save("QBX-test-" + r.txid.slice(0, 12) + ".json", item);
    } catch {
      verify(false);
    }
  };
  return (
    <section className="panel lx-transaction">
      <div className="lx-title">
        <h3>
          <ReceiptText />
          {t("Transaction", "交易")}
        </h3>
        <Share t={t} path={link} />
      </div>
      <div className="lx-receipt">
        <strong>{format(r.amount)} QBX</strong>
        <small className="lx-confirm">
          <CircleCheck size={18} />
          {t("Confirmed", "已确认")} · {integer(tip.height - r.height + 1)}{" "}
          {tip.height === r.height
            ? t("confirmation", "次确认")
            : t("confirmations", "次确认")}
        </small>
      </div>
      <small>{t("Transaction ID", "交易 ID")}</small>
      <CopyValue value={r.txid} />
      <div className="lx-wire">
        <div>
          <small>{t("Sender", "发送方")}</small>
          <a className="lx-hash" href={accountLink(r.sender)}>
            {r.sender}
          </a>
        </div>
        <span>
          <ArrowRightLeft size={23} />
        </span>
        <div>
          <small>{t("Recipient", "收款方")}</small>
          <a className="lx-hash" href={accountLink(r.recipient)}>
            {r.recipient}
          </a>
        </div>
      </div>
      <dl>
        {[
          [
            t("Included in", "所属区块"),
            <a key="block" className="link" href={route(r.height)}>
              #{r.height}
            </a>,
          ],
          [t("Time", "时间"), utc(r.time)],
          [t("Network", "网络"), NETWORK],
          [t("Fee", "手续费"), "0 QBX"],
          [t("Sender nonce", "发送方序号"), String(b.tx.nonce)],
          [t("Signature scheme", "签名算法"), "ML-DSA-87"],
          [
            t("Encoded size", "编码大小"),
            new TextEncoder().encode(JSON.stringify(b.tx)).length +
              t(" bytes", " 字节"),
          ],
        ].map(([label, v]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>{t("Raw transaction", "原始交易")}</summary>
        <pre tabIndex={0}>{JSON.stringify(b.tx, null, 2)}</pre>
      </details>
      <div className="actions">
        <button className="btn primary" onClick={() => check()}>
          <ShieldCheck />
          {t("Check proof & signature", "验证工作量及签名")}
        </button>
        <button
          className="link"
          onClick={() => save("QBX-tx-" + r.txid + ".json", b.tx)}
        >
          <Download />
          {t("Transaction JSON", "交易 JSON")}
        </button>
        {checked === true && (
          <button className="link" onClick={() => check(true)}>
            <ReceiptText />
            {t("Test receipt", "测试回执")}
          </button>
        )}
      </div>
      {checked !== null && (
        <Notice bad={!checked}>
          {checked
            ? t(
                "Signature and block proof match. Replay the chain to check balances and ordering.",
                "签名和区块工作量验证通过。请重放区块链以验证余额与顺序。",
              )
            : t(
                "Check failed. Refresh the transaction.",
                "验证失败，请刷新交易。",
              )}
        </Notice>
      )}
    </section>
  );
}
export function BlockExtras({ t, row: r, block, tip }) {
  return (
    <div className="lx-blockextra">
      <div className="lx-blockdata">
        <small>
          <Box size={17} />
          {new TextEncoder().encode(JSON.stringify(block)).length}
          {t(" bytes", " 字节")}
        </small>
        <small>
          {t("Cumulative work", "累计工作量")} · {integer(r.work ?? 0)}
        </small>
        <Share t={t} path={r.hash} />
      </div>
      <div className="lx-reward">
        <span>
          <Coins size={18} />
          {t("Block reward", "区块奖励")}
        </span>
        <Address value={r.miner} />
        <b>{format(reward(r.height))} QBX</b>
      </div>
      {r.txid && (
        <FlowList
          t={t}
          tip={tip}
          items={movements([{ ...r, time: block.time }], "", "all", true)}
        />
      )}
    </div>
  );
}
export function LedgerView(props) {
  const {
    t,
    zh,
    tip,
    query,
    normalizeNumber,
    api,
    refresh,
    Notice,
    BlockDetail,
    Verifier,
    download,
    explain,
  } = props;
  const parsed = resolveSearch(query),
    { view, q } = parsed;
  const overview = view === "overview",
    listing = view === "blocks" || view === "transactions";
  const book = useBook();
  const [role, filter] = useState("all"),
    [pages, paginate] = useState([]),
    [response, set] = useState(null),
    [failure, error] = useState(null),
    [revision, force] = useState(0);
  const before = pages.at(-1),
    params = JSON.stringify(detailParams(parsed, role, before)),
    hash = tip?.hash;
  const scope = params + "-" + hash;
  useEffect(() => {
    if (!hash || view === "invalid") return;
    let live = true;
    async function load() {
      try {
        const r = await api(JSON.parse(params));
        if (live) {
          if (r.tip.hash !== hash) {
            refresh();
            return;
          }
          set({ scope, data: r });
          error(null);
        }
      } catch (e) {
        if (live) {
          error({ scope, revision, message: e.message });
          set(null);
        }
      }
    }
    load();
    const timer = overview
      ? setInterval(() => {
          if (!document.hidden) load();
        }, 60000)
      : null;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [scope, params, hash, revision, api, refresh, view, overview]);
  const err = failure?.scope === scope && failure.revision === revision && failure.message;
  const data = scope === response?.scope ? response.data : null;
  const isTx = data?.block?.tx && q === data.rows[0].txid;
  const headers = [
    ["", t("Overview", "概览")],
    ["blocks", t("Blocks", "区块")],
    ["transactions", t("Transactions", "交易")],
    ["miners", t("Miners", "矿工")],
    ["accounts", t("Addresses", "地址")],
  ];
  const active = overview
    ? ""
    : data?.lookup
      ? "accounts"
      : isTx
        ? "transactions"
        : data?.block
          ? "blocks"
          : view;
  return (
    <main className="wrap content lx-body lx">
      <div className="lx-heading">
        <div>
          <div className="eyebrow">
            <i />
            {t("Private testnet", "私有测试网")} · QBX 0.5
          </div>
          <h1>{t("QBX Explorer", "QBX 区块浏览器")}</h1>
        </div>
        <button
          className="link"
          onClick={() => {
            refresh();
            force(revision + 1);
          }}
        >
          <RefreshCw />
          {t("Refresh", "刷新")}
        </button>
      </div>
      <SearchBox t={t} query={q} normalizeNumber={normalizeNumber} />
      <div
        className="lx-tabs"
        role="navigation"
        aria-label={t("Explorer sections", "区块浏览器栏目")}
      >
        {headers.map(([key, title]) => (
          <a
            href={route(key)}
            key={key}
            aria-current={active === key ? "page" : undefined}
            aria-label={title}
          >
            {key === "transactions" ? (
              <>
                <span className="lx-longlabel">{title}</span>
                <span className="lx-shortlabel">{t("Txs", "交易")}</span>
              </>
            ) : (
              title
            )}
          </a>
        ))}
      </div>
      {view === "invalid" ? (
        <Notice bad>
          {t(
            "Invalid search. Enter a block height, hash, transaction ID or QBX address.",
            "搜索无效。请输入区块高度、哈希、交易 ID 或 QBX 地址。",
          )}
        </Notice>
      ) : err ? (
        <Notice bad>{explain(err)}</Notice>
      ) : !data ? (
        <p role="status">
          {t("Waiting for the web node…", "正在等待网页节点…")}
        </p>
      ) : overview ? (
        <>
          <Intro t={t} tip={tip} rows={data.rows} overview={data.overview} />
          <Latest
            t={t}
            rows={data.rows}
            transfers={data.overview.latest}
            tip={tip}
          />
        </>
      ) : data.miners ? (
        <Rankings data={data} t={t} miners={view === "miners"} />
      ) : data.block ? (
        isTx ? (
          <Transaction {...props} row={data.rows[0]} block={data.block} />
        ) : (
          <BlockDetail
            key={data.rows[0].hash}
            row={data.rows[0]}
            block={data.block}
          />
        )
      ) : (
        <>
          {data.lookup && (
            <AddressDetail
              {...props}
              account={data.lookup}
              book={book}
              role={role}
              onFilter={(v) => {
                filter(v);
                paginate([]);
              }}
            />
          )}
          <section className="lx-card">
            <BoxTitle
              t={t}
              title={
                data.lookup
                  ? t("Address activity", "地址动态")
                  : view === "transactions"
                    ? t("Confirmed transactions", "已确认交易")
                    : listing
                      ? t("All blocks", "全部区块")
                      : t("Search results", "搜索结果")
              }
              Icon={view === "blocks" ? Blocks : ReceiptText}
            />
            {data.rows.length === 0 ? (
              <NoData
                t={t}
                type={
                  view === "transactions" && !before
                    ? "tx"
                    : listing && !tip.height
                      ? "first"
                      : ""
                }
              />
            ) : view === "blocks" ? (
              <BlockList t={t} rows={data.rows} />
            ) : (
              <FlowList
                t={t}
                items={movements(
                  data.rows,
                  data.lookup?.address,
                  role,
                  !data.lookup,
                )}
                tip={tip}
              />
            )}
            <div className="lx-pager">
              {data.rows.length > 0 && (
                <button
                  className="link"
                  onClick={() => {
                    try {
                      download(
                        "QBX-v5-" + data.rows[0].height + ".csv",
                        pageCsv(data.rows, zh),
                        "text/csv;charset=utf-8",
                      );
                    } catch {
                      error({ scope, revision, message: "Invalid block" });
                    }
                  }}
                >
                  <Download />
                  {t("Export this page as CSV", "导出本页为 CSV")}
                </button>
              )}
              {!!(pages.length || data.more) && (
                <div>
                  {pages.length > 0 && (
                    <button
                      className="link"
                      onClick={() => {
                        paginate(pages.slice(0, -1));
                        window.scrollTo(0, 0);
                      }}
                    >
                      {t("Newer", "较新记录")}
                    </button>
                  )}
                  <span>
                    {t("Page", "页")} {pages.length + 1}
                  </span>
                  {data.more && (
                    <button
                      className="link"
                      onClick={() => {
                        paginate([...pages, data.rows.at(-1).height]);
                        window.scrollTo(0, 0);
                      }}
                    >
                      {t("Older", "较早记录")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        </>
      )}
      <div className="lx-tools">
        <a href="#network" className="link">
          <ChartNoAxesCombined />
          {t("Network charts", "网络图表")}
        </a>
        <a href="#network/peers" className="link">
          <Users />
          {t("Core 0.6 status", "核心程序 0.6 状态")}
        </a>
        <a href="#network/guide" className="link">
          <BookOpen />
          {t("Quick start", "快速入门")}
        </a>
      </div>
      {!data?.lookup && (
        <div className="watchlist">
          <Contacts t={t} book={book} Notice={Notice} />
        </div>
      )}
      <Verifier />
    </main>
  );
}
