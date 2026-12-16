"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Blocks,
  ChartNoAxesCombined,
  ChevronRight,
  ChevronLeft,
  Coins,
  Download,
  Pickaxe,
  RefreshCw,
  ShieldCheck,
  X,
  Users,
  Radio,
  ArrowUpRight,
} from "lucide-react";
import { activity } from "../core/station.mjs";
import { qbx } from "../core/explorer.mjs";
import { format, reward, TARGET } from "../core/network.mjs";
import { periods, forecasts, distribution, graphData } from "../core/pulse.mjs";
import { Age, Latest } from "./LedgerView";
import { ChainTabs } from "./CoreExplorer";
import { QuantumHero, NetworkFigures } from "./Quantum";
import { Domains } from "./Domains";

const num = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 8 });
const cut = (s) => s.slice(0, 5) + "…" + s.slice(-4);
const colors = ["#ff783e", "#8fbfc8", "#dddec9", "#d0a967", "#c58c89"];
const compact = (n) =>
  n >= 1e6
    ? +(n / 1e6).toFixed(2) + "M"
    : n >= 1e3
      ? +(n / 1000).toFixed(2) + "k"
      : +n.toFixed(8);
function duration(seconds, t) {
  if (seconds == null) return "—";
  if (seconds >= 86400) return +(seconds / 86400).toFixed(1) + t(" d", " 天");
  if (seconds >= 3600) return +(seconds / 3600).toFixed(1) + t(" h", " 小时");
  if (seconds >= 60) return +(seconds / 60).toFixed(1) + t(" min", " 分钟");
  return seconds + t(" s", " 秒");
}

function BlockRibbon({ t, tip, rows, slices }) {
  const minerColors = new Map(slices.map((s, i) => [s.address, colors[i]]));
  const scroller = useRef(null),
    line = useRef(null);
  const [selected, select] = useState(null);
  const next = forecasts(tip.height);
  const center = () => {
    const el = scroller.current;
    if (!el || !line.current) return;
    const midpoint =
      line.current.getBoundingClientRect().left -
      el.getBoundingClientRect().left +
      el.scrollLeft;
    el.scrollLeft =
      midpoint - el.clientWidth * (el.clientWidth < 650 ? 0.406 : 0.472);
  };
  useEffect(() => {
    center();
    const observer = new ResizeObserver(center);
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, []);
  const scroll = (n) =>
    scroller.current.scrollBy({
      left: n * scroller.current.clientWidth * 0.68,
      behavior: "smooth",
    });
  return (
    <>
      <div className="ribbon-head">
        <span>
          <i /> {t("Projected rewards", "预计区块奖励")}
        </span>
        <span>
          <i /> {t("Confirmed blocks", "已确认区块")}
        </span>
        <div className="track-tools">
          <button
            onClick={() => scroll(-1)}
            aria-label={t("Scroll left", "向左滚动")}
          >
            <ChevronLeft />
          </button>
          <button
            onClick={center}
            title={t("Center on latest block", "定位到最新区块")}
            aria-label={t("Center on latest block", "定位到最新区块")}
          >
            <ArrowRightLeft />
          </button>
          <button
            onClick={() => scroll(1)}
            aria-label={t("Scroll right", "向右滚动")}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div
        className="block-scroll"
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label={t("Block timeline", "区块时间轴")}
      >
        <div className="train">
          {next
            .slice()
            .reverse()
            .map((f) => (
              <div className={"car forecast f" + f.away} key={"p" + f.height}>
                <span className="car-number">#{num(f.height)}</span>
                <button
                  className="prism"
                  aria-expanded={selected === f.height}
                  onClick={() =>
                    select(selected === f.height ? null : f.height)
                  }
                >
                  <small>
                    {f.away === 1
                      ? t("Next block", "下一区块")
                      : t("Projected", "预计")}
                  </small>
                  <span>{t("Subsidy", "区块补贴")}</span>
                  <strong>
                    {format(f.subsidy)} <em>QBX</em>
                  </strong>
                  <small>SHA3-512</small>
                  <b>
                    +{f.away}{" "}
                    {f.away === 1
                      ? t("block", "个区块")
                      : t("blocks", "个区块")}
                  </b>
                </button>
                <a className="car-foot" href="#mining">
                  <Pickaxe size={13} />
                  {f.away === 1
                    ? t("Mine now", "开始挖矿")
                    : t("Testnet", "测试网")}
                </a>
              </div>
            ))}
          <div ref={line} className="chain-cut">
            <ArrowRightLeft size={16} />
            <div />
            <ArrowRightLeft size={16} />
          </div>
          {rows.slice(0, 10).map((r) => (
            <div className="car mined" key={r.hash}>
              <a className="car-number" href={"#explorer/" + r.height}>
                #{num(r.height)}
              </a>
              <a
                href={"#explorer/" + r.height}
                className="prism"
                title={r.hash}
              >
                <small>
                  {r.bits} {t("bits", "位")}
                </small>
                <span>{cut(r.hash)}</span>
                <strong>
                  {format(reward(r.height))} <em>QBX</em>
                </strong>
                <small>
                  {r.txid
                    ? t("1 transfer", "1 笔转账")
                    : t("Reward only", "仅区块奖励")}
                </small>
                <b>
                  <Age seconds={r.time} t={t} />
                </b>
              </a>
              <a
                className="car-foot"
                href={"#explorer/address/" + r.miner}
                title={r.miner}
              >
                <i
                  style={{
                    background:
                      minerColors.get(r.miner) ??
                      minerColors.get(null) ??
                      "#8894a8",
                  }}
                />
                {cut(r.miner)}
              </a>
            </div>
          ))}
          {rows.length <= 10 && (
            <div className="car genesis">
              <span className="car-number">#0</span>
              <a className="prism" href="#protocol">
                <small>{t("Chain anchor", "链起点")}</small>
                <span>00000…0000</span>
                <strong>
                  0 <em>QBX</em>
                </strong>
                <small>{t("Initial supply", "初始供应量")}</small>
                <b>{t("Genesis", "创世")}</b>
              </a>
              <a className="car-foot" href="#protocol">
                <ShieldCheck size={14} />
                QBX 0.5
              </a>
            </div>
          )}
          {!rows.length && (
            <div className="first-block">
              <h3>{t("Ready for block #1", "等待第 1 个区块")}</h3>
              <p>
                {t(
                  "This test ledger has no confirmed blocks yet.",
                  "此测试账本尚无已确认区块。",
                )}
              </p>
              <a className="link" href="#mining">
                {t("Mine a test block", "挖出一个测试区块")}
                <ArrowRight size={16} />
              </a>
            </div>
          )}
        </div>
      </div>
      {next
        .filter((f) => f.height === selected)
        .map((f) => (
          <section className="forecast-pop" key={f.height}>
            <b>
              #{num(f.height)} · {format(f.subsidy)} QBX
            </b>
            <span>
              {t(
                "Scheduled reward only. QBX 0.5 accepts a transfer with its block and has no separate pending queue.",
                "仅显示计划奖励。QBX 0.5 随区块接收转账，没有独立的待处理队列。",
              )}
            </span>
            <a className="link" href="#mining">
              {t("Open miner", "打开挖矿工具")}
              <ArrowRight size={16} />
            </a>
            <button
              aria-label={t("Close", "关闭")}
              onClick={() => select(null)}
            >
              <X size={18} />
            </button>
          </section>
        ))}
    </>
  );
}

function Summary({ tip, overview, rows, t }) {
  const [era, set] = useState(false);
  const period = periods(tip.height);
  const track = era ? period.halving : period.difficulty;
  const avg = activity(rows, 16).average;
  const entries = [
    [t("Blocks", "区块"), num(overview.blocksDay), "blocks", Blocks],
    [
      t("Transfers", "转账"),
      num(overview.transfersDay),
      "transactions",
      ArrowRightLeft,
    ],
    [t("Volume", "转账量"), qbx(overview.dayVolume), "transactions", Coins],
    [t("Addresses", "地址"), num(overview.addresses), "accounts", Users],
  ];
  return (
    <div className="pulse-two top-meters">
      <section>
        <div className="meter-name">
          <h2>{t("Network activity", "网络活动")}</h2>
          <a href="#network">
            {t("Details", "详情")} <ArrowUpRight size={14} />
          </a>
        </div>
        <div className="pulse-panel quickgrid">
          {entries.map(([label, value, where, Icon], i) => (
            <a href={"#explorer/" + where} key={label}>
              <span>
                <Icon size={15} />
                {label}
              </span>
              <strong title={value} style={{ "--digits": value.length }}>
                {value}
              </strong>
              <small>
                {i === 3
                  ? t("All time", "累计")
                  : i === 2
                    ? t("QBX · 24h", "QBX · 24 小时")
                    : t("Last 24h", "近 24 小时")}
              </small>
            </a>
          ))}
        </div>
      </section>
      <section>
        <div className="meter-name">
          <h2>
            {era
              ? t("Next halving", "下一次减半")
              : t("Difficulty adjustment", "难度调整")}
          </h2>
          <div className="meter-options">
            <button aria-pressed={!era} onClick={() => set(false)}>
              {t("Difficulty", "难度")}
            </button>
            <span>/</span>
            <button aria-pressed={era} onClick={() => set(true)}>
              {t("Halving", "减半")}
            </button>
          </div>
        </div>
        <div className="pulse-panel cycle-box">
          <div
            className={"cycle-bar" + (era ? " continuous" : "")}
            role="progressbar"
            aria-label={
              era
                ? t("Halving cycle", "减半周期")
                : t("Difficulty window", "难度周期")
            }
            aria-valuenow={track.done}
            aria-valuemax={track.length}
          >
            <div style={{ width: track.percent + "%" }} />
          </div>
          <div className="cycle-summary">
            <div>
              <strong>
                {era
                  ? format(reward(tip.height + 1)) + " QBX"
                  : duration(avg, t)}
              </strong>
              <small>
                {era
                  ? t("Current reward", "当前奖励")
                  : t("Avg. block time", "平均出块时间")}
              </small>
            </div>
            <div>
              <strong>
                {era
                  ? format(reward(track.at + 1)) + " QBX"
                  : tip.next + t(" bits", " 位")}
              </strong>
              <small>
                {era
                  ? t("After halving", "减半后")
                  : t("Next difficulty", "下一区块难度")}
              </small>
            </div>
            <div>
              <strong>
                {num(track.left)} {t("blocks", "个区块")}
              </strong>
              <small>
                {t("Remaining", "剩余")} · #{num(track.at)}
              </small>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Chart({ t, rows, limit }) {
  const [pick, set] = useState(null),
    [point, mark] = useState(null);
  const mode = pick ?? (rows.length >= 3 ? "interval" : "supply");
  const data = graphData(rows, mode, limit);
  const current = data[point] ?? data.at(-1);
  const max =
    Math.max(...data.map((x) => x.value), mode === "supply" ? 21000000 : 0) ||
    1;
  const coords = data.map(({ value }, i) => [
    data.length === 1 ? 260 : 51 + (i * 448) / (data.length - 1),
    174 - (value / max) * 148,
  ]);
  const path = coords
    .map(([x, y], i) => (i ? "L" : "M") + x + " " + y)
    .join(" ");
  const units = mode === "interval" ? t("s", "秒") : "QBX";
  const color =
    mode === "supply" ? "#ff7535" : mode === "volume" ? "#1ae0a6" : "#96c4cb";
  function hover(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * 512) / rect.width;
    mark(
      Math.min(
        data.length - 1,
        Math.max(0, Math.round(((x - 51) / 448) * (data.length - 1))),
      ),
    );
  }
  return (
    <section className="pulse-panel activity-chart">
      <div className="chart-head">
        <h2>
          <ChartNoAxesCombined />
          {t("Chain activity", "链上活动")}
        </h2>
        <select
          aria-label={t("Chart metric", "图表指标")}
          value={mode}
          onChange={(e) => {
            set(e.target.value);
            mark(null);
          }}
        >
          <option value="interval">{t("Block time", "出块时间")}</option>
          <option value="volume">{t("Volume", "转账量")}</option>
          <option value="supply">{t("Supply schedule", "供应计划")}</option>
        </select>
      </div>
      {current ? (
        <>
          <div className="plot-values">
            <b>
              {num(current.value)} {units}
            </b>
            <span>
              {mode === "supply"
                ? t("Scheduled at", "计划高度")
                : t("Block", "区块")}{" "}
              #{num(current.height)}
            </span>
          </div>
          <svg
            className="timeplot"
            role="img"
            aria-label={t("Values by block height", "按区块高度显示数值")}
            viewBox="0 0 512 206"
            onPointerMove={hover}
            onPointerDown={hover}
            onPointerLeave={() => mark(null)}
          >
            <defs>
              <linearGradient id="signal-fill" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor={color} stopOpacity=".34" />
                <stop offset="1" stopColor={color} stopOpacity=".02" />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3, 4].map((k) => (
              <g key={k}>
                <path
                  d={"M51 " + (174 - k * 37) + "h448"}
                  stroke="#3a3a3a"
                  strokeDasharray="3 4"
                />
                <text x="44" y={178 - k * 37} textAnchor="end">
                  {compact((max * k) / 4)}
                </text>
              </g>
            ))}
            <path
              d={
                path +
                " L" +
                coords.at(-1)[0] +
                " 174 L" +
                coords[0][0] +
                " 174Z"
              }
              fill="url(#signal-fill)"
            />
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeLinejoin="round"
              style={{ strokeWidth: 2.6 }}
            />
            {coords.map(([x, y], i) => (
              <g key={data[i].height}>
                {(i === 0 ||
                  i === data.length - 1 ||
                  (i % Math.max(1, Math.ceil(data.length / 4)) === 0 &&
                    i < data.length - 1 - Math.floor(data.length / 9))) && (
                  <text
                    x={x}
                    y="198"
                    textAnchor={i === data.length - 1 ? "end" : "middle"}
                  >
                    #{compact(data[i].height)}
                  </text>
                )}
                {current === data[i] && (
                  <path
                    d={"M" + x + " 18V174"}
                    stroke={color}
                    strokeDasharray="4 4"
                  />
                )}
                {(data.length < 17 || current === data[i]) && (
                  <circle
                    cx={x}
                    cy={y}
                    r={current === data[i] ? 5 : 3}
                    fill={color}
                    stroke="#111111"
                    strokeWidth="2"
                  />
                )}
              </g>
            ))}
          </svg>
          <div className="plot-tail">
            {mode === "supply"
              ? t(
                  "Projected issuance across 33 reward periods",
                  "33 个奖励周期的预计发行量",
                )
              : t(
                  "Latest blocks, oldest first",
                  "最近区块，按时间从早到晚排列",
                )}
            <a href="#network">
              {t("More charts", "更多图表")} <ArrowUpRight size={15} />
            </a>
          </div>
        </>
      ) : (
        <div className="chart-empty">
          {t(
            "Waiting for enough confirmed blocks to plot this metric.",
            "等待更多已确认的区块以绘制此图。",
          )}
          <button className="link" onClick={() => set("supply")}>
            {t("See supply schedule", "查看供应计划")}
          </button>
        </div>
      )}
    </section>
  );
}

function Miners({ t, rows, limit, change, tip, slices }) {
  const n = Math.min(limit, rows.length);
  const [focus, set] = useState(null);
  const current = slices[focus];
  const durationText = duration(TARGET, t);
  return (
    <section className="pulse-panel miner-panel">
      <div className="chart-head">
        <h2>
          <Pickaxe />
          {t("Mining distribution", "挖矿分布")}
        </h2>
        <div
          className="range-select"
          role="group"
          aria-label={t("Sample size in blocks", "区块样本量")}
        >
          {[16, 32, 64].map((k) => (
            <button
              key={k}
              aria-pressed={limit === k}
              onClick={() => {
                change(k);
                set(null);
              }}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      {n ? (
        <div className="ring-area">
          <div className="ring">
            <svg viewBox="0 0 164 164" aria-hidden="true">
              {slices.map((s, i) => (
                <circle
                  key={i}
                  pathLength="100"
                  cx="82"
                  cy="82"
                  r="67"
                  fill="none"
                  stroke={colors[i]}
                  style={{ strokeWidth: focus === i ? 22 : 17 }}
                  transform="rotate(-90 82 82)"
                  strokeDasharray={
                    Math.max(0.05, s.share - (slices.length > 1 ? 0.75 : 0)) +
                    " 100"
                  }
                  strokeDashoffset={-s.start}
                  onPointerEnter={() => set(i)}
                  onPointerLeave={() => set(null)}
                />
              ))}
            </svg>
            <div>
              <strong>{current ? +current.share.toFixed(1) + "%" : n}</strong>
              <small>
                {current ? t("Share", "占比") : t("Blocks", "区块")}
              </small>
            </div>
          </div>
          <div className="miner-list">
            {slices.map((s, i) => (
              <a
                key={i}
                href={
                  s.address
                    ? "#explorer/address/" + s.address
                    : "#explorer/miners"
                }
                onFocus={() => set(i)}
                onBlur={() => set(null)}
                onMouseEnter={() => set(i)}
                onMouseLeave={() => set(null)}
                title={s.address ?? ""}
              >
                <i style={{ background: colors[i] }} />
                {s.address ? cut(s.address) : t("Others", "其他")}
                <b>{s.blocks}</b>
                <span>{+s.share.toFixed(1)}%</span>
              </a>
            ))}
          </div>
        </div>
      ) : (
        <div className="ring-area">
          <div className="ring empty-ring">
            <Pickaxe size={30} />
            <strong>0</strong>
            <small>{t("Blocks", "区块")}</small>
          </div>
          <div className="mining-facts">
            <b>{t("No miners yet", "暂无矿工")}</b>
            <span>
              {t("Target interval", "目标间隔")} · {durationText}
            </span>
            <span>
              {t("Next reward", "下一区块奖励")} ·{" "}
              {format(reward(tip.height + 1))} QBX
            </span>
            <a className="link" href="#mining">
              {t("Mine one block", "挖一个区块")}
              <ArrowRight size={14} />
            </a>
          </div>
        </div>
      )}
      <div className="plot-tail">
        <span>
          {t("Up to", "最多")} {limit} {t("blocks per chart", "个区块样本")}
        </span>
        <a href="#explorer/miners">
          {t("All miners", "全部矿工")} <ArrowUpRight size={15} />
        </a>
      </div>
    </section>
  );
}

export function Pulse({ t, zh, feed, online, refresh, localBuild, normalizeNumber }) {
  const [limit, change] = useState(32);
  const tip = feed?.tip;
  const slices = tip ? distribution(feed.rows, limit) : [];
  const [busy, wait] = useState(false);
  return (
    <main className="pulse q-live">
      <QuantumHero t={t} normalizeNumber={normalizeNumber} tip={tip} />
      <NetworkFigures t={t} feed={feed}/>
      <section className="pulse-heading">
        <h2><Radio aria-hidden="true" size={22}/>{t("Block stream", "区块流")}</h2>
        <ChainTabs t={t}/>
        <div className="stream-name">
          <span className={tip ? "stream-on" : ""}>
            <i aria-hidden="true"/>
            {localBuild
              ? t("Local node", "本地节点")
              : t("Private testnet", "私有测试网")}{" "}
            · 0.5
          </span>
          <button
            disabled={busy}
            onClick={async () => {
              wait(true);
              try {
                await refresh();
              } finally {
                wait(false);
              }
            }}
            title={t(
              "Refresh now. Checks every 5 seconds while visible.",
              "立即刷新。页面可见时每 5 秒检查一次。",
            )}
          >
            <RefreshCw size={14} className={busy ? "turning" : ""} />
            {tip
              ? new Date(feed.checkedAt).toLocaleTimeString(
                  zh ? "zh-CN" : "en-GB",
                  { hour12: false },
                )
              : online === false
                ? t("Offline", "离线")
                : t("Connecting", "连接中")}
          </button>
        </div>
      </section>
      {tip ? (
        <>
          <div className="q-timeline"><BlockRibbon slices={slices} t={t} tip={tip} rows={feed.rows} /></div>
          <div className="pulse-body">
            <Summary
              tip={tip}
              overview={feed.overview}
              rows={feed.rows}
              t={t}
            />
            <div className="pulse-two charts">
              <Chart rows={feed.rows} limit={limit} t={t} />
              <Miners
                slices={slices}
                t={t}
                tip={tip}
                rows={feed.rows}
                limit={limit}
                change={change}
              />
            </div>
            <div className="action-strip">
              <a href="#home">
                <ShieldCheck />
                {t("Post-quantum signatures", "后量子签名")} <b>ML-DSA-87</b>
                <ChevronRight />
              </a>
              <a href="#mining">
                <Pickaxe />
                {t("Mine a test block", "挖出测试区块")}
                <ChevronRight />
              </a>
              <a href="#downloads">
                <Download />
                {t("Downloads & setup", "下载与安装")}
                <ChevronRight />
              </a>
            </div>
            <div className="lx">
              <Latest
                t={t}
                tip={tip}
                rows={feed.rows}
                transfers={feed.overview.latest}
              />
            </div>
            <p className="privacy-line">
              {t(
                "The 0.5 ledger confirms a payment in its block. Projected blocks show scheduled rewards only. Test QBX has no monetary value.",
                "0.5 版账本在区块中确认转账。预计区块仅显示计划奖励。测试币 QBX 没有货币价值。",
              )}
            </p>
          </div>
        </>
      ) : (
        <div className="pulse-wait" role="status">
          <Radio size={30} />
          {online === false
            ? t("Live data unavailable", "无法获取实时数据")
            : t("Reading the latest block…", "正在读取最新区块…")}
          <a className="link" href="#downloads">
            {t("Downloads & setup", "下载与安装")}
          </a>
        </div>
      )}
      <Domains t={t} />
    </main>
  );
}
