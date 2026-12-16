"use client";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Blocks,
  Check,
  Copy,
  FileCheck2,
  Wallet,
  Network,
  Layers3,
  Download,
  BookOpen,
  Pickaxe,
  RefreshCw,
  HardDrive,
  Search,
  Upload,
  ChevronDown,
  Users,
  X,
  Send,
} from "lucide-react";
import { makeDraft, readDraft } from "../node/mobile/draft.js";
import { example } from "../core/example.mjs";
import { QRCodeSVG } from "qrcode.react";
import {
  activity,
  makeRequest,
  reviewDraft,
  readReport,
  validateBook,
} from "../core/station.mjs";
import {
  readAddress,
  format,
  PERIOD,
  reward,
  NETWORK,
} from "../core/network.mjs";
import { openVault, checkVault } from "../core/vault.mjs";
import { beginAction, clearPasswords } from "../core/privacy.mjs";

const compact = (s) => s.slice(0, 8) + "…" + s.slice(-8);
const titleTime = (time, zh) =>
  new Date(time * 1000).toLocaleString(zh ? "zh-CN" : "en-GB", {
    timeZone: "UTC",
    hour12: false,
  }) + " UTC";
function Code({ value, t }) {
  const [copied, set] = useState(false);
  return (
    <div className="codebox">
      <code dir="ltr">{value}</code>
      <button
        type="button"
        className="icon"
        aria-label={t("Copy command", "复制命令")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set(true);
            setTimeout(() => set(false), 1800);
          } catch {
            window.prompt(t("Copy this command", "复制此命令"), value);
          }
        }}
      >
        {copied ? <Check /> : <Copy />}
      </button>
    </div>
  );
}
function MetricGrid({ values }) {
  return (
    <div className="metricgrid">
      {values.map(([key, value]) => (
        <div key={key}>
          <small>{key}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}

function ActivityPanel({ t, zh, tip, refresh, api, CopyValue, Notice }) {
  const [data, update] = useState(null),
    [limit, range] = useState(16),
    [kind, metric] = useState("seconds"),
    [pick, select] = useState(null),
    [err, error] = useState(false),
    [version, retry] = useState(0);
  const hash = tip?.hash;
  useEffect(() => {
    let live = true;
    error(false);
    if (hash)
      api({ view: "metrics" })
        .then((x) => {
          if (!live) return;
          if (x.tip.hash !== hash) {
            refresh();
            return;
          }
          if (
            x.samples.length !== Math.min(65, x.tip.height) ||
            (x.samples.length && x.samples[0].height !== x.tip.height)
          )
            throw Error();
          activity(x.samples, 64);
          update(x);
        })
        .catch(() => {
          if (live) error(true);
        });
    return () => {
      live = false;
    };
  }, [hash, version, api, refresh]);
  if (!tip || data?.tip.hash !== hash || err)
    return (
      <section className="panel">
        <p>
          {err
            ? t("Could not load block activity.", "无法加载区块活动。")
            : t("Waiting for the web node…", "正在等待网页节点…")}
        </p>
        <button
          className="link"
          onClick={() => {
            retry(version + 1);
            refresh();
          }}
        >
          <RefreshCw />
          {t("Refresh", "刷新")}
        </button>
      </section>
    );
  const summary = activity(data.samples, limit),
    { bars } = summary;
  const item = bars.find((x) => x.height === pick) ?? bars.at(-1);
  const max = Math.max(1, ...bars.map((x) => x[kind] ?? 0));
  const until = PERIOD - (tip.height % PERIOD);
  const unit = (r) =>
    kind === "seconds"
      ? r.seconds === null
        ? "—"
        : r.seconds + " s"
      : format(r.amount ?? 0) + " QBX";
  return (
    <>
      <section className="panel chartcard">
        <div className="split">
          <h3>
            <Activity />
            {t("Block activity", "区块动态")}
          </h3>
          <button
            onClick={() => {
              refresh();
              retry(version + 1);
            }}
            className="link"
          >
            <RefreshCw />
            {t("Refresh", "刷新")}
          </button>
        </div>
        <MetricGrid
          values={[
            [t("Blocks shown", "显示区块数"), bars.length],
            [
              t("Avg. interval", "平均间隔"),
              summary.average === null ? "—" : summary.average + " s",
            ],
            [t("Transfers", "转账笔数"), summary.count],
            [t("Volume in QBX", "转账量（QBX）"), summary.volume],
          ]}
        />
        <div className="charttools">
          <div className="choices">
            {[
              ["seconds", t("Block time", "出块间隔")],
              ["amount", t("Transfer size", "转账金额")],
            ].map(([key, title]) => (
              <button
                key={key}
                aria-pressed={kind === key}
                onClick={() => metric(key)}
              >
                {title}
              </button>
            ))}
          </div>
          <div
            className="choices"
            role="group"
            aria-label={t("Recent block limit", "最近区块数上限")}
          >
            {[16, 32, 64].map((n) => (
              <button
                key={n}
                aria-pressed={limit === n}
                onClick={() => {
                  range(n);
                  select(null);
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        {item ? (
          <>
            <div
              className="plot"
              role="group"
              aria-label={t("Select a block", "选择区块")}
            >
              {bars.map((r) => (
                <button
                  key={r.height}
                  onClick={() => select(r.height)}
                  title={"#" + r.height + " · " + unit(r)}
                  aria-label={"#" + r.height + " · " + unit(r)}
                  aria-pressed={r === item}
                >
                  <span
                    style={{ height: ((r[kind] ?? 0) / max) * 100 + "%" }}
                  />
                </button>
              ))}
            </div>
            <div className="plotlabels">
              <small>#{bars[0].height}</small>
              <small>
                {t("Latest", "最新")} #{tip.height}
              </small>
            </div>
            <div className="selectedblock">
              <div>
                <a className="link" href={"#explorer/" + item.height}>
                  <Blocks />
                  {t("Block", "区块")} #{item.height}
                </a>
                <small>{titleTime(item.time, zh)}</small>
              </div>
              <b>{unit(item)}</b>
            </div>
            <small>
              {t(
                "Choose a bar to inspect its block. Rewards are excluded from transfer volume.",
                "选择柱形查看区块详情。转账量不包含区块奖励。",
              )}
            </small>
          </>
        ) : (
          <div className="nocharts">
            <Layers3 />
            <h3>{t("Waiting for the first block", "等待第一个区块")}</h3>
            <p>
              {t(
                "The chart will fill as you mine test blocks.",
                "挖出测试区块后，图表会自动更新。",
              )}
            </p>
            <a className="btn outline" href="#mining">
              {t("Open mining", "前往挖矿")}
            </a>
          </div>
        )}
      </section>
      <div className="columns networkdetails">
        <section className="panel">
          <h3>
            <Blocks />
            {t("Ledger tip", "链顶信息")}
          </h3>
          <dl>
            {[
              [t("Network", "网络"), NETWORK],
              [t("Height", "区块高度"), "#" + tip.height],
              [t("Cumulative work", "累计工作量"), tip.work],
              [
                t("Next difficulty", "下一区块难度"),
                tip.next + t(" bits", " 位"),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <CopyValue compact value={tip.hash} />
        </section>
        <section className="panel">
          <h3>
            <Pickaxe />
            {t("Reward schedule", "奖励计划")}
          </h3>
          <h2>{format(reward(tip.height + 1))} QBX</h2>
          <p>
            {t(
              "Current reward per block. Blocks left at this rate",
              "当前每个区块的奖励。此奖励剩余区块数",
            )}{" "}
            · {until.toLocaleString("en-US")}
          </p>
          <progress
            value={tip.height % PERIOD}
            max={PERIOD}
            aria-label={t("Reward period", "奖励周期")}
          />
          <small>
            {t("Next period", "下一周期")} · #{tip.height + until + 1} ·{" "}
            {format(reward(tip.height + until + 1))} QBX
          </small>
        </section>
      </div>
    </>
  );
}

const size = (bytes) => (bytes / 1048576).toFixed(2) + " MiB";
export function PeerDiagram({ sample, t }) {
  const nodes = sample.nodes;
  const points = nodes.map((n, i) => {
    const angle =
      (2 * Math.PI * i) / nodes.length - (nodes.length === 2 ? 0 : Math.PI / 2);
    return {
      n,
      x: 200 + 135 * Math.cos(angle),
      y: 146 + 103 * Math.sin(angle),
    };
  });
  const edges = [];
  for (const a of points)
    for (const b of points) {
      if (b.n.name <= a.n.name || !a.n.online || !b.n.online) continue;
      if (a.n.peers.includes(b.n.name) && b.n.peers.includes(a.n.name))
        edges.push(
          <line
            key={a.n.name + "-" + b.n.name}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="#6acdb7"
            strokeOpacity=".7"
            strokeWidth="2"
          />,
        );
    }
  return (
    <div className="topology">
      <svg
        viewBox={nodes.length === 2 ? "0 84 400 124" : "0 0 400 292"}
        aria-label={t(
          "Mutual connections recorded between nodes",
          "节点间记录的双向连接",
        )}
        role="img"
      >
        <ellipse
          cx="200"
          cy="146"
          rx="135"
          ry="103"
          fill="none"
          stroke="#30e5974a"
          strokeDasharray="2 6"
        />
        {edges}
        {points.map(({ n, x, y }, i) => (
          <g key={n.name} transform={"translate(" + x + " " + y + ")"}>
            <circle
              r={nodes.length > 8 ? 15 : 24}
              stroke={n.online ? "#39fc9f" : "#f9a391"}
              strokeWidth="1.7"
              fill="#0b1913"
            />
            <text
              y={5}
              textAnchor="middle"
              fill={n.online ? "#87f7ba" : "#f9a391"}
              fontSize={15}
              fontWeight="bold"
            >
              {i + 1}
            </text>
            {nodes.length <= 6 && (
              <text textAnchor="middle" y={39} fill="#e3f7ef" fontSize="13">
                {n.online ? "#" + n.height : "—"}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div>
        <h3>{t("Peer connections", "节点连接")}</h3>
        <p>
          {t(
            "Each number identifies a node. A line means both nodes reported the link. Open a node below to see its hash and resource use.",
            "编号对应各个节点。连线表示双方都报告了此连接。展开下方节点即可查看哈希和资源使用情况。",
          )}
        </p>
      </div>
    </div>
  );
}
function PeerPanel({ t, zh, CopyValue, Notice, localBuild }) {
  const [picked, update] = useState(null),
    [automatic, setLocal] = useState(null),
    [err, error] = useState(false),
    serial = useRef(0);
  const local = localBuild && !picked;
  useEffect(() => {
    if (!local) return;
    let active = true,
      timer;
    async function readLocal() {
      try {
        const r = await fetch("/api/peer-status", {
          mode: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (!r.ok) throw Error();
        const json = await r.json();
        if (active)
          setLocal(
            json.report ? readReport(JSON.stringify(json.report)) : null,
          );
      } catch {
        if (active) setLocal(null);
      } finally {
        if (active) timer = setTimeout(readLocal, 12000);
      }
    }
    readLocal();
    return () => {
      active = false;
      clearTimeout(timer);
      setLocal(null);
    };
  }, [local]);
  const sample = picked?.report ?? automatic;

  async function importFile(file) {
    const id = ++serial.current;
    update(null);
    error(false);
    try {
      if (!file?.size || file.size > 65536) throw Error();
      const report = readReport(await file.text());
      if (id === serial.current) update({ source: "file", report });
    } catch {
      if (id === serial.current) error(true);
    }
  }
  return (
    <section className="panel peerpanel">
      <h3>
        <Network />
        {t("Core 0.6 · Peer snapshot", "核心程序 0.6 · 节点快照")}
      </h3>
      {localBuild && (
        <p>
          {t(
            "The combined launcher refreshes the local report automatically. You can also open a saved file.",
            "组合启动程序会自动更新本地报告，也可打开已保存的文件。",
          )}
        </p>
      )}
      <p>
        {t(
          "Start the Linux bundle. In a second terminal, save a report using a new filename. Include the same --dir if you chose a custom data folder.",
          "启动 Linux 软件包，在另一个终端用新文件名保存报告。若自定义了数据目录，请加上相同的 --dir 参数。",
        )}
      </p>
      <Code value="python3 QBX-Server.zip --report peers.json" t={t} />
      <a className="link" href="#live/core">{t("Explore Core blocks and pending transfers","浏览核心区块和待确认转账")}</a>
      <p>
        {t(
          "Open a report to compare the recorded nodes. The file stays in this tab. The snapshot is unsigned and separate from the live v0.5 ledger.",
          "打开报告即可比较各个节点的记录。文件只在本标签页内读取。快照未经签名，与 0.5 版实时账本分开。",
        )}
      </p>
      <div className="actions">
        <label className="btn primary">
          <Upload />
          {t("Open peer report", "打开节点报告")}
          <input
            className="visually"
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) importFile(file);
            }}
          />
        </label>
        {!picked && (
          <button
            className="link"
            onClick={() => {
              serial.current++;
              error(false);
              update({
                source: "example",
                report: readReport(JSON.stringify(example)),
              });
            }}
          >
            <Activity />
            {t("View test example", "查看测试示例")}
          </button>
        )}
        {picked ? (
          <button
            className="link"
            onClick={() => {
              serial.current++;
              update(null);
            }}
          >
            {t("Clear report", "清除报告")}
          </button>
        ) : (
          <a href="#protocol" className="link">
            {t("Node guide", "节点指南")}
          </a>
        )}
      </div>
      <Notice bad>
        {err
          ? t(
              "Select a QBX Core peer report up to 64 KiB.",
              "请选择不超过 64 KiB 的 QBX 核心节点报告。",
            )
          : null}
      </Notice>
      {sample && (
        <>
          <hr />
          <div className="eyebrow">
            {picked?.source === "example"
              ? t("Recorded test example · Offline", "测试示例记录 · 离线")
              : picked
                ? t("Imported report · Offline", "导入报告 · 离线")
                : t(
                    "Local bundle · Automatic updates",
                    "本地软件包 · 自动更新",
                  )}
          </div>
          <small>
            {t("Recorded", "记录时间")} · {titleTime(sample.at, zh)}
          </small>
          <MetricGrid
            values={[
              [
                t("Responding", "有响应"),
                sample.online + " / " + sample.nodes.length,
              ],
              [
                t("Matching tips", "链顶一致"),
                sample.online < 2
                  ? "—"
                  : sample.matching
                    ? t("Yes", "是")
                    : t("No", "否"),
              ],
              [
                t("Connected group", "全网连通"),
                sample.connected ? t("Yes", "是") : t("No", "否"),
              ],
              [
                t("Errors reported", "已报告错误"),
                sample.online
                  ? sample.nodes.reduce((n, r) => n + (r.errors ?? 0), 0)
                  : "—",
              ],
            ]}
          />
          <p>
            {t(
              "Tip comparison includes responding nodes only. Connectivity requires a path of two-way links across the entire group.",
              "链顶只比较有响应的节点。全网连通要求所有节点之间存在双向连接路径。",
            )}
          </p>
          <PeerDiagram t={t} sample={sample} />
          {sample.nodes.map((n) => (
            <details key={n.name} className="nodeitem">
              <summary>
                {n.name} ·{" "}
                {n.online
                  ? "#" + n.height + " · " + size(n.rss) + " RSS"
                  : t("No response", "无响应")}
              </summary>
              {n.online ? (
                <>
                  <CopyValue value={n.hash} />
                  <dl>
                    {[
                      [t("Peers", "相邻节点"), n.peers.join(", ") || "—"],
                      [t("Pending", "待处理"), n.pending],
                      [t("Peak memory", "峰值内存"), size(n.peakKiB * 1024)],
                      [t("Ledger files", "账本文件"), size(n.ledgerBytes)],
                      [t("Uptime", "运行时间"), n.uptime + " s"],
                      [t("Reconnects", "重连次数"), n.reconnects],
                      [t("Errors", "错误"), n.errors],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              ) : (
                <p>
                  {t(
                    "Check the local process and take a new snapshot.",
                    "请检查本地进程并重新生成快照。",
                  )}
                </p>
              )}
            </details>
          ))}
        </>
      )}
    </section>
  );
}
function Guide({ t, localBuild }) {
  return (
    <>
      <div className="learnlinks">
        {[
          [
            Wallet,
            t("Create & back up", "创建及备份"),
            t(
              "Use a new test password. Download the encrypted backup and check it before clearing browser data.",
              "使用新的测试密码。下载加密备份并验证后再清除浏览器数据。",
            ),
            "wallet",
          ],
          [
            Pickaxe,
            t("Fund a test wallet", "领取测试币"),
            t(
              "Mine a single block to your own address. You can close the page to stop local work before submission.",
              "为自己的地址挖一个区块。提交前关闭页面即可停止本地计算。",
            ),
            "mining",
          ],
          [
            Send,
            t("Make a transfer", "发送转账"),
            t(
              "Add a second test wallet. Select the funded wallet, review the recipient and amount, then sign.",
              "添加第二个测试钱包。选择已有余额的钱包，核对地址和金额后签名。",
            ),
            "wallet",
          ],
          [
            Search,
            t("Check the result", "核对结果"),
            t(
              "Find the transfer ID in the explorer, check its signature and download the receipt. Replay the chain for a full check.",
              "在区块浏览器中查找交易 ID，验证签名并下载回执。重放区块链可完整验证。",
            ),
            "explorer",
          ],
        ].map(([Icon, name, desc, page]) => (
          <a href={"#" + page} key={name}>
            <Icon />
            <div>
              <h3>{name}</h3>
              <p>{desc}</p>
            </div>
          </a>
        ))}
      </div>
      <section className="panel">
        <h3>
          <HardDrive />
          {t("Private Linux lab", "Linux 私有测试环境")}
        </h3>
        <p>
          {t(
            "Run the bundle as a regular user with Node.js 24, Python 3.10+ and OpenSSL 3.5+. The three Core peers and web node listen on this machine only.",
            "使用普通用户运行软件包，需要 Node.js 24、Python 3.10+ 和 OpenSSL 3.5+。三个核心节点和一个网页节点仅监听本机。",
          )}
        </p>
        {!localBuild && (
          <div className="actions">
            <a href="/QBX-Server.zip" className="btn primary" download>
              <Download />
              {t("Linux bundle", "Linux 软件包")}
            </a>
            <a href="/QBX-Server.sha256" className="link" download>
              {t("Checksum", "校验值")}
            </a>
          </div>
        )}
        <p>
          {t(
            "Keep both files together. Run each command after the previous one succeeds.",
            "把两个文件放到同一目录。每条命令成功后再执行下一条。",
          )}
        </p>
        {[
          "sha256sum -c QBX-Server.sha256",
          "python3 QBX-Server.zip --check",
          "python3 QBX-Server.zip",
        ].map((x) => (
          <Code key={x} t={t} value={x} />
        ))}
        <p>
          {t(
            "Wait for QBX READY, then open http://127.0.0.1:3005/ on the same host. Stop with Ctrl+C. Restart in the same data directory.",
            "看到 QBX READY 后，在本机打开 http://127.0.0.1:3005/。按 Ctrl+C 停止。重启时请使用相同的数据目录。",
          )}
        </p>
        <a className="link" href="#network/peers">
          {t("Compare peer reports", "查看节点对比")}
        </a>
      </section>
      <section className="panel">
        <h3>
          <BookOpen />
          {t("Common questions", "常见问题")}
        </h3>
        {[
          [
            t("What happens if I change devices?", "更换设备怎么办？"),
            t(
              "Restore each v0.5 wallet using its encrypted JSON backup and password. Lost passwords cannot be reset. Your local address book stays on the original device.",
              "使用加密 JSON 备份和密码恢复每个 0.5 版钱包。密码丢失后无法重置。本地地址簿保留在原设备上。",
            ),
          ],
          [
            t(
              "Why are my Core transactions missing?",
              "为什么看不到核心节点的交易？",
            ),
            t(
              "The website and the local web node each use their own v0.5 ledger. The v0.6 peers run a separate chain. Check the same node that accepted the transfer.",
              "网站和本地网页节点各自使用独立的 0.5 版账本。0.6 版核心节点使用另一条链。请在接收转账的节点上查看。",
            ),
          ],
          [
            t("Why did my transfer time out?", "转账超时怎么办？"),
            t(
              "Check the sender’s history before retrying. Another block may have arrived, or the submission may already have succeeded. Refresh the node and check the latest balance.",
              "重试前请查看发送方历史记录。可能已产生新区块，也可能已成功提交。请刷新节点并核对最新余额。",
            ),
          ],
          [
            t("Can I use real funds?", "可以使用真实资金吗？"),
            t(
              "Test QBX has no monetary value. Use disposable test credentials and never import keys from another currency.",
              "测试 QBX 没有货币价值。请使用临时测试凭据，切勿导入其他币种的密钥。",
            ),
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
export function Station(props) {
  const { t, Title, query } = props;
  const tab = ["peers", "guide"].includes(query) ? query : "";
  return (
    <main className="wrap content station">
      <Title
        kicker={t("Private testnet", "私有测试网")}
        title={t("Network", "网络")}
        desc={
          tab === "peers"
            ? t(
                "Compare a snapshot of your private Core nodes.",
                "对比私有核心节点的状态快照。",
              )
            : tab === "guide"
              ? t(
                  "From your first test wallet to a local three-node network.",
                  "从创建测试钱包到运行本地三节点网络。",
                )
              : t(
                  "Recent activity on the connected v0.5 web node. Updates every 12 seconds while this tab is visible.",
                  "当前连接的 0.5 版网页节点的近期活动。标签页可见时每 12 秒自动更新。",
                )
        }
      />
      <div className="stationtabs">
        {[
          ["", Activity, t("Activity", "动态")],
          ["peers", Network, t("Core peers", "核心节点")],
          ["guide", BookOpen, t("Guide", "指南")],
        ].map(([key, Icon, label]) => (
          <a
            key={key}
            href={key ? "#network/" + key : "#network"}
            aria-current={tab === key ? "page" : undefined}
          >
            <Icon size={18} />
            {label}
          </a>
        ))}
      </div>
      {tab === "peers" ? (
        <PeerPanel {...props} />
      ) : tab === "guide" ? (
        <Guide {...props} />
      ) : (
        <ActivityPanel {...props} />
      )}
    </main>
  );
}
export function RequestCode({ t, address, CopyValue, normalizeNumber }) {
  const [amount, edit] = useState("");
  let value;
  try {
    value = makeRequest(address, normalizeNumber(amount));
  } catch {}
  return (
    <div className="request">
      <label>
        {t("Requested QBX (optional)", "请求金额（QBX，可选）")}
        <input
          value={amount}
          onChange={(e) => edit(e.target.value)}
          maxLength={18}
          dir="ltr"
          inputMode="decimal"
          placeholder="0.00000000"
        />
      </label>
      {value ? (
        <>
          <div className="qr">
            <QRCodeSVG
              size={208}
              value={amount.trim() ? value : address}
              marginSize={4}
            />
          </div>
          <p>
            {amount.trim()
              ? t(
                  "Copy this request into the sender’s test wallet. Verify the amount and address before signing.",
                  "把此请求复制到发送方的测试钱包。签名前请核对金额及地址。",
                )
              : t(
                  "This QR contains your address. Enter an amount to create a payment request.",
                  "此二维码包含你的地址。输入金额即可生成收款请求。",
                )}
          </p>
          {amount.trim() && <CopyValue value={value} />}
        </>
      ) : (
        <p role="alert">
          {t(
            "Use a positive test amount with up to 8 decimals.",
            "请输入大于零的测试金额，最多 8 位小数。",
          )}
        </p>
      )}
    </div>
  );
}
export function BackupCheck({
  address,
  t,
  explain,
  usePrivateForm,
  Notice,
  Password,
}) {
  const [err, error] = useState(""),
    [busy, set] = useState(false),
    [verified, done] = useState(false);
  const ref = usePrivateForm(false, error);
  async function check(e) {
    e.preventDefault();
    const form = e.currentTarget,
      file = form.elements.namedItem("backup").files[0];
    const action = beginAction();
    done(false);
    error("");
    set(true);
    try {
      if (!file?.size || file.size > 3000) throw Error("Invalid backup");
      let vault;
      try {
        vault = checkVault(JSON.parse(await file.text()));
      } catch {
        throw Error("Invalid backup");
      }
      if (vault.address !== address)
        throw Error("Backup belongs to a different wallet");
      if (!action.active() || !form.isConnected)
        throw Error("Action cancelled while the page was hidden.");
      const input = form.elements.namedItem("backupPass");
      const pending = openVault(vault, input.value);
      clearPasswords(form);
      const pair = await pending;
      pair.secretKey.fill(0);
      if (action.active() && form.isConnected) done(true);
    } catch (e) {
      error(e.message);
    } finally {
      form.reset();
      clearPasswords(form);
      set(false);
      action.close();
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open && ref.current) {
          clearPasswords(ref.current);
          done(false);
          error("");
        }
      }}
    >
      <summary>{t("Test my backup", "测试备份")}</summary>
      <p>
        {t(
          "Check that the file unlocks this wallet on this device. Nothing is imported or replaced.",
          "在本机验证备份能否解锁当前钱包。不会导入或替换任何钱包。",
        )}
      </p>
      <form
        ref={ref}
        onSubmit={check}
        onChange={() => {
          done(false);
          error("");
        }}
      >
        <label>
          {t("Encrypted JSON backup", "加密 JSON 备份")}
          <input
            type="file"
            accept=".json"
            name="backup"
            required
            disabled={busy}
          />
        </label>
        <Password
          name="backupPass"
          label={t("Backup password", "备份密码")}
          existing
        />
        <div className="actions">
          <button disabled={busy} className="btn outline">
            <FileCheck2 />
            {busy ? t("Checking…", "正在验证…") : t("Check backup", "验证备份")}
          </button>
        </div>
      </form>
      <Notice bad>{explain(err)}</Notice>
      <Notice>
        {verified
          ? t("Backup verified for this wallet.", "已验证此钱包的备份。")
          : null}
      </Notice>
    </details>
  );
}
const bookKey = "qbx.v5.contacts";
export function useBook() {
  const [entries, store] = useState([]),
    [broken, fail] = useState(false);
  const read = () =>
    validateBook(JSON.parse(localStorage.getItem(bookKey) || "[]"));
  useEffect(() => {
    function load() {
      try {
        store(read());
        fail(false);
      } catch {
        store([]);
        fail(true);
      }
    }
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, []);
  function save(contact, remove = false) {
    try {
      const latest = read().filter((c) => c.address !== contact.address);
      const next = validateBook(remove ? latest : [contact, ...latest]);
      localStorage.setItem(bookKey, JSON.stringify(next));
      store(next);
      fail(false);
    } catch {
      throw Error("Invalid contact");
    }
  }
  return { entries, broken, save };
}
export function Contacts({ t, book, initial = "", Notice }) {
  const [address, write] = useState(initial),
    [label, name] = useState(""),
    [err, error] = useState(false),
    [remove, ask] = useState(null);
  function save(e) {
    e.preventDefault();
    try {
      book.save({ address: readAddress(address), label: label.trim() });
      write(initial);
      name("");
      error(false);
      ask(null);
    } catch {
      error(true);
    }
  }
  return (
    <details className="contactbook">
      <summary>
        <Users size={19} /> {t("Address book", "地址簿")} ·{" "}
        {book.entries.length}
      </summary>
      <p>
        {t(
          "Save up to 50 test addresses on this browser. Labels are visible on this device. Saving an existing address updates its label.",
          "在本浏览器中最多保存 50 个测试地址。标签在本机可见。再次保存同一个地址会更新标签。",
        )}
      </p>
      <form onSubmit={save}>
        <label>
          {t("Label", "标签")}
          <input
            value={label}
            onChange={(e) => name(e.target.value)}
            maxLength={32}
            placeholder={t("Test wallet name", "测试钱包名称")}
            required
          />
        </label>
        <label>
          {t("Test address", "测试地址")}
          <input
            value={address}
            onChange={(e) => write(e.target.value)}
            spellCheck="false"
            dir="ltr"
            maxLength={150}
            placeholder={t(
              "qbx5 address or 64 hex digits",
              "qbx5 地址或 64 位十六进制字符",
            )}
            required
          />
        </label>
        <div className="actions">
          <button className="btn outline" disabled={book.broken}>
            {t("Save address", "保存地址")}
          </button>
        </div>
      </form>
      <Notice bad>
        {err || book.broken
          ? t(
              "Could not save. Check the address, label, storage and 50-address limit.",
              "无法保存。请检查地址、标签、存储空间及 50 个地址的上限。",
            )
          : null}
      </Notice>
      {book.entries.map((c) => (
        <div className="contactrow" key={c.address}>
          <a href={"#explorer/" + c.address}>
            <b>{c.label}</b>
            <small>{compact(c.address)}</small>
          </a>
          {remove === c.address ? (
            <>
              <button
                className="link"
                onClick={() => {
                  try {
                    book.save(c, true);
                    ask(null);
                    error(false);
                  } catch {
                    error(true);
                  }
                }}
              >
                {t("Confirm removal", "确认移除")}
              </button>
              <button className="link" onClick={() => ask(null)}>
                {t("Cancel", "取消")}
              </button>
            </>
          ) : (
            <>
              <button
                className="link"
                onClick={() => {
                  write(c.address);
                  name(c.label);
                }}
              >
                {t("Edit", "编辑")}
              </button>
              <button
                className="icon"
                aria-label={t("Remove address", "移除地址") + " " + c.label}
                onClick={() => ask(c.address)}
              >
                <X size={18} />
              </button>
            </>
          )}
        </div>
      ))}
    </details>
  );
}

export function TransferDraft({ t, sender, fill, save }) {
  const panel = useRef(null);
  const revision = useRef(0);
  const [draft, setDraft] = useState(null);
  const [err, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function reset() {
    revision.current++;
    setBusy(false);
    setDraft(null);
    setError("");
  }
  function clear() {
    reset();
    for (const input of panel.current.querySelectorAll("input,textarea")) input.value = "";
  }
  async function prepare(file) {
    const input = panel.current.querySelector("textarea");
    const amount = panel.current.querySelector('input[inputmode="decimal"]');
    reset();
    const current = revision.current;
    setBusy(true);
    try {
      const item = file ? await readDraft(file) : await makeDraft(input.value, amount.value);
      if (current !== revision.current) return;
      reviewDraft(item, sender);
      input.value = item.recipient;
      amount.value = item.amount;
      setDraft(item);
    } catch (e) {
      if (current === revision.current) setError(e.message || "Invalid draft");
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  function useDraft(apply) {
    try {
      const fields = reviewDraft(draft, sender);
      if (!apply) return save("QBX-draft.json", draft);
      fill(fields);
      clear();
      panel.current.open = false;
    } catch (e) {
      setDraft(null);
      setError(e.message || "Invalid draft");
    }
  }
  return (
    <details className="draft-tools" ref={panel}>
      <summary>{t("Prepare a transfer draft", "准备转账草稿")}</summary>
      <p>{t(
        "Use public test details only. The unsigned JSON file contains the recipient and amount in plain text and expires in 24 hours. Never enter a key or password.",
        "仅使用公开测试信息。未签名的 JSON 文件以明文保存收款人及金额，24 小时后过期。切勿输入密钥或密码。",
      )}</p>
      <label>{t("Open a QBX draft file", "打开 QBX 草稿文件")}
        <input type="file" accept=".json,application/json" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) { clear(); prepare(file); }
        }} />
      </label>
      <label>{t("qbx5 address or v0.5 request", "qbx5 地址或 0.5 版收款请求")}
        <textarea onInput={reset} rows={3} dir="ltr" spellCheck={false} autoComplete="off"
          autoCapitalize="off" maxLength={140} placeholder="qbx5:…" />
      </label>
      <label>{t("QBX amount if missing from request", "金额（QBX），请求未指定时填写")}
        <input onInput={reset} inputMode="decimal" dir="ltr" autoComplete="off"
          maxLength={18} placeholder="0.00000000" />
      </label>
      <div role="status">
        {err && <p className="draft-warning">{err === "Self transfer"
          ? t("Choose a recipient other than this wallet.", "请选择当前钱包以外的收款人。")
          : t("Check the network, address, amount and file expiry. Use an unedited draft and match any amount in the request.",
              "请核对网络、地址、金额和文件有效期。请使用未经修改的草稿，并确保金额与收款请求一致。")}</p>}
        {draft && <>
          <strong>{draft.amount} QBX</strong>
          <code>{draft.recipient}</code>
          <small>{t("Expires", "到期时间")} · {new Date(draft.expires).toISOString().replace("T", " ").slice(0, 19)} UTC</small>
          <p>{t("Confirm the full recipient and amount independently. A draft cannot send a payment.",
                "请独立核对完整收款地址及金额。草稿不能发起付款。")}</p>
        </>}
      </div>
      <div className="actions">
        {draft ? <>
          {fill && <button className="btn primary" type="button" onClick={() => useDraft(true)}>
            {t("Fill in transfer", "填入转账信息")}
          </button>}
          <button type="button" className="btn outline" onClick={() => useDraft(false)}>
            <Download />{t("Download draft", "下载草稿")}
          </button>
        </> : <button type="button" className="btn dark" disabled={busy} onClick={() => prepare()}>
          {busy ? t("Checking…", "正在验证…") : t("Prepare draft", "生成草稿")}
        </button>}
        <button type="button" className="btn outline" onClick={clear}>{t("Clear", "清空")}</button>
      </div>
    </details>
  );
}
