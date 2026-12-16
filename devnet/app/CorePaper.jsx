"use client";
import {useState} from "react";
import {BookOpen, Download, Printer} from "lucide-react";

const PERIOD = 210000, UNIT = 100000000n;
export const paperProfiles = [
  ["standard", 600, 32, 480, 120],
  ["capacity", 600, 64, 960, 120],
  ["rapid", 30, 64, 960, 6],
  ["velocity", 10, 64, 960, 2],
];
// Integer base units match the ledger. The last row previews zero subsidy.
let total = 0n;
export const schedule = Array.from({length:34}, (_, i) => {
  const reward = 50n * UNIT / (1n << BigInt(i));
  total += BigInt(PERIOD) * reward;
  return {start:i * PERIOD + 1, end:(i+1) * PERIOD, reward, total};
});
function coins(atoms) {
  const whole = (atoms / UNIT).toLocaleString("en-US");
  const part = String(atoms % UNIT).padStart(8,"0").replace(/0+$/,"");
  return whole + (part ? "."+part : "");
}

export function CorePaper({t,zh}) {
  const [profile,setProfile]=useState(0), [era,setEra]=useState(0);
  const names=[t("Standard","标准模式"),t("Capacity","容量模式"),t("Rapid","快速模式"),t("Velocity","极速模式")];
  const [key,seconds,maxTx,,future]=paperProfiles[profile];
  const {start,end,reward,total:issued}=schedule[era];
  const num=n=>n.toLocaleString("en-US");
  const items=[
    [t("Ledger model","账本模型"),
      t("Each Core network begins with zero issuance. It stores balances and a sequence number for each address. Each transfer must spend available units and use the next sequence number. Blocks apply their transactions in order.", "每个核心网络从零发行开始。账本为每个地址记录余额和交易序号。每笔转账只能使用可用余额并遵循下一个序号。区块按顺序执行交易。"),
      t("Web 0.5 has a separate wallet and ledger. Core 0.6 handles native transfers. Studio 0.7 adds tokens and programs. Each profile has its own genesis, checked addresses and signing domain. Switching profiles does not transfer a balance.", "网页版 0.5 独立保存钱包和账本。核心版 0.6 处理原生转账。工作台 0.7 增加代币和程序。各模式有独立的创世区块、带校验码的地址和签名域。切换模式不会转移余额。")],
    [t("Consensus and recovery","共识与恢复"),
      t("Nodes validate a SHA3-512 proof of work and an ordered transaction root. They select the branch with the most accumulated work. For equal work they prefer the lower block ID. A branch switch can remove a previously observed receipt.","节点验证 SHA3-512 工作量证明和有序交易根，选择累计工作量最高的分支。工作量相同时选择区块标识较小的分支。切换分支后，之前看到的回执可能会消失。"),
      t("The initial difficulty is 12 bits. At every sixteenth block, the node compares 15 elapsed intervals with the target. Below half the target it adds a bit. Above twice the target it removes a bit. The permitted range is 10 to 16 bits. These low limits are for local testing.","初始难度为 12 位。每 16 个区块，节点核对 15 个间隔的总时长。低于目标一半时难度增加一位，高于目标两倍时减少一位。范围为 10 至 16 位，仅适用于本机测试。")],
    [t("Signatures and peer transport","签名与节点通信"),
      t("The signed payload binds a transaction to its network and sequence number. The node verifies ML-DSA-87 signatures before changing balances. The Python verifier can replay an export against a checkpoint supplied by a different node.","签名内容将交易绑定到对应的网络和交易序号。节点在更改余额前验证 ML-DSA-87 签名。Python 验证器可重放导出的账本，并与另一个节点提供的检查点核对。"),
      t("Operators choose the transport when creating a roster. The default uses P-256 certificates. Hybrid TLS uses ML-DSA-87 identities and X25519MLKEM768 key exchange. A local roster can share one operator and one failure point.","运营者创建节点列表时选择通信模式。默认使用 P-256 证书。混合 TLS 使用 ML-DSA-87 身份和 X25519MLKEM768 密钥交换。本机节点可能由同一运营者控制并具有共同的故障点。")],
    [t("Fees and programmable assets","手续费与可编程资产"),
      t("Core 0.6 has no transfer fee. In Core 0.7 the base fee is 100 atoms plus two per byte of the serialized action. Creating a token or collection, or deploying a program, adds 1,000 atoms. A program call adds 640. Fees go to the producer and do not increase issuance.","核心版 0.6 不收取转账手续费。核心版 0.7 的基础手续费为 100 个最小单位，再按序列化操作的每个字节收取 2 个单位。创建代币或藏品集、部署程序另收 1,000 个单位。调用程序另收 640 个单位。手续费转给出块方，不增加发行量。"),
      t("QBX-20 records divisible units. QBX-721 records unique serials and metadata digests. The portfolio separates available units, listed assets and program funds. Use the creation transaction ID to identify an asset because symbols can repeat.","QBX-20 记录可拆分单位。QBX-721 记录唯一序号与元数据摘要。资产组合区分可用余额、挂单资产和程序资金。代币简称可能重复，请以创建交易的标识识别资产。"),
      t("VM1 executes at most 64 instructions with eight storage slots and a stack of at most 16 values. Programs cannot loop or call one another. The offline simulator checks a proposed sequence against supplied state. Recheck the latest state before signing in the terminal.","VM1 最多执行 64 条指令，提供 8 个存储槽，栈深度上限为 16。程序不能循环或相互调用。离线模拟器根据给定状态核对操作顺序。请在终端签名前重新核对最新状态。")],
    [t("Release criteria","发布条件"),
      t("Each private release needs a pinned archive and a matching test record. Before a public launch, independent reviewers must evaluate consensus and key custody. Operators must demonstrate sustained load, recovery on separate hosts and a documented upgrade process.","每个私有版本都应固定压缩包摘要并保留对应测试记录。公开发布前，需要独立审查共识与密钥保管，并由运营者验证持续负载、跨主机恢复及有记录的升级流程。"),
      t("Local signatures, a matching receipt and a successful rehearsal cannot establish network independence or production safety. Test balances carry no monetary value. This paper defines no mainnet allocation or launch date.","本机签名、一致回执和成功的演练均无法证明网络独立性或生产环境安全性。测试余额没有货币价值。本白皮书未设定主网分配方案或启动日期。")],
  ];
  const section=(i,body)=> <section key={i}>
    <h2>{items[i][0]}</h2>
    {items[i].slice(1).map(text=><p key={text}>{text}</p>)}{body}
  </section>;
  return <main className="qp wrap" lang={zh?"zh-CN":"en"} dir="ltr">
    <div className="qp-tools">
      <a href="#downloads/core"><BookOpen size={17}/>{t("Back to downloads","返回下载页")}</a>
      <a href="/QBX-Network-Rules.txt" download><Download size={16}/>{t("Download network rules","下载网络规则")}</a>
      <button onClick={()=>window.print()}><Printer size={16}/>{t("Print or save PDF","打印或保存为 PDF")}</button>
    </div>
    <div className="qp-intro">
      <small>QBX / {t("Technical white paper","技术白皮书")} · 0.6 + 0.7</small>
      <h1>{t("Quantum Bitcoin","量子比特币")}</h1>
      <p>{t("How the private test networks issue QBX, verify payments and resolve competing histories.","私有测试网络如何发行 QBX、验证支付并处理竞争分支。")}</p>
    </div>
    <section>
      <h2>{t("Issuance","发行计划")}</h2>
      <p>{t("One QBX contains 100,000,000 atoms. The first subsidy is 50 QBX. It halves every 210,000 blocks, rounding down to a whole atom. The 33 paying eras issue a total of 20,999,999.9769 QBX, just below the 21 million cap.","每个 QBX 包含 100,000,000 个最小单位。初始区块补贴为 50 QBX，每 210,000 个区块减半，并向下取整至最小单位。33 个有补贴的周期共发行 20,999,999.9769 QBX，略低于 2,100 万的上限。")}</p>
      <div className="qp-model">
        <div className="qp-picks" role="group" aria-label={t("Choose a test network","选择测试网络")}>
          {names.map((name,i)=><button key={i} aria-pressed={i===profile} onClick={()=>setProfile(i)}>{name}</button>)}
        </div>
        <div className="qp-figures">
          <div><small>{t("Target interval","目标间隔")}</small><strong>{seconds} s</strong></div>
          <div><small>{t("Full blocks at target","目标满块速率")}</small><strong>{(maxTx/seconds).toFixed(2)} <em>{t("tx/s","笔/秒")}</em></strong></div>
          <div><small>{t("Days per era at target","目标周期天数")}</small><strong>{(PERIOD*seconds/86400).toFixed(2)}</strong></div>
        </div>
        <p>{t("These rates assume every block is full and exactly on time. Actual rates vary. Maximum permitted clock lead","以上速率假设每个区块都按时出满块。实际速率会变化。允许的最大时钟超前量为")} {future} s.</p>
        <div className="qp-chart" aria-hidden="true">
          {schedule.slice(0,33).map((row,i)=><div key={i} style={{height:(Number(row.total)*100/Number(schedule[32].total))+"%"}} data-on={i<=era} />)}
        </div>
        <div className="qp-label"><label htmlFor="qp-range">{t("Cumulative issuance","累计发行量")}</label>
          <b>{reward ? t("Era","周期")+" "+(era+1)+" / 33" : t("After the last subsidy","补贴结束后")}</b>
        </div>
        <input id="qp-range" type="range" min="0" max="33" step="1" value={era} onChange={e=>setEra(Number(e.target.value))}
          aria-valuetext={t("From block","起始区块")+" "+num(start)}/>
        <div className="qp-figures qp-data" aria-live="polite">
          <div><small>{t("Block heights","区块高度")}</small><b>{num(start)}{reward?" – "+num(end):"+"}</b></div>
          <div><small>{t("Subsidy per block","每区块补贴")}</small><b>{coins(reward)} QBX</b></div>
          <div><small>{t("Issued by era end","周期末累计发行")}</small><b>{coins(issued)} QBX</b></div>
        </div>
      </div>
      <p>{t("Compare the limits in your extracted kit. The same profile on a different Core version still has a separate genesis.","在解压的软件包中核对参数。不同核心版本即使选择相同模式，也有各自独立的创世区块。")}</p>
      <code className="qp-code">QBX_PROFILE={key} node release-check.mjs spec 7</code>
    </section>
    {section(0)}
    {section(1,<div className="qp-table"><table>
      <thead><tr>{[t("Profile","模式"),t("Seconds","秒"),t("Transfers","转账上限"),t("Size","大小")].map(x=><th key={x}>{x}</th>)}</tr></thead>
      <tbody>{paperProfiles.map(([id,s,limit,kib],i)=><tr key={id}><td>{names[i]}</td><td>{s}</td><td>{limit}</td><td>{kib} KiB</td></tr>)}</tbody>
    </table></div>)}
    {section(2)}
    {section(3,<a className="qp-action" href="#downloads/contracts">{t("Explore the local contract kit","查看本机合约工具")}</a>)}
    {section(4,<a className="qp-action" href="/QBX-Velocity-Trials.txt" download>{t("Download the local test results","下载本机测试结果")} <Download size={17}/></a>)}
  </main>;
}
