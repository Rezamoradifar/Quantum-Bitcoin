"use client";
import { DeveloperGuide } from "./DeveloperGuide";
import { CorePaper } from "./CorePaper";
import { Instrument } from "./Instrument";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileCheck2,
  Pickaxe,
  ShieldCheck,
  Wallet,
  Network,
  Server,
  Terminal,
  Box,
  Blocks,
} from "lucide-react";
import { checkZip } from "../core/pulse.mjs";
export const bundles = [
  { id: "miner", stem: "QBX-Miner-0.5.0", Icon: Pickaxe },
  { id: "node", stem: "QBX-Node-0.5.0", Icon: Wallet },
  { id: "core", stem: "QBX-Core-0.6.0", Icon: Network },
  { id: "contracts", stem: "QBX-Core-0.7.0", Icon: Blocks },
  { id: "server", stem: "QBX-Server", Icon: Server },
  { id: "lab", stem: "QBX-Lab", Icon: Terminal },
];
const titles = (t) => ({
  lab: t("One-command lab", "一键实验室"),
  miner: t("CPU miner source", "CPU 挖矿源码"),
  node: t("Wallet & explorer", "钱包与区块浏览器"),
  core: t("P2P Core", "点对点核心程序"),
  contracts: t("Smart contracts", "智能合约"),
  server: t("Linux bundle", "Linux 完整包"),
  browser: t("Browser mining", "浏览器挖矿"),
});
const descriptions = (t) => ({
  lab: t("Launch three Core 0.7 peers, a live explorer and a watch-only wallet on one Linux computer. The source includes Core 0.6, Studio and the separate Web 0.5 signing kit.",
    "在一台 Linux 计算机上启动三个核心版 0.7 节点、实时浏览器与观察钱包。源码包内含核心版 0.6、工作台和独立的网页版 0.5 签名工具。"),
  miner: t(
    "Python source and tests for a standalone 0.5 ledger. Mine a single block on demand.",
    "独立 0.5 版账本的 Python 源码和测试。按需挖出单个区块。",
  ),
  node: t(
    "Open QBX-Offline-Wallet.html from this ZIP to restore an encrypted Web 0.5 test backup and sign a draft offline. In the connected wallet, import the signed JSON for review. Read MOBILE.md first.",
    "请先阅读 MOBILE.md。用压缩包内的 QBX-Offline-Wallet.html 在离线状态下恢复网页版 0.5 测试加密备份并签署草稿，再将签名 JSON 导入联网钱包核对。",
  ),
  core: t(
    "Launch three private 0.6 peers. Includes source, tests and a separate verifier.",
    "启动三个私有 0.6 版节点。包含源码、测试和独立验证程序。",
  ),
  contracts: t(
    "Run a three-node Core 0.7 sandbox with tokens, NFTs, native contracts and a local explorer. Sign disposable requests in the terminal.",
    "运行三个节点的 0.7 版沙盒，使用代币、数字藏品、原生合约和本机区块浏览器。在终端签署临时测试请求。",
  ),
  server: t(
    "Start three 0.6 peers alongside an independent 0.5 web wallet on Linux.",
    "在 Linux 上一并启动三个 0.6 版节点和独立的 0.5 版网页钱包。",
  ),
});
export function MiningLinks({ t }) {
  return (
    <section className="action-strip mining-links">
      <a href="#downloads/browser">
        <BookOpen />
        {t("How to mine", "挖矿教程")}
        <ChevronRight />
      </a>
      <a href="#downloads/miner">
        <Terminal />
        {t("Miner source & setup", "挖矿源码与安装")}
        <ChevronRight />
      </a>
      <a href="#live">
        <Box />
        {t("Live dashboard", "实时面板")}
        <ChevronRight />
      </a>
    </section>
  );
}
function Snippet({ text, t }) {
  const [done, copy] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timeout = setTimeout(() => copy(false), 2200);
    return () => clearTimeout(timeout);
  }, [done]);
  return (
    <div className="cmdline">
      <pre dir="ltr">
        <code>{text}</code>
      </pre>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            copy(true);
          } catch {
            window.prompt(t("Copy these commands", "复制以下命令"), text);
          }
        }}
        aria-label={t("Copy commands", "复制命令")}
        title={t("Copy commands", "复制命令")}
      >
        {done ? <Check size={17} /> : <Copy size={17} />}
      </button>
    </div>
  );
}
function Steps({ steps, t }) {
  return (
    <ol className="steps">
      {steps.map(([title, desc, cmd], i) => (
        <li key={i}>
          <h3>{title}</h3>
          <p>{desc}</p>
          {cmd &&
            (Array.isArray(cmd) ? cmd : [cmd]).map((text) => (
              <Snippet key={text} text={text} t={t} />
            ))}
        </li>
      ))}
    </ol>
  );
}
function NetworkGuide({ t, id }) {
  const [profile, setProfile] = useState("standard");
  const [hybrid, setHybrid] = useState(true);
  const v = id === "contracts" ? 7 : 6;
  return (
    <>
      <div className="kit-options">
        <fieldset>
          <legend>{t("Network profile", "网络模式")}</legend>
          <button type="button" aria-pressed={profile === "standard"} onClick={() => setProfile("standard")}>
            {t("Standard", "标准模式")}
          </button>
          <button type="button" aria-pressed={profile === "capacity"} onClick={() => setProfile("capacity")}>
            {t("Capacity test", "容量测试")}
          </button>
          <button type="button" aria-pressed={profile === "rapid"} onClick={() => setProfile("rapid")}>
            {t("Rapid", "快速模式")}
          </button>
          <button type="button" aria-pressed={profile === "velocity"} onClick={() => setProfile("velocity")}>
            {t("Velocity", "极速模式")}
          </button>
        </fieldset>
        <fieldset>
          <legend>{t("Node transport", "节点通信")}</legend>
          <button type="button" aria-pressed={hybrid} onClick={() => setHybrid(true)}>
            {t("Hybrid TLS", "混合 TLS")}
          </button>
          <button type="button" aria-pressed={!hybrid} onClick={() => setHybrid(false)}>
            P-256
          </button>
        </fieldset>
        <div aria-live="polite">
          <code>QBX-devnet-v{v}{profile === "standard" ? "" : "-" + profile}</code>
          <span>{profile === "standard" ? 32 : 64} {t("tx per block", "笔交易/区块")} · {profile === "velocity" ? 10 : profile === "rapid" ? 30 : 600} {t("s target", "秒目标间隔")}</span>
          <small>{hybrid ? "ML-DSA-87 · X25519MLKEM768" : "ECDSA · P-256"}</small>
        </div>
      </div>
      <p>{profile === "velocity"
        ? t("Velocity targets one block every 10 seconds. Keep clocks aligned within two seconds. Use a fresh folder and disposable wallets. The faster schedule also accelerates reward halvings.",
            "极速模式的目标是每 10 秒生成一个区块。请将时钟误差控制在两秒内，使用新目录和临时钱包。此模式也会加快奖励减半的进度。")
        : profile === "rapid"
        ? t("Rapid targets a block every 30 seconds. This also shortens the time between reward halvings. Use a fresh folder and test wallets. Actual block times vary.",
            "快速模式的目标是每 30 秒生成一个区块，奖励减半的时间间隔也会缩短。请使用新目录和测试钱包。实际出块时间会变化。")
        : profile === "capacity"
        ? t("This creates a separate test chain. Keep its folders and wallets apart. The higher limit does not change the 600-second target interval.",
            "此模式将创建独立测试链。请单独保存其目录和钱包。更高的上限不会改变 600 秒的目标出块间隔。")
        : t("The commands below create a new local cluster. The transport choice applies to new node identities only.",
            "下方命令将创建新的本机集群。通信模式仅用于新节点身份。")}</p>
      <Steps key={profile + String(hybrid)} t={t} steps={guide(t,id,false,profile,hybrid)} />
    </>
  );
}
export function guide(t, id, localBuild, profile = "standard", hybrid = false) {
  const item = bundles.find((b) => b.id === id);
  const stem = item?.stem;
  const check = "sha256sum -c " + stem + ".sha256 &&";
  const unzip = check + "\nunzip -n " + stem + ".zip &&\ncd " + stem + " &&";
  const open = t(
    "Start in an empty folder containing both downloads. Stop if the checksum fails. Use Python 3.10+ and OpenSSL 3.5+ on Linux.",
    "在存有两个下载文件的新目录中执行。校验失败时请停止。请在 Linux 上使用 Python 3.10 以上版本和 OpenSSL 3.5 以上版本。",
  );
  if (id === "browser")
    return [
      [
        t("Create a test wallet", "创建测试钱包"),
        t(
          "Open Wallet, choose a new password and save the encrypted backup. Keep the password separately. This testnet has no real funds.",
          "打开钱包，设置新密码并保存加密备份。请将密码单独保存。测试网不涉及真实资金。",
        ),
      ],
      [
        t("Check the destination", "核对收款地址"),
        t(
          "Choose your active wallet on the Mining page. Use its full qbx5 address to catch typing errors. Confirm the whole address yourself.",
          "在挖矿页面选择当前钱包。请使用带校验码的完整 qbx5 地址以发现输入错误，并自行核对完整地址。",
        ),
      ],
      [
        t("Mine once", "挖一次"),
        t(
          "Select Mine one block and keep this page visible. Each request stops after one proof. A competing block may require a new attempt.",
          "点击挖一个区块并保持页面可见。找到一次证明后即停止。如果其他节点抢先出块，请重试。",
        ),
      ],
      [
        t("Verify the reward", "验证奖励"),
        t(
          "Open the confirmed block, compare its miner address and check the new balance. The explorer can independently replay the ledger.",
          "打开已确认区块，核对矿工地址和最新余额。可在区块浏览器中独立重放账本。",
        ),
      ],
    ];
  if (id === "lab") return [
    [t("Start the private lab", "启动私有实验室"),
      t("Download the ZIP and checksum. Compare the digest with a trusted copy before running. Use Linux with Python 3.10+, Node.js 24 and OpenSSL 3.5+. No services or dependencies are installed.", "下载压缩包和校验文件。执行前请使用可信副本核对摘要。需要 Linux、Python 3.10 以上版本、Node.js 24 与 OpenSSL 3.5 以上版本。不会安装服务或依赖。"),
      check+" python3 QBX-Lab.zip"],
    [t("Open the live wallet and explorer", "打开实时钱包与区块浏览器"),
      t("Wait for QBX LAB READY. Open the address on the same machine. Use a public qbx7 test address to review payments. Signing stays in the offline terminal. Keep the port local. Stop with Ctrl+C.", "等待 QBX LAB READY，在同一台计算机上打开下方地址。用公开的 qbx7 测试地址核对付款。在离线终端签名。请勿公开端口。按 Ctrl+C 停止。"),
      "http://127.0.0.1:48100/"],
    [t("Read the guide", "阅读指南"),
      t("Run in a second terminal. The guide covers the source, wallet workflow, isolated ledgers, restarts and the optional 24 and 72 hour tests.", "在另一个终端运行。指南涵盖源码、钱包流程、独立账本、重启和可选的 24 小时及 72 小时测试。"),
      "python3 QBX-Lab.zip --guide"],
    [t("Verify both Core packages", "验证两个核心版软件包"),
      t("Run the local checks in a temporary directory. They compare five archives, test both Core versions and check the network proposals. Add --core 6 or --core 7 to test one Core version. The long trials run separately.", "在临时目录中进行本机检查。程序将比对五个压缩包，测试两个核心版本并核对网络提案。添加 --core 6 或 --core 7 可单独测试一个核心版本。长时间测试需另行运行。"),
      "python3 QBX-Lab.zip --verify"],
    [t("Test 72 restarts", "测试 72 次重启"),
      t("This runs four local peers in a new, temporary network. It checks 216 payments and saves two replay files. It does not count as a 72-hour test. Choose a new report directory for each run.", "在新的临时网络上运行四个本机节点，核对 216 笔付款并保存两份重放文件。此测试不能替代 72 小时测试。每次请使用新的报告目录。"),
      "python3 QBX-Lab.zip --trial cycles --dir ./cycles-7"],
    [t("Check a trial", "核对测试记录"),
      t("Run in a second terminal. A recent heartbeat only confirms activity. If updates stop for more than two minutes, the check reports an interruption. Completed runs are replayed from the saved test blocks.", "在另一个终端运行。最近的心跳仅表示测试有活动。更新停止超过两分钟后，检查会报告中断。已完成的测试将从保存的测试区块重新核验。"),
      "python3 QBX-Lab.zip --trial-status ./cycles-7"],
  ];
  if (id === "server")
    return [
      [
        t("Verify both packages", "验证两个软件包"),
        t(
          "Use a regular Linux account with Node.js 24, Python 3.10+ and OpenSSL 3.5+. Keep the ZIP intact. The check uses temporary files.",
          "使用普通 Linux 账户，需要 Node.js 24、Python 3.10 以上版本和 OpenSSL 3.5 以上版本。无需解压，检查使用临时文件。",
        ),
        check + "\npython3 QBX-Server.zip --check",
      ],
      [
        t("Check the installation and prepare the nodes", "检查安装环境并准备节点"),
        t("For a fresh standard cluster, check dependencies, disk space and ports before setup. These commands choose hybrid transport. Setup preserves matching identities and stops before starting services. Keep the installation private.",
          "创建标准模式集群前，先检查依赖、磁盘空间与端口。下列命令使用混合通信，保留匹配的现有身份，不启动服务。请保持安装环境私有。"),
        "QBX_TRANSPORT=hybrid python3 QBX-Server.zip --preflight &&\nQBX_TRANSPORT=hybrid python3 QBX-Server.zip --setup",
      ],
      [
        t("Start on loopback", "在本机启动"),
        t(
          "Wait for QBX READY, then open http://127.0.0.1:3005/ on this machine. The launcher creates a private directory at ~/qbx-devnet and reuses it on restart.",
          "等待 QBX READY，然后在本机打开 http://127.0.0.1:3005/。启动器创建并复用私有目录 ~/qbx-devnet。",
        ),
        "python3 QBX-Server.zip",
      ],
      [
        t("Read the running status", "查看运行状态"),
        t("In a second terminal, check the three Core peers and the separate web process.", "在另一个终端检查三个核心节点及独立的网页进程。"),
        "python3 QBX-Server.zip --status",
      ],
      [
        t("Confirm separation", "确认网络隔离"),
        t(
          "The wallet shows only 0.5 balances. Network → Core peers shows a read-only 0.6 status report. Ctrl+C stops all four processes. Keep all ports private.",
          "钱包只显示 0.5 余额。网络中的核心节点页面显示只读的 0.6 状态报告。按 Ctrl+C 停止四个进程。请勿公开端口。",
        ),
      ],
    ];
  if (id === "core" || id === "contracts") {
    const contracts = id === "contracts", v = contracts ? 7 : 6;
    const prefix = profile === "standard" ? "" : "QBX_PROFILE=" + profile + " ";
    const init = prefix + (hybrid ? "QBX_TRANSPORT=hybrid " : "");
    const run = prefix + "node qbx" + v + ".mjs ";
    const dir = contracts ? "demo" : profile === "standard" ? "cluster" : profile + "6";
    const wallet = profile === "standard" ? "miner6.qwallet" : "miner6-" + profile + ".qwallet";
    const network = "QBX-devnet-v" + v + (profile === "standard" ? "" : "-" + profile);
    const roster = JSON.stringify({ network, requireHybrid:hybrid,
      members:[1, 2, 3].map(n => ({ node:"node" + n, port:48100 + n })) });
    const rosterFile = "observer-" + v + "-" + profile + (hybrid ? "-hybrid" : "") + ".json";
    const verify = contracts
      ? "node qbx7.mjs doctor &&\nnode --test --test-concurrency=1 test/*.test.mjs"
      : "node check.mjs --full";
    return [
      [
        t("Verify the kit", "验证软件包"),
        t(
          "Use an empty Linux folder, Node.js 24.24, Python 3.12 and OpenSSL 3.5.10. Stop if verification fails. Run tests before setting profile variables.",
          "请使用 Linux 空目录、Node.js 24.24、Python 3.12 和 OpenSSL 3.5.10。校验失败时请停止。在设置模式变量前运行测试。",
        ),
        unzip + "\nsha256sum -c SHA256SUMS &&\n" + verify,
      ],
      [
        t("Test receipt agreement", "测试回执一致性"),
        t("This runs three disposable nodes and briefly stops one. Expect unanimous, majority and then unanimous agreement after the first pending result. The test removes its own data.",
          "此测试启动三个临时节点并短暂停止其中一个。首次结果待定，此后应依次显示全体一致、多数一致、全体一致。测试会清理临时数据。"),
        init + "node qbx-observer.mjs --lab-test " + v,
      ],
      ...(contracts ? [[
        t("Try a contract offline", "离线试运行合约"),
        t("Simulate a capped counter, then inspect an unsigned deployment and its fee. Use a new filename. See CONTRACT-KIT.md for a revision register and a release schedule.",
          "模拟有上限的计数器，然后核对未签名部署请求及其手续费。请使用新文件名。版本登记和分期释放示例见 CONTRACT-KIT.md。"),
        prefix + "node contract-kit.mjs demo capped &&\n" +
          prefix + "node contract-kit.mjs draft capped counter.json &&\n" + run + "quote counter.json",
      ], [
        t("Simulate token and NFT actions","模拟代币和数字藏品操作"),
        t("Rehearse 13 actions across two test accounts. The asset kit checks fees, ownership and contract state offline. See ASSET-KIT.md for draft and receipt checks.",
          "使用两个测试账户演练 13 个操作。资产工具会离线核对手续费、所有权和合约状态。草稿及回执检查方法见 ASSET-KIT.md。"),
        prefix + "node asset-kit.mjs demo",
      ], [
        t("Launch Studio", "启动工作台"),
        t(
          "Use a fresh demo directory. Set a disposable passphrase in the terminal. Open the printed local URL. Create and confirm a test block on demand, then review each action before signing in the terminal. The hosted draft tool uses standard 0.7 only.",
          "请使用新的 demo 目录。在终端设置一次性口令，打开终端打印的本机网址。按需生成并确认测试区块，逐项核对后在终端签名。网站上的草稿工具仅适用于标准版 0.7。",
        ),
        init + "node qbx7.mjs sandbox demo",
      ], [
        t("Review confirmed assets", "核对已确认资产"),
        t("In Studio, check your tokens, NFTs, locked offers and contract balances. In a separate terminal, enter only the public address of your local test wallet. See PORTFOLIO.md for the JavaScript client.",
          "在工作台中查看代币、数字藏品、锁定的挂单及合约余额。请在另一个终端只输入本机测试钱包的公开地址。JavaScript 客户端说明见 PORTFOLIO.md。"),
        "read -r ADDRESS &&\n" + prefix + 'node portfolio.mjs demo/node1 "$ADDRESS"',
      ]] : [
        [
          t("Create the private roster once", "首次创建私有节点列表"),
          t("Choose a fresh directory. All three peers use loopback.", "请选择新目录。三个节点均使用本机回环网络。"),
          init + "node qbx6.mjs init " + dir + " 3 46100 discovery",
        ],
        [
          t("Start three peers", "启动三个节点"),
          t("In the extracted folder use one terminal per command. Wait for the peer tips to match.", "在解压目录中，每条命令使用一个终端。等待各节点的链头一致。"),
          [1, 2, 3].map((n) => run + "serve " + dir + "/node" + n),
        ],
        [
          t("Check the cluster and create a test wallet", "检查集群并创建测试钱包"),
          t("Compare all three head hashes. Use a fresh test passphrase and keep this wallet separate from 0.5.", "核对三个链头哈希。使用新的测试口令，与 0.5 版钱包分开保管。"),
          run + "report " + dir + "\n" + run + "wallet " + wallet + "\n" + run + "address " + wallet,
        ],
        [
          t("Publish one block and audit", "发布一个区块并验证"),
          t("Read the checked address from the test wallet. Wait for synchronization and compare the reports again.", "从测试钱包读取带校验码的地址。同步后再次核对节点报告。"),
          "MINER=$(" + run + "address " + wallet + " | node -pe \"JSON.parse(require('node:fs').readFileSync(0,'utf8')).checked\")\n" +
            run + "mine " + dir + "/node1 \"$MINER\"\n" + run + "report " + dir + "\n" + run + "audit " + dir + "/node1",
        ],
      ]),
      [
        t("Check node health", "检查节点状态"),
        t("Run three read-only checks a second apart. Review tip agreement, peer connections, queue size and backup space. MONITOR.md explains the status codes.",
          "每隔一秒进行一次只读检查，共三次。核对链头、节点连接、队列长度和备份空间。状态码见 MONITOR.md。"),
        prefix + "node monitor.mjs " + v + " " + dir + " 3 1000",
      ],
      [
        t("Open the local explorer", "打开本机区块浏览器"),
        t("Run in a new terminal. Open the printed URL on this device to inspect blocks, receipts and balances. The read-only API and JavaScript client are documented in API.md. Keep the port private.",
          "在新终端执行命令。在本机打开显示的网址，查看区块、回执和余额。只读接口和 JavaScript 客户端说明见 API.md。请勿公开端口。"),
        prefix + "node api.mjs " + v + " " + dir + "/node1",
      ],
      [
        t("Read the test network","读取测试网络"),
        t("Use the port printed above in place of PORT. The example checks the network and reads local status. See API.md for addresses, receipts and pagination.",
          "请将 PORT 替换为上方显示的端口。示例会核对网络并读取本机状态。地址、回执和分页说明见 API.md。"),
        "read -r PORT && node examples/read-core.mjs \"$PORT\" " + v + " " + profile,
      ],
      [
        t("Compare receipts across three nodes", "在三个节点间核对回执"),
        t("Optional. Stop the single explorer with Ctrl+C. Save the roster once, then start each API in a separate terminal. Open the last printed URL and look up a confirmed transfer. A disagreement can signal a fork. Even unanimous results can change.",
          "可选。按 Ctrl+C 停止单节点区块浏览器。仅保存一次列表，然后在不同终端启动各个接口。打开最后显示的网址并查询已确认的转账。节点分歧可能表示链发生分叉，即使全体一致，结果也可能变化。"),
        [
          "node -e \"require('node:fs').writeFileSync('" + rosterFile + "', process.argv[1], {flag:'wx'})\" '" + roster + "'",
          ...[2, 3, 1].map(n => prefix + (n === 1 ? "QBX_OBSERVER=./" + rosterFile + " " : "") +
            "node api.mjs " + v + " " + dir + "/node" + n + " " + (48100 + n)),
        ],
      ],
      [
        t("Review the rules before an upgrade","升级前核对规则"),
        t("Inspect the first halving and compare the rule digest with other operators. UPGRADE.md covers an offline change of software, rollback and recovery. Stop the target node before switching.",
          "查看首次减半并与其他运营者核对规则摘要。UPGRADE.md 说明了离线升级、回退及恢复的步骤。切换前请停止目标节点。"),
        prefix + "node network-rules.mjs " + v + " 210001",
      ],
      [
        t("Check node identities and supply", "核对节点身份与供应量"),
        t("Inspect peer certificates and the issuance schedule. See FLEET.md for signed operator reports and RELEASE.md for offline verification. Stop each process with Ctrl+C. Independent review is still pending.",
          "检查节点证书与发行计划。节点签名报告见 FLEET.md，离线验证见 RELEASE.md。按 Ctrl+C 逐个停止进程。独立审计仍待完成。"),
        run + "status " + dir + "/node2\n" + prefix + "node release-check.mjs spec " + v,
      ],
    ];
  }
  const web = id === "node";
  const test = "openssl version &&\npython3 -m unittest -v";
  return [
    [
      t("Check the files", "检查文件"),
      localBuild
        ? t(
            "In the extracted 0.5 source folder, use Python 3.10+ and OpenSSL 3.5+ on Linux.",
            "在解压后的 0.5 版源码目录中使用 Linux、Python 3.10 以上版本和 OpenSSL 3.5 以上版本。",
          )
        : open,
      localBuild ? test : unzip + "\n" + test,
    ],
    [
      t("Run the local node", "运行本地节点"),
      web
        ? t(
            "Keep this terminal open. Visit http://127.0.0.1:3005/ on this machine. Skip this step if your local node is already running.",
            "保持终端打开。在本机访问 http://127.0.0.1:3005/。本地节点已运行时跳过此步。",
          )
        : t(
            "Leave this terminal open. The CLI node listens on loopback. Skip this step if the 0.5 node is already running.",
            "请保持终端打开。命令行节点只在本机监听。若 0.5 版节点已在运行，请跳过此步。",
          ),
      "python3 qbx.py serve" + (web ? " --web" : ""),
    ],
    [
      t("Create a fresh test wallet", "创建新的测试钱包"),
      t(
        "Open a second terminal in the same folder and enter a new test passphrase of at least 12 characters when prompted. Keep the wallet directory and password separate.",
        "在相同目录打开第二个终端，按提示设置至少 12 个字符的新测试口令。请分开保管钱包目录和密码。",
      ),
      "python3 qbx.py wallet miner\npython3 qbx.py address miner",
    ],
    [
      t("Mine one block and check the balance", "挖一个区块并检查余额"),
      t(
        "This mines one local block. Balances use 100,000,000 base units per test QBX. To stop the node, press Ctrl+C in the first terminal.",
        "只挖一个本地区块。每个测试 QBX 等于 100,000,000 个最小单位。在第一个终端按 Ctrl+C 停止节点。",
      ),
      'A=$(python3 qbx.py address miner)\npython3 qbx.py mine "$A"\npython3 qbx.py balance "$A"\npython3 qbx.py status',
    ],
  ];
}
function FileCheck({ stem, t }) {
  const [state, change] = useState("");
  const [hash, set] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/" + stem + ".sha256", {
      cache: "no-store",
      mode: "same-origin",
      redirect: "error",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const [sha, name] = (await r.text()).trim().split(/\s+/);
        if (!/^[a-f0-9]{64}$/.test(sha) || name !== stem + ".zip")
          throw Error();
        if (active) set(sha);
      })
      .catch(() => {
        if (active) change("error");
      });
    return () => {
      active = false;
    };
  }, [stem]);
  async function verify(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 8000000 || !f.name.toLowerCase().endsWith(".zip"))
      return change("bad");
    change("checking");
    try {
      change((await checkZip(await f.arrayBuffer(), hash)) ? "match" : "bad");
    } catch {
      change("error");
    }
  }
  return (
    <div className="file-check">
      <h3>
        <FileCheck2 size={18} />
        {t("Verify your ZIP", "校验压缩包")}
      </h3>
      <p>
        {t(
          "The file stays on this device. The unsigned checksum detects changes to the archive. It cannot verify the publisher.",
          "文件仅在本机处理。未签名的校验值可检测文件变化，无法验证发布者身份。",
        )}
      </p>
      <code dir="ltr">{hash || "—"}</code>
      <label className="zip-input">
        <input
          disabled={!hash || state === "checking"}
          type="file"
          accept=".zip"
          onChange={verify}
        />
        {t("Select ZIP", "选择压缩包")}
      </label>
      <span role="status">
        {state === "match"
          ? t("SHA-256 matches", "SHA-256 校验一致")
          : state === "bad"
            ? t(
                "Wrong ZIP or checksum. Do not run it.",
                "文件或校验值不符，请勿运行。",
              )
            : state === "checking"
              ? t("Checking…", "正在校验…")
              : state === "error"
                ? t(
                    "Check unavailable. Verify in the terminal.",
                    "暂时无法检查，请在终端校验。",
                  )
                : ""}
      </span>
    </div>
  );
}
export function StudioLink({t,zh}) {
  return (
    <section className="studio-link">
      <div>
        <span>QBX STUDIO · CORE 0.7</span>
        <h2>{t("Tokens, NFTs & smart contracts", "代币、数字藏品与智能合约")}</h2>
        <p>{t("Prepare an unsigned request here. Confirm on a separate local test network with a fresh 0.7 wallet.","在此生成未签名请求。请在独立的本地测试网络使用新的 0.7 版钱包确认。")}</p>
      </div>
      <a className="btn outline" href={"/QBX-Studio.html?lang="+(zh?"zh-CN":"en")}>
        {t("Open Studio","打开工作台")} <ArrowRight size={17} />
      </a>
    </section>
  );
}

export function Downloads({ t, zh, query, localBuild }) {
  if (!localBuild && query === "developers") return <DeveloperGuide t={t} zh={zh} />;
  if (!localBuild && query === "paper") return <CorePaper t={t} zh={zh} />;
  const items = localBuild ? bundles.slice(0, 2) : bundles;
  const selected =
    items.find((b) => b.id === query) ??
    (query === "browser" ? null : !localBuild && !query ? bundles.find(b=>b.id==="lab") : items[0]);
  const id = selected?.id ?? "browser";
  const title = titles(t),
    desc = descriptions(t);
  return (
    <main className="downloads wrap content">
      <div className="dl-intro q-section">
        <Instrument kind="stack" />
        <span>
          <Download size={18} />
          QBX · {t("Private testnet", "私有测试网")}
        </span>
        <h1>
          {localBuild
            ? t("Mining & setup", "挖矿与安装")
            : t("Downloads & setup", "下载与安装")}
        </h1>
        <p>
          {t(
            "Web 0.5, Core 0.6 and Studio 0.7 keep separate balances. Use fresh test wallets. Test QBX has no monetary value.",
            "网页版 0.5、核心版 0.6 和工作台 0.7 使用独立账本。请使用新建的测试钱包。测试币 QBX 没有货币价值。",
          )}
        </p>
      </div>
      {!localBuild && <div className="q-paper-link">
        <a href="#downloads/lab"><Terminal size={18}/>{t("Start with one command", "一条命令启动")}</a>
        <a href="#downloads/paper"><BookOpen size={18}/>{t("Read the Core white paper", "阅读核心白皮书")}</a>
        <a href="#downloads/developers"><Terminal size={18}/>{t("Developer guide & API","开发者指南与接口")}</a>
      </div>}
      {!localBuild && <StudioLink t={t} zh={zh} />}
      <div className={localBuild ? "download-grid" : "download-grid kit-grid"}>
        {[{ id: "browser", Icon: Box }, ...items].map(
          ({ id: key, Icon, stem }) => (
            <a
              href={"#downloads/" + key}
              key={key}
              aria-current={key === id ? "page" : undefined}
            >
              <Icon />
              <b>{title[key]}</b>
              <span>{stem || t("No download", "无需下载")}</span>
            </a>
          ),
        )}
      </div>
      <div className="download-body" key={id}>
        <section className="pulse-panel">
          <div className="chart-head">
            <h2>
              <BookOpen />
              {title[id]}
            </h2>
          </div>
          {selected && <p>{desc[id]}</p>}
          {id === "core" || id === "contracts"
            ? <NetworkGuide id={id} t={t} />
            : <Steps t={t} steps={guide(t, id, localBuild)} />}
        </section>
        <aside>
          {!localBuild && selected && (
            <div className="pulse-panel">
              <h3>
                <Terminal />
                {selected.stem}.zip
              </h3>
              <a
                className="btn primary"
                download
                href={"/" + selected.stem + ".zip"}
              >
                <Download size={18} />
                {t("Download ZIP", "下载压缩包")}
              </a>
              <a
                className="link"
                download
                href={"/" + selected.stem + ".sha256"}
              >
                {t("Download SHA-256", "下载校验值")}
              </a>
              <FileCheck stem={selected.stem} t={t} />
              {id === "lab" && <a className="link" href="/QBX-Lab-Trials.txt" download>
                {t("Test results and limits", "测试结果与限制")}
              </a>}
            </div>
          )}
          {!localBuild && (id === "core" || id === "contracts") && (
            <section className="pulse-panel trial-results">
              <h3><Network size={18} />{t("Private network trial", "私有网络测试")}</h3>
              <dl>
                <div><dt>{t("Local nodes", "本机节点")}</dt><dd>16</dd></div>
                <div><dt>{t("Peer connections", "对等连接")}</dt><dd>120</dd></div>
                <div><dt>{t("Concurrent senders", "并发发送方")}</dt><dd>8</dd></div>
              </dl>
              <p>{t(
                "After four nodes restarted together, all 16 agreed on the same chain tip. Both Core versions ran separately on one computer with hybrid TLS and 64 transfers per block.",
                "四个节点同时重启后，全部 16 个节点的链头一致。两个核心版本分别在单台计算机上测试，使用混合 TLS，每个区块可容纳 64 笔转账。",
              )}</p>
              <a className="link" href="/QBX-Recovery-Trials.txt" download>
                <Download size={16}/> {t("Extended recovery and memory tests","扩展恢复与内存测试")}
              </a>
              <a className="link" href="/QBX-Velocity-Trials.txt" download>
                <Download size={16} /> {t("Velocity and recovery tests", "极速模式与恢复测试")}
              </a>
              <a className="link" href="/QBX-Observer-Trials.txt" download>
                <Download size={16} /> {t("Rapid and receipt checks", "快速模式与回执测试")}
              </a>
              <a className="link" href="/QBX-Private-Trials.txt" download>
                <Download size={16} /> {t("Earlier capacity trial", "早期容量测试")}
              </a>
            </section>
          )}
          <div className="pulse-panel dl-more">
            <h3>
              <ShieldCheck />
              {t("Testnet tools", "测试网工具")}
            </h3>
            <a href="#wallet">
              {t("Open wallet", "打开钱包")}
              <ArrowRight />
            </a>
            <a href="#mining">
              {t("Mine one test block", "挖出一个测试区块")}
              <ArrowRight />
            </a>
            <a href="#live">
              {t("See live blocks", "查看实时区块")}
              <ArrowRight />
            </a>
            <a href="#live/core">{t("Core 0.6 explorer","核心 0.6 区块浏览器")}<Network/></a>
            <a href="#network/peers">
              {t("Core peer status", "核心节点状态")}
              <ArrowRight />
            </a>
            <a href="#protocol">
              {t("Protocol & verification", "协议与验证")}
              <ArrowRight />
            </a>
            <a
              href={zh ? "/QBX-Protocol-zh-CN.txt" : "/QBX-Protocol.txt"}
              download
            >
              {t("0.5 protocol", "0.5 版协议")}
              <Download />
            </a>
            {!localBuild && (
              <a href="/QBX-Core-0.6.0-tests.txt" download>
                {t("Core 0.6 baseline · 14 Dec", "核心 0.6 基准测试 · 12 月 14 日")}
                <Download />
              </a>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
