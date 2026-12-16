"use client";
import { useState } from "react";
import { ArrowDownToLine, BookOpen, Check, Copy, FileCode2 } from "lucide-react";
import { developerCommands, readExamples } from "../core/dev-requests.mjs";

function Code({value,t}) {
  const [copied,mark]=useState(false);
  return <div className="dg-code"><pre dir="ltr"><code>{value}</code></pre>
    <button type="button" onClick={async()=>{
      try { await navigator.clipboard.writeText(value); mark(true); }
      catch { window.prompt(t("Copy this command","复制此命令"),value); }
    }} aria-label={copied?t("Copied","已复制"):t("Copy command","复制命令")}>
      {copied?<Check size={17}/>:<Copy size={17}/>}
    </button>
  </div>;
}

export function DeveloperGuide({t,zh}) {
  const [version,selectVersion]=useState(7);
  const [profile,selectProfile]=useState("standard");
  const [route,selectRoute]=useState("status");
  const [sdk,selectSdk]=useState(false);
  const data=developerCommands(version,profile,route);
  const kit=version===7?"contracts":"core";
  const routes=readExamples.filter(([r])=>version===7 || r!=="portfolio");
  const profiles=[["standard",t("Standard","标准模式")],["capacity",t("Capacity","容量模式")],["rapid",t("Rapid","快速模式")],["velocity",t("Velocity","极速模式")]];
  const help={
    status:t("Check the network name, chain tip, peer count and memory before reading any balances.","读取余额前，请先确认网络名称、链头、节点数量和内存用量。"),
    tip:t("Compare the height and block ID across nodes. Equal heights alone can hide a fork.","请核对多个节点的高度和区块标识。即使高度相同，也可能存在分叉。"),
    overview:t("Read the last 16 block headers and pending IDs together. A pending transfer can still disappear.","一次读取最近 16 个区块头和待处理交易标识。待处理的转账仍可能被移除。"),
    blocks:t("Start at height 1. An empty chain returns HTTP 404. The ids array follows transaction order.","从高度 1 开始。空链返回 HTTP 404。ids 数组按交易顺序排列。"),
    balances:t("Compare spendable with the confirmed balance. Amounts are in atoms. One QBX equals 100,000,000 atoms.","核对可用余额和已确认余额。金额以最小单位计，1 QBX 等于 100,000,000 个最小单位。"),
    receipts:t("A missing transaction returns HTTP 200 with state unknown. Check the state and block again after any branch change.","未找到交易时，接口返回 HTTP 200，状态为 unknown。分叉切换后请重新核对状态和区块。"),
    portfolio:t("Read up to 24 confirmed holdings. Pass next as the cursor for more. On HTTP 409, discard earlier pages and start over.","每页最多显示 24 项已确认资产。将 next 作为 cursor 读取下一页。若收到 HTTP 409，请丢弃此前页面并重新读取。"),
  };
  return <main className="qp dg wrap" lang={zh?"zh-CN":"en"} dir="ltr">
    <div className="qp-tools">
      <a href={"#downloads/"+kit}><BookOpen size={17}/>{t("Core setup","核心程序安装")}</a>
      <a href="/QBX-OpenAPI.json" download><ArrowDownToLine size={17}/>{t("Download OpenAPI","下载 OpenAPI 规范")}</a>
    </div>
    <div className="qp-intro">
      <small>QBX / {t("DEVELOPER GUIDE","开发者指南")}</small>
      <h1>{t("Local API","本机接口")}</h1>
      <p>{t("Build read-only tools for a private node. Run the examples in your extracted kit on the same machine as the node.","为私有节点构建只读工具。在节点所在计算机上，进入已解压的软件包目录运行示例。")}</p>
    </div>
    <section>
      <div className="dg-config">
        <label>{t("Core version","核心版本")}
          <select value={version} onChange={e=>{
            const v=Number(e.target.value);
            if(v===6 && route==="portfolio") selectRoute("status");
            selectVersion(v);
          }}><option value="7">Core 0.7</option><option value="6">Core 0.6</option></select>
        </label>
        <label>{t("Network profile","网络模式")}
          <select value={profile} onChange={e=>selectProfile(e.target.value)}>
            {profiles.map(([key,name])=><option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <div><small>{t("Expected network","预期网络")}</small><strong>{data.chain}</strong></div>
      </div>
      <p>{t("Start the matching cluster first. Run this command in a separate terminal. Keep port 48100 on this computer only.","请先启动相应集群。在单独的终端中运行以下命令。端口 48100 仅供本机使用。")}</p>
      <Code value={data.start} key={data.start} t={t}/>
      <div className="dg-read">
        <div className="dg-routes" role="group" aria-label={t("Read endpoints","只读接口")}>
          {routes.map(([path])=><button type="button" key={path} aria-pressed={path===route} onClick={()=>selectRoute(path)}>
            <span>GET</span> {path}
          </button>)}
        </div>
        <div className="dg-current">
          <div className="qp-label"><h2><FileCode2 size={21}/>{t("Request","请求")}</h2>
            <div className="dg-lang" role="group" aria-label={t("Code sample","代码示例")}>
              <button type="button" aria-pressed={!sdk} onClick={()=>selectSdk(false)}>curl</button>
              <button type="button" aria-pressed={sdk} onClick={()=>selectSdk(true)}>Node.js</button>
            </div>
          </div>
          <Code value={sdk?data.sdk:data.curl} t={t} key={(sdk?"js":"curl")+data.path+data.chain}/>
          {["portfolio","receipts","balances"].includes(route) && <p>{route==="receipts"
            ?t("Replace the 64 zeros with a public test transaction ID.","请将 64 个零替换为公开测试交易的标识。")
            :t("Replace the 64 zeros with a checked public address from this test network. Never enter a private key.","请将 64 个零替换为此测试网带校验码的公开地址。切勿输入私钥。")}</p>}
          <h3>{t("Response fields","响应字段")}</h3>
          <div className="dg-fields">{data.fields.map(name=><code key={name}>{name}</code>)}</div>
          <p>{help[route]}</p>
        </div>
      </div>
      <h3>{t("Check the selected chain","检查所选链")}</h3>
      <p>{t("Run the bundled reader in another terminal. It checks the network name against your selection. Stop if the names differ.","在另一个终端运行软件包中的读取示例。它会核对网络名称和所选配置。若两者不符，请停止操作。")}</p>
      <Code value={data.read} key={data.read} t={t}/>
    </section>
    <section>
      <h2>{t("Offline tools","离线工具")}</h2>
      <h3>{t("Inspect issuance at the first halving","查看第一次减半时的发行量")}</h3>
      <p>{t("At height 210,001 the block subsidy drops from 50 to 25 test QBX. Compare the rule digest across machines. NETWORK-RULES.md separates test settings from outstanding launch decisions.","高度达到 210,001 时，区块补贴从 50 降为 25 个测试 QBX。请在不同机器上对比规则摘要。NETWORK-RULES.md 区分了测试参数和尚待决定的上线事项。")}</p>
      <Code value={data.rules} key={data.rules} t={t}/>
      {version===7 && <>
        <h3>{t("Rehearse tokens, NFTs and contracts","演练代币、数字藏品和合约")}</h3>
        <p>{t("Run a two-account simulation. Compare balances and fees after each action. Simulated IDs only belong to this rehearsal. See ASSET-KIT.md before preparing individual drafts.","使用两个账户进行模拟，逐步核对余额和费用。模拟标识仅用于此次演练。准备单独的草稿前请阅读 ASSET-KIT.md。")}</p>
        <Code value={"QBX_PROFILE="+profile+" node asset-kit.mjs demo"} key={profile} t={t}/>
      </>}
      <h3>{t("Upgrade a stopped node","升级已停止的节点")}</h3>
      <p>{t("Review UPGRADE.md first. Use a trusted local ZIP and a separately verified checksum. The tool only works with a stopped private node. Check the recovered tip and pending IDs before upgrading another peer.","请先阅读 UPGRADE.md。使用可信的本地压缩包和独立验证的校验值。工具仅用于已停止的私有节点。升级下一台节点前，请核对恢复后的链头和待处理交易标识。")}</p>
      <Code value={"python3 -B upgrade.py apply --help\npython3 -B upgrade.py recover --help"} t={t}/>
    </section>
    <div className="qp-tools">
      <a href="#downloads/paper">{t("Core white paper","核心白皮书")}</a>
      <a href="/QBX-Network-Rules.txt" download>{t("Network rules","网络规则")}</a>
      <a href="/QBX-Recovery-Trials.txt" download>{t("Recovery test results","恢复测试结果")}</a>
    </div>
  </main>;
}
