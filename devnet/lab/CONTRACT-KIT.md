# QBX VM1 developer kit · Core 0.7

Build unsigned requests, estimate debits and try calls offline. The kit uses the Core VM1 interpreter in memory. It does not open a wallet, sign, connect to peers or submit transfers. Only the optional test suite starts disposable local nodes. Use temporary data and a fresh working directory.

For multi-account workflows with tokens, NFTs and VM1, see the [offline asset kit](ASSET-KIT.md).

## First run

Start in the verified Core 0.7 folder. Standard is the default. For another network, set its QBX_PROFILE on every command and keep drafts separate. Run the tests without profile overrides.

```sh
node --test test/contract-kit.test.mjs
node contract-kit.mjs demo capped
node contract-kit.mjs draft capped counter.json
node qbx7.mjs quote counter.json
node contract-kit.mjs scenario capped > trial.json
node contract-kit.mjs simulate trial.json
```

The counter demo adds 25 and then 10. The final value in slot 0 is 35. The three actions cost 3,182 base units in total. The draft command creates a new file and refuses to replace it. Only the first deployment request is in counter.json. Choose **Load request** in the matching local Studio and check the network, code and quoted fee. Signing remains a separate terminal action. The trial file is a disposable local scenario. Use a new filename when redirecting output.

| Template | Caller and inputs | State change |
| --- | --- | --- |
| capped | Issuer. A is a positive increment. B must equal the current value. | Slot 0 can reach 1,000. Stale values or larger results revert. |
| register | Issuer. A is a new unsigned value. B is the expected revision, initially zero. | Slots 0, 1 and 2 hold the value, block height and incremented revision. |
| vesting | Issuer. The first release is possible at height 101. A and B are ignored. | Releases up to 10 base units per block after absolute height 100. Slot 0 tracks total released. Unclaimed amounts accumulate even before funding. Deposits are withdrawable by the issuer only. |

## JavaScript and scenario format

```js
import { draft, quote, scenario, simulate, fixtureId } from "./contract-kit.mjs";
const network = "QBX-devnet-v7";
const request = draft("capped", network);
console.log(quote(request));
const input = scenario("capped", network);
input.actions.push(["call", fixtureId, 966, 35]);
const result = simulate(input);
console.log(result.ok, result.steps.at(-1), result.contract.data.slots[0]);
```

The extra increment would exceed 1,000. The VM reverts the last action. The first three remain in the simulation. Each step reports the proposed fee and debit. Total fees include only successful steps. The simulator stops at the first VM rejection. CLI exits with 0 for success, 1 for invalid input or file errors and 2 for a simulated rejection.

A scenario contains network, sender (raw 64-character lowercase hex address), balance in base units, nonce, first action height and 1–64 actions. Each successive action uses the following height. Use safe unsigned integers and a positive initial height. A fresh scenario starts with deploy. Subsequent fund or call actions use the all-zero 64-character fixtureId only in the simulator. The actual contract ID comes from a confirmed deployment.

To start from an existing test contract, set contract to one complete asset entry from the same network's confirmed state. Use its actual ID in all actions. Check the source network and tip yourself and use the next height. Another issuer's refund is tracked as a credit starting at zero. The simulator neither checks signatures nor models competing transactions, mining rewards, inclusion delays, branch switches or mempool rules. A successful simulation cannot guarantee acceptance. CLI input files are limited to 64 KiB.

# QBX VM1 开发工具 · 核心 0.7

可离线创建未签名请求、估算扣款并模拟合约调用。工具直接在内存中使用核心 VM1 解释器，不会打开钱包、签名、连接节点或提交转账。只有可选测试会启动临时本机节点。请使用新目录和临时测试数据。

涉及多账户、代币、藏品和 VM1 的流程见[离线资产工具](ASSET-KIT.md)。

## 首次运行

在已校验的核心 0.7 目录中运行上方命令。默认使用标准网络。使用其他网络时，每条命令都应设置相同的 QBX_PROFILE，并分开保存草稿。运行测试时请移除配置覆盖。

计数器示例先增加 25，再增加 10。最终槽位 0 的值为 35，三次操作的手续费共 3,182 个最小单位。draft 命令只新建文件，不覆盖已有文件。counter.json 仅含部署请求。在同一网络的本机工作台选择“载入请求”，核对网络、代码和手续费。签名需要单独在终端完成。trial.json 只用于本机模拟。重定向时请使用新文件名。

| 模板 | 调用条件与输入 | 状态变化 |
| --- | --- | --- |
| capped | 仅创建者。A 为正增量，B 须等于当前值。 | 槽位 0 上限为 1,000。旧值不匹配或结果超限时回滚。 |
| register | 仅创建者。A 为新的无符号整数，B 为预期版本号，初始为零。 | 槽位 0、1、2 分别记录数值、区块高度和递增后的版本号。 |
| vesting | 仅创建者。高度达到 101 时首次允许提取。忽略 A 和 B。 | 从绝对高度 100 之后，每个区块累计可提取 10 个最小单位。槽位 0 记录已提取总量。即使尚未注资也累计额度。只有创建者能提取存款。 |

## JavaScript 和模拟数据格式

上方 JavaScript 示例最后一次增加 966 会超过 1,000。虚拟机仅回滚最后一次操作，保留先前三次成功操作。每一步显示预计手续费和扣款。手续费总额只计入成功操作。首次执行失败后停止。退出码 0 表示成功，1 表示输入或文件错误，2 表示模拟执行被拒绝。

输入包含 network、sender（64 位小写十六进制原始地址）、balance（最小单位）、nonce、首个操作的 height 和 1 至 64 个 actions。每个后续操作的高度加一。使用安全范围内的非负整数，首个高度须为正。新合约的首个操作为 deploy，后续 fund 或 call 仅在模拟中使用 64 个零组成的 fixtureId。实际合约标识来自已确认的部署交易。

模拟已有测试合约时，将 contract 设置为同一网络已确认状态中的完整资产条目。所有操作都使用实际合约标识。请自行核对网络和链头，使用下一高度。其他创建者的退款从零开始累计。模拟器不检查签名，也不模拟竞争交易、出块奖励、确认延迟、分支切换或待处理池规则。模拟成功不保证链上接受。命令行输入文件上限为 64 KiB。
