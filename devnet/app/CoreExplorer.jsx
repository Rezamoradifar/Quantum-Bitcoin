"use client";
import { useEffect, useRef, useState } from "react";
import {
  Blocks,
  Box,
  ClipboardCheck,
  Clock3,
  Download,
  FileCheck2,
  FileUp,
  FlaskConical,
  Layers3,
  Network,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  coreAddress,
  displayCoreAddress,
  MAX_HISTORY,
  MAX_VIEW,
  readCoreView,
  replayCore,
} from "../core/core-view.mjs";
import { format } from "../core/network.mjs";
import { readLocalReports, tipComparison } from "../core/local-status.mjs";
import record from "../core/core-record.json";

const sample = readCoreView(JSON.stringify(record));
const num = (v) => v.toLocaleString("en-US");
const cut = (s) => s.slice(0, 7) + "…" + s.slice(-6);
const when = (sec, zh) =>
  new Date(sec * 1000).toLocaleString(zh ? "zh-CN" : "en-GB", {
    timeZone: "UTC",
    hour12: false,
  }) + " UTC";

export function ChainTabs({ t, core = false }) {
  return (
    <div
      className="chain-mode"
      role="group"
      aria-label={t("Choose ledger", "选择账本")}
    >
      <a href="#live" aria-current={!core ? "page" : undefined}>
        <Blocks size={15} />
        {t("Web 0.5", "网页 0.5")}
      </a>
      <a href="#live/core" aria-current={core ? "page" : undefined}>
        <Network size={15} />
        {t("Core", "核心")}
      </a>
    </div>
  );
}
export function CoreSearch({ t, value, set }) {
  return (
    <div className="lx-search">
      <form
        className="find"
        onSubmit={(e) => {
          e.preventDefault();
          document
            .getElementById("core-results")
            ?.scrollIntoView({ block: "start" });
        }}
      >
        <input
          aria-label={t("Search Core 0.6 snapshot", "搜索核心 0.6 快照")}
          placeholder={t(
            "0.6 TX ID, miner, height or hash",
            "0.6 交易 ID、矿工、区块高度或哈希",
          )}
          value={value}
          onChange={(e) => set(e.target.value)}
          autoComplete="off"
          maxLength={128}
          spellCheck={false}
        />
        {value && (
          <button
            type="button"
            className="cv-x"
            aria-label={t("Clear search", "清除搜索")}
            onClick={() => set("")}
          >
            <X size={15} />
          </button>
        )}
        <button
          type="submit"
          className="btn primary"
          aria-label={t("Show results", "显示结果")}
        >
          <Search size={18} />
        </button>
      </form>
    </div>
  );
}
function FileButton({ label, accept, handle, disabled = false, multiple = false }) {
  return (
    <label className="cv-btn">
      <FileUp size={16} />
      {label}
      <input
        aria-label={label}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) handle(multiple ? files : files[0]);
        }}
      />
    </label>
  );
}
function useLocalView(enabled) {
  const [view, set] = useState(null),
    [waiting, wait] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let done = false,
      timer,
      request;
    async function load() {
      clearTimeout(timer);
      request?.abort();
      if (done || document.hidden) {
        set(null);
        return;
      }
      const current = new AbortController();
      request = current;
      const timeout = setTimeout(() => current.abort(), 4500);
      try {
        const r = await fetch("/api/core-view", {
          signal: current.signal,
          cache: "no-store",
          mode: "same-origin",
          redirect: "error",
        });
        if (!r.ok) throw Error();
        const { view } = await r.json();
        const next = readCoreView(
          JSON.stringify(view),
          Math.floor(Date.now() / 1000),
        );
        if (!done && current === request) set(next);
      } catch {
        if (!done && current === request) set(null);
      } finally {
        clearTimeout(timeout);
        if (!done && current === request) {
          wait(false);
          timer = setTimeout(load, 5000);
        }
      }
    }
    load();
    document.addEventListener("visibilitychange", load);
    return () => {
      done = true;
      request?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [enabled]);
  function reset() {
    set(null);
    wait(true);
  }
  return { view, waiting, reset };
}
function Replay({ t, CopyValue, base, source }) {
  const [status, set] = useState(null),
    [address, change] = useState("");
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  function stop() {
    request.current?.abort();
    request.current = null;
    set(null);
    change("");
  }
  async function run(file) {
    stop();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    set({ busy: true });
    try {
      if (!file) {
        const r = await fetch("/QBX-Core-Example.jsonl", {
          signal,
          redirect: "error",
          mode: "same-origin",
        });
        if (!r.ok) throw Error();
        file = await r.blob();
      }
      if (file.size > MAX_HISTORY) throw Error("limit");
      const result = await replayCore(file, {
        signal,
        onProgress: (done, total) => {
          if (!signal.aborted) set({ busy: true, done, total });
        },
      });
      if (!signal.aborted) set({ result });
    } catch (e) {
      if (!signal.aborted)
        set({ error: e.message === "limit" ? "limit" : "invalid" });
    }
  }
  const result = status?.result,
    match =
      result && base?.hash === result.hash && base?.height === result.height;
  const account = result?.accounts.get(coreAddress(address));
  return (
    <section className="cv-replay">
      <div className="cv-actions">
        <FileButton
          label={t("Choose JSONL history", "选择 JSONL 历史文件")}
          accept=".jsonl,.ndjson"
          disabled={status?.busy}
          handle={run}
        />
        {source === "record" && (
          <button
            className="cv-btn purple"
            disabled={status?.busy}
            onClick={() => run(null)}
          >
            <FlaskConical size={16} />
            {t("Replay test history", "重放测试历史")}
          </button>
        )}
        {status && (
          <button className="cv-btn" onClick={stop}>
            {status.busy ? t("Cancel", "取消") : t("Clear result", "清除结果")}
          </button>
        )}
      </div>
      <div role="status" aria-live="polite">
        {status?.busy && (
          <p>
            {t("Verifying blocks…", "正在验证区块…")}{" "}
            {status.total ? num(status.done) + " / " + num(status.total) : ""}
          </p>
        )}
        {status?.error && (
          <p className="cv-warn">
            {status.error === "limit"
              ? t(
                  "The file exceeds a replay limit. Use the Core Python verifier.",
                  "文件超出重放限制。请使用核心程序的 Python 验证工具。",
                )
              : t(
                  "Could not verify this history. Check the Core 0.6 export, signatures and block sequence.",
                  "无法验证历史。请检查核心 0.6 导出文件、签名和区块顺序。",
                )}
          </p>
        )}
        {result && (
          <div className="cv-proof">
            <strong>
              <ShieldCheck size={19} />
              {t("Replay passed", "重放通过")}
            </strong>
            <span>
              {num(result.height)} {t("blocks", "个区块")} ·{" "}
              {num(result.transactions)}{" "}
              {t("ML-DSA-87 signatures", "个 ML-DSA-87 签名")} ·{" "}
              {format(result.supply)} QBX
            </span>
            <span className={!base || match ? "" : "cv-warn"}>
              {!base
                ? t("No snapshot to compare.", "没有可供比较的快照。")
                : match
                  ? t("Tip matches this snapshot.", "链头与此快照一致。")
                  : t(
                      "Different tip. This history and the displayed snapshot end at different blocks.",
                      "链头不同。此历史与当前快照的末尾区块不同。",
                    )}
            </span>
            <CopyValue value={result.hash} />
          </div>
        )}
      </div>
      {result && (
        <label className="cv-watch">
          {t(
            "Look up a balance in the verified file",
            "查询已验证文件中的余额",
          )}
          <input
            value={address}
            onChange={(e) => change(e.target.value)}
            dir="ltr"
            spellCheck={false}
            autoComplete="off"
            placeholder={t(
              "qbx6 address or 64 hex digits",
              "qbx6 地址或 64 位十六进制数字",
            )}
            maxLength={92}
          />
          {address && (
            <output>
              {!coreAddress(address)
                ? t(
                    "Check the Core address and checksum.",
                    "请检查核心地址及校验码。",
                  )
                : account
                  ? format(account.balance) +
                    " QBX · " +
                    t("Nonce", "序号") +
                    " " +
                    account.nonce
                  : t("No account in this history.", "此历史中没有该账户。")}
            </output>
          )}
        </label>
      )}
      <p>
        {t(
          "Your browser checks every block, signature and balance from genesis. The file stays on this device. Compare the final hash with another trusted node.",
          "浏览器从创世区块逐一验证区块、签名和余额。文件仅在本机处理。请用另一个可信节点核对最终哈希。",
        )}
      </p>
      <code>node qbx6.mjs export cluster/node1 history.jsonl</code>
      <small>
        {t(
          "Core folder · 48 MiB, 100,000 blocks or 65,536 accounts maximum",
          "核心程序目录 · 上限为 48 MiB、100,000 个区块或 65,536 个账户",
        )}
      </small>
    </section>
  );
}
export function CoreOverview({ view, t, zh, select, selected }) {
  const { base, report, pending, blocks, confirmed } = view;
  const peak = Math.max(1, ...blocks.map((b) => b.ids.length));
  const matches = report.nodes.filter(
    (n) => n.online && n.hash === base.hash && n.height === base.height,
  ).length;
  return (
    <>
      <section className="cv-grid">
        <article>
          <span>
            <Box />
            {t("Node 1 height", "节点 1 高度")}
          </span>
          <b>#{num(base.height)}</b>
          <small>{cut(base.hash)}</small>
        </article>
        <article>
          <span>
            <Network />
            {t("Matching tips", "链头一致")}
          </span>
          <b
            className={
              matches === report.nodes.length && report.connected
                ? "cv-ok"
                : "cv-warn"
            }
          >
            {matches} / {report.nodes.length}
          </b>
          <small>
            {report.connected
              ? t("Peers connected", "节点已连通")
              : t("Check connections", "请检查连接")}
          </small>
        </article>
        <article>
          <span>
            <Clock3 />
            {t("Pending", "待确认")}
          </span>
          <b>
            {num(pending.length)} <em>/ 256</em>
          </b>
          <small>{t("Node 1 queue", "节点 1 队列")}</small>
        </article>
        <article>
          <span>
            <Layers3 />
            {t("Confirmed", "已确认")}
          </span>
          <b>{num(confirmed.length)}</b>
          <small>
            {t("Blocks shown", "显示区块数")} · {blocks.length}
          </small>
        </article>
      </section>
      <section className="cv-panel cv-trace">
        <div className="cv-title">
          <h2>{t("Block activity", "区块动态")}</h2>
          <small>
            {t("Transfers per block · Max 32", "每区块转账数 · 上限 32")}
          </small>
        </div>
        {blocks.length ? (
          <div className="cv-bars">
            {blocks.map((b) => (
              <button
                key={b.hash}
                title={when(b.time, zh)}
                aria-label={t("Block", "区块") + " " + b.height}
                aria-pressed={selected === b.hash}
                onClick={() => select(b)}
              >
                <b>{b.ids.length}</b>
                <i
                  style={{
                    height: Math.round((b.ids.length / peak) * 58) + 3 + "px",
                    opacity: b.ids.length ? 1 : 0.35,
                  }}
                />
                <span>#{b.height}</span>
              </button>
            ))}
          </div>
        ) : (
          <p>
            {t(
              "Genesis only. Waiting for the first block.",
              "仅有创世区块，正在等待第一个区块。",
            )}
          </p>
        )}
      </section>
    </>
  );
}
function BlockDetails({ block, t, zh, CopyValue, select, base }) {
  if (!block) return null;
  return (
    <section className="cv-panel cv-details">
      <div className="cv-title">
        <h2>
          {t("Block", "区块")} #{block.height}
        </h2>
        <button
          className="cv-btn"
          aria-label={t("Close block", "关闭区块")}
          onClick={() => select(null)}
        >
          <X size={16} />
        </button>
      </div>
      <p>
        {when(block.time, zh)} · {block.bits} {t("bits", "位")} ·{" "}
        {num(base.height - block.height + 1)}{" "}
        {base.height === block.height
          ? t("confirmation", "次确认")
          : t("confirmations", "次确认")}
      </p>
      {[
        [t("Block hash", "区块哈希"), block.hash],
        [t("Previous hash", "上一区块哈希"), block.prev],
        [t("Merkle root", "默克尔树根"), block.root],
        [t("Miner", "矿工"), displayCoreAddress(block.miner)],
      ].map(([label, value]) => (
        <div key={label} className="cv-field">
          <span>{label}</span>
          <CopyValue value={value} />
        </div>
      ))}
      <details>
        <summary>
          {t("Ordered transaction IDs", "有序交易 ID")} · {block.ids.length}
        </summary>
        {block.ids.map((id) => (
          <CopyValue key={id} value={id} />
        ))}
      </details>
    </section>
  );
}

export function filterCore(view, query, mode) {
  const q = query.trim().toLowerCase().replace(/^#/, "");
  const miner = coreAddress(q);
  const prefix = (text) => q.length >= 6 && text.startsWith(q);
  const blocks = view.blocks.filter(
    (b) =>
      !q ||
      q === String(b.height) ||
      prefix(b.hash) ||
      (miner ? b.miner === miner : prefix(b.miner)),
  );
  const queued = view.pending.filter((p) => !q || prefix(p.id));
  const confirmed = view.confirmed.filter((p) => !q || prefix(p.id));
  if (q) return [...queued, ...confirmed, ...blocks];
  return mode === "pending"
    ? queued
    : mode === "confirmed"
      ? confirmed
      : blocks;
}
function Results(props) {
  const [mode, choose] = useState(
    props.view.pending.length ? "pending" : "blocks",
  );
  return (
    <ResultsPage key={props.query} {...props} mode={mode} choose={choose} />
  );
}
function ResultsPage({ view, t, query, select, CopyValue, mode, choose }) {
  const [index, page] = useState(0);
  const searching = !!query.trim();
  const rows = filterCore(view, query, mode);
  const pages = Math.max(1, Math.ceil(rows.length / 7));
  const at = Math.min(index, pages - 1);
  return (
    <section className="cv-panel cv-list" id="core-results">
      <div className="cv-title">
        {searching ? (
          <h2>
            {t("Matching records", "匹配记录")} · {rows.length}
          </h2>
        ) : (
          <div className="cv-tabs">
            {[
              ["pending", t("Pending", "待确认")],
              ["confirmed", t("Confirmed", "已确认")],
              ["blocks", t("Blocks", "区块")],
            ].map(([key, title]) => (
              <button
                key={key}
                aria-pressed={mode === key}
                onClick={() => {
                  choose(key);
                  page(0);
                }}
              >
                {title}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="cv-meta">
        {searching
          ? t(
              "Search this snapshot by height or at least six ID characters.",
              "按区块高度或至少六位 ID 字符搜索此快照。",
            )
          : mode === "pending"
            ? t(
                "Node 1 queue · Peers that saw each ID",
                "节点 1 队列 · 看到各交易 ID 的节点数",
              )
            : mode === "confirmed"
              ? t("Transaction ID · Included in block", "交易 ID · 所在区块")
              : t("Block hash · Transfers", "区块哈希 · 转账数")}
      </div>
      {rows.slice(at * 7, at * 7 + 7).map((row) => (
        <div key={row.id ?? row.hash} className="cv-row">
          <CopyValue compact value={row.id ?? row.hash} />
          {row.seen ? (
            <span className="cv-queue">
              {row.seen}/{view.report.online} {t("peers", "节点")}
            </span>
          ) : (
            <button
              className="cv-jump"
              onClick={() =>
                select(view.blocks.find((b) => b.height === row.height))
              }
            >
              #{row.height} ·{" "}
              {row.ids
                ? row.ids.length + " " + t("TX", "笔")
                : row.confirmations + " " + t("conf.", "次确认")}
            </button>
          )}
        </div>
      ))}
      {!rows.length && (
        <p>
          {searching
            ? t("No matches in this snapshot.", "此快照中没有匹配项。")
            : mode === "pending"
              ? t("The queue is empty.", "队列为空。")
              : t("No records in this range.", "此范围没有记录。")}
        </p>
      )}
      {pages > 1 && (
        <div className="cv-pages">
          <button disabled={!at} onClick={() => page(at - 1)}>
            {t("Previous", "上一页")}
          </button>
          {at + 1} / {pages}
          <button disabled={at === pages - 1} onClick={() => page(at + 1)}>
            {t("Next", "下一页")}
          </button>
        </div>
      )}
    </section>
  );
}
export function StatusRows({ rows, now, zh, t, CopyValue }) {
  const match = tipComparison(rows, now);
  const bytes = (value) => (value / 1048576).toFixed(1) + " MiB";
  return (
    <div className="cv-status-list">
      <div className="cv-title">
        <strong>{rows[0].status.network}</strong>
        <span className={match === "single" ? "" : "cv-warn"}>
          {match === "single" ? t("One node", "单个节点")
            : match === "same-tip" ? t("Same reported tip", "报告的链头一致")
            : match === "different-tips" ? t("Different hashes at the same height", "相同高度的哈希不同")
            : match === "different-heights" ? t("Different heights", "区块高度不同")
            : t("Comparison paused · Check capture times", "暂停比较 · 请核对采集时间")}
        </span>
      </div>
      {rows.map(({ status: s, captured }) => (
        <article key={s.node}>
          <div className="cv-title">
            <strong>{s.node} · #{num(s.head.height)}</strong>
            <small className={!captured || now - captured > 300 || now < captured ? "cv-warn" : ""}>
              {!captured ? t("Capture time unknown", "采集时间未知")
                : (now < captured ? t("Check clock", "请核对时钟")
                  : now - captured > 300 ? t("Over 5 min old", "已超过 5 分钟")
                  : t("Captured", "采集于")) + " · " + when(captured, zh)}
            </small>
          </div>
          <dl>
            {[
              [t("Peers", "相邻节点"), s.peers],
              [t("Pending", "待处理"), s.pending + " / " + s.maxPool],
              [t("Transport", "连接方式"), s.transport === "hybrid" ? t("Hybrid TLS", "混合 TLS") : t("Standard TLS", "标准 TLS")],
              [t("Memory", "常驻内存"), bytes(s.resources.rss)],
              [t("Peak", "内存峰值"), bytes(s.resources.peakKiB * 1024)],
              [t("Ledger", "账本"), bytes(s.resources.ledgerBytes)],
            ].map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
          <div className="cv-field">
            <span>{t("Tip hash", "链头哈希")}</span>
            <CopyValue value={s.head.id} />
          </div>
        </article>
      ))}
    </div>
  );
}

function NodeReports({ t, zh, CopyValue }) {
  const [rows, setRows] = useState([]);
  const [failed, setFailed] = useState(false);
  const [now, update] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    if (!rows.length) return;
    const tick = () => update(Math.floor(Date.now()/1000));
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [rows]);
  function clear() {
    request.current++;
    setFailed(false);
    setRows([]);
  }
  async function load(files) {
    clear();
    const id = request.current;
    try {
      const next = await readLocalReports(files);
      if (id !== request.current) return;
      update(Math.floor(Date.now()/1000));
      setRows(next);
    } catch {
      if (id === request.current) setFailed(true);
    }
  }
  return (
    <details className="cv-panel cv-status" onToggle={(e) => { if (!e.currentTarget.open) clear(); }}>
      <summary>
        <Network size={18} />
        {t("Core 0.7 status", "核心 0.7 状态")}
        <small>{t("Offline", "离线")}</small>
      </summary>
      <p>{t(
        "Choose Save node status in the local Core 0.7 explorer. Open up to 16 reports from different nodes on one network. Each file stays in this tab.",
        "在本机核心版 0.7 浏览器中选择“保存节点状态”。可打开同一网络中最多 16 个不同节点的报告。文件仅在当前标签页内处理。",
      )}</p>
      <div className="cv-actions">
        <FileButton label={t("Open status files", "打开状态文件")} accept=".json" multiple handle={load} />
        {!!rows.length && <button className="cv-btn" onClick={clear}>{t("Clear reports", "清除报告")}</button>}
      </div>
      {failed && <p role="alert" className="cv-warn">{t(
        "Check the network, node names and format. Use a separate Core 0.7 status JSON per node, up to 4 KiB each.",
        "请检查网络、节点名称和文件格式。每个节点使用独立的核心版 0.7 状态 JSON 文件，单个文件不超过 4 KiB。",
      )}</p>}
      {!!rows.length && <StatusRows {...{ rows, now, zh, t, CopyValue }} />}
      <p>{t(
        "These unsigned reports cannot prove chain validity or current connectivity. Only reports captured in the last five minutes are compared. Closing this panel clears them.",
        "这些未签名报告无法证明链的有效性或当前连接状态。仅比较最近五分钟采集的报告。收起面板会清除报告。",
      )}</p>
    </details>
  );
}

export function CoreExplorer({
  t,
  zh,
  localBuild,
  query = "",
  clearQuery,
  CopyValue,
}) {
  const [picked, pick] = useState(
    localBuild ? null : { source: "record", view: sample },
  );
  const [failure, error] = useState(false),
    [selected, select] = useState(null),
    [verify, show] = useState(false);
  const serial = useRef(0);
  useEffect(
    () => () => {
      serial.current++;
    },
    [],
  );
  const local = useLocalView(localBuild && !picked);
  const view = picked?.view ?? local.view,
    source = picked?.source ?? "local";
  const block = view?.blocks.find((b) => b.hash === selected);
  function switchView(choice) {
    serial.current++;
    error(false);
    if (!choice) local.reset();
    pick(choice ? { ...choice, rev: serial.current } : null);
    select(null);
    clearQuery?.();
    show(false);
  }
  async function loadFile(file) {
    const id = ++serial.current;
    try {
      if (!file.size || file.size > MAX_VIEW) throw Error();
      const snapshot = readCoreView(await file.text());
      if (id === serial.current) switchView({ source: "file", view: snapshot });
    } catch {
      if (id === serial.current) error(true);
    }
  }
  function choose(b) {
    select(b?.hash ?? null);
    if (b)
      requestAnimationFrame(() =>
        document
          .querySelector(".cv-details")
          ?.scrollIntoView({ block: "nearest" }),
      );
  }
  return (
    <main className="pulse cv">
      <section className="pulse-heading">
        <h1>{t("Core Explorer", "核心区块浏览器")}</h1>
        <ChainTabs core t={t} />
      </section>
      <div className="pulse-body">
        <NodeReports {...{ t, zh, CopyValue }} />
        <div className="cv-toolbar">
          <div
            className={
              "cv-source " + (source === "local" && view ? "active" : "")
            }
          >
            <strong>
              0.6 · {source === "record"
                ? t("Recorded test · Offline", "测试记录 · 离线")
                : source === "file"
                  ? t("Imported snapshot · Offline", "已导入快照 · 离线")
                  : view
                    ? t("Local peers · Live", "本地节点 · 实时")
                    : t("Local peers", "本地节点")}
            </strong>
            <small>
              {view
                ? when(view.report.at, zh)
                : t("Waiting for data", "等待数据")}
            </small>
          </div>
          <div className="cv-actions">
            {source !== "record" && (
              <button
                className="cv-btn"
                onClick={() => switchView({ source: "record", view: sample })}
              >
                <FlaskConical size={16} />
                {t("Test example", "测试示例")}
              </button>
            )}
            {localBuild && picked && (
              <button className="cv-btn" onClick={() => switchView(null)}>
                <RefreshCw size={16} />
                {t("Resume local", "恢复本地数据")}
              </button>
            )}
            <FileButton
              label={t("Open snapshot", "打开快照")}
              accept=".json"
              handle={loadFile}
            />
            <button
              className="cv-btn purple"
              aria-expanded={verify}
              onClick={() => show(!verify)}
            >
              <FileCheck2 size={16} />
              {t("Verify history", "验证历史")}
            </button>
          </div>
        </div>
        {failure && (
          <p role="alert" className="cv-warn">
            {t(
              "The snapshot could not be verified. Select a Core explorer JSON file up to 128 KiB. The previous view is unchanged.",
              "无法验证快照。请选择不超过 128 KiB 的核心浏览器 JSON 文件。仍显示此前的视图。",
            )}
          </p>
        )}
        {verify && (
          <Replay
            t={t}
            CopyValue={CopyValue}
            base={view?.base}
            source={source}
          />
        )}
        {view ? (
          <>
            <CoreOverview
              view={view}
              t={t}
              zh={zh}
              select={choose}
              selected={selected}
            />
            {block && (
              <BlockDetails
                block={block}
                base={view.base}
                t={t}
                zh={zh}
                select={choose}
                CopyValue={CopyValue}
              />
            )}
            {selected && !block && (
              <p className="cv-warn">
                {t(
                  "This block left the current snapshot. Select another block.",
                  "此区块已离开当前快照。请选择其他区块。",
                )}
              </p>
            )}
            <div className="cv-split">
              <Results
                key={source + (picked?.rev ?? "")}
                view={view}
                t={t}
                query={query}
                select={choose}
                CopyValue={CopyValue}
              />
              <section className="cv-panel cv-peers">
                <div className="cv-title">
                  <h2>
                    <Network size={20} />
                    {t("Peer agreement", "节点一致性")}
                  </h2>
                  <small>
                    {view.report.online}/{view.report.nodes.length}{" "}
                    {t("online", "在线")}
                  </small>
                </div>
                {view.report.nodes.map((n) => (
                  <details key={n.name}>
                    <summary>
                      <i
                        className={
                          !n.online
                            ? "off"
                            : n.hash === view.base.hash &&
                                n.height === view.base.height
                              ? "aligned"
                              : "split"
                        }
                      />
                      <b>{n.name}</b>
                      <span>
                        {n.online ? "#" + num(n.height) : t("Offline", "离线")}
                      </span>
                      <small>
                        {n.online
                          ? n.pending + " " + t("pending", "笔待确认")
                          : "—"}
                      </small>
                    </summary>
                    {n.online ? (
                      <>
                        <CopyValue value={n.hash} />
                        <p>
                          {t("Peers", "相邻节点")} · {n.peers.join(", ") || "—"}
                        </p>
                        <p>
                          {t("Memory", "内存")} · {(n.rss / 1048576).toFixed(1)}{" "}
                          MiB · {t("Ledger", "账本")} ·{" "}
                          {(n.ledgerBytes / 1048576).toFixed(1)} MiB
                        </p>
                      </>
                    ) : (
                      <p>
                        {t("No response during capture.", "采集时未收到响应。")}
                      </p>
                    )}
                  </details>
                ))}
                <div className="cv-check">
                  <ShieldCheck size={18} />
                  {view.blocks.length
                    ? t(
                        "Proofs, links and Merkle roots checked",
                        "已检查工作量证明、区块链接和默克尔树根",
                      )
                    : t("Genesis hash checked", "已检查创世哈希")}
                </div>
                <p>
                  {t(
                    "These checks cover the displayed headers. Use a full history to verify payments. Peer counts and the queue come from an unsigned snapshot.",
                    "这些检查仅覆盖所显示的区块头。验证转账需要完整历史。节点数和待确认队列来自未签名快照。",
                  )}
                </p>
              </section>
            </div>
          </>
        ) : (
          <section className="cv-panel">
            {local.waiting
              ? t("Checking the local bundle…", "正在检查本地软件包…")
              : t(
                  "No fresh Core report. Start the Linux bundle or open an explorer snapshot.",
                  "没有最新的核心报告。请启动 Linux 软件包或打开浏览器快照。",
                )}
          </section>
        )}
        <section className="cv-panel cv-help">
          <div className="cv-title">
            <h2>
              <ClipboardCheck size={19} />
              {t("Connect your private cluster", "连接私有集群")}
            </h2>
            {!localBuild && (
              <a href="#downloads/server">
                <Download size={16} />
                {t("Linux bundle", "Linux 完整包")}
              </a>
            )}
          </div>
          <p>
            {t(
              "Run the Linux bundle and open its local dashboard for automatic updates. To view a snapshot here, use a new filename in a second terminal and choose Open snapshot. Keep the report private.",
              "启动 Linux 完整包后，打开本地面板即可自动更新。如需在此查看快照，请在第二个终端使用新文件名，然后选择“打开快照”。请妥善保管报告。",
            )}
          </p>
          <code>python3 QBX-Server.zip --explorer core.json</code>
          <p>
            {t(
              "Read-only Core 0.6 · The wallet and mining buttons use Web 0.5. Addresses and balances are separate.",
              "核心 0.6 仅供读取。钱包和挖矿按钮使用网页 0.5，地址和余额相互独立。",
            )}
          </p>
        </section>
      </div>
    </main>
  );
}
