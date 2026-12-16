# Offline asset workflows · Core 0.7

Try a new token, NFT collection and VM1 program together. Use only disposable test data. The kit reads local files, runs the same interpreter as the node and prepares unsigned requests. It never opens a wallet, connects to a peer, submits an action or mines a block. Standard is the default. Keep the same QBX_PROFILE on every command for capacity, rapid or velocity.

## Run the two-account example

Use a fresh directory inside the verified Core 0.7 kit. Run the following commands at the kit root. The example uses fictional public addresses and balances. Do not send to those addresses.

```sh
node --test test/asset-kit.test.mjs
node asset-kit.mjs demo
node asset-kit.mjs example assets.json
node asset-kit.mjs check assets.json
node asset-kit.mjs draft assets.json 1 issue.json
node qbx7.mjs quote issue.json
```

The example issues Orbit, transfers units, approves a second account, spends and burns units, settles a token sale, mints and sells an NFT, then deploys and calls a capped counter. The 13 successful actions cost 7,768 QBX base units. The final supply is 9,990 token units, split 9,670 and 320. The remaining allowance is 20. The second account owns NFT 1 and counter slot 0 holds 25. Change step 7's price to 901 to observe a rejected purchase. Step 6's offer stays open.

## Write a plan

- Use the exact fields in the example. Set network to the kit network. Set height to the positive height of the first proposed action. Include 1–16 accounts with unique raw 64-character lowercase hex addresses, starting balances in QBX base units and next confirmed nonces. The total starting balance cannot exceed the QBX cap. Use unsigned safe integers throughout.
- Set 1–64 steps with sender and action. Declare each sender in accounts. See the [action table](README.md) for argument order. Use the same raw addresses throughout the plan. A token's decimals affect display only. All token amounts are whole smallest units. Each price covers the entire lot.
- Start with a new registry. Reference a prior creation or sale by its one-based step number. For example, `["transfer","@1",recipient,200]` targets the step 1 token. `["buy","@10",1500]` buys the step 10 listing. Only the first argument of dependent actions accepts these references. Existing external asset IDs are outside this model. Use the [VM kit](CONTRACT-KIT.md) to simulate an existing VM1 program.
- For an NFT, use `node asset-kit.mjs digest metadata.json` on a disposable file of up to 1 MiB. Copy the SHA-256 digest into the last mint argument. The hash covers the exact bytes including any final newline. Store the file separately. Only the digest enters the action.
- Each step executes at the next height without other traffic, miner income or reorganization. The report lists each sender, nonce, fee, initial debit and resulting QBX balance. Sale proceeds and VM payments may change the net balance. The first VM rejection stops the plan and rolls back only that step. Fees include successful steps only. Earlier steps stay applied in memory. A plan is a sequence of separate actions with no guarantee of inclusion or atomic settlement across steps.

## Prepare dependent requests from test receipts

For a private rehearsal, replace the example addresses, balances, nonces and first height with values for disposable local test accounts before generating any request. Use a fresh plan and fresh filenames. Run one action per block. Use a separate block producer so the example accounts receive no mining income. The kit refuses to draft any step if the complete plan reverts.

1. Inspect the first unsigned request with the quote command or **Load request** in the matching local Studio. Verify sender, terms, code, nonce and fee manually. Drafts contain only network and action. The local wallet determines the signer. Each signature requires a separate terminal review.
2. After confirmation create a new receipt directory. Replace TXID below with the first confirmed transaction ID. Use the commands from the kit root, substituting your own disposable node path if needed. Keep shell output redirection from overwriting files.

```sh
mkdir receipts
(set -C && node qbx7.mjs receipt demo/node1 TXID > receipts/1.json)
node asset-kit.mjs draft assets.json 2 transfer.json receipts
node qbx7.mjs quote transfer.json
```

3. Save subsequent full CLI receipts as 2.json, 3.json and so on. Every later draft requires all previous receipts. The kit checks each claimed confirmation and expected height, verifies the ML-DSA-87 signature, network, signer, nonce, fee, ID and exact action, then resolves each reference with a signed transaction ID. It never exports synthetic IDs to Studio.
4. After the last action, run `node asset-kit.mjs match assets.json receipts`. This checks signed actions only. A transaction signature does not authenticate a node's block or confirmation claim. Confirm the current branch with independent nodes and replay the ledger as described in [README.md](README.md). Stop and inspect the state after any branch or schedule change.

Plan and receipt files are limited to 64 KiB each. The example and draft commands write new files only. Exit 0 indicates success, 1 means invalid input, receipt mismatch or file error, and 2 means a rejected simulation in demo or check.

## JavaScript

Use a fresh Node.js process and select 0.7 before the first protocol import. Use public fixture data only.

```js
import { setEnvironmentData } from "node:worker_threads";
setEnvironmentData("qbx-devnet", 7);
const { example, rehearse, draftStep } = await import("./asset-kit.mjs");
const plan = example();
const result = rehearse(plan);
if (result.ok) console.log(result.fees, draftStep(plan, 1));
```

For later steps use `draftStep(plan, number, orderedPriorReceipts)`. To compare the full sequence use `matchReceipts(plan, orderedReceipts)`.

# 离线资产流程 · 核心 0.7

可在同一场景中演练新代币、藏品系列与 VM1 合约。仅使用临时测试数据。工具读取本地文件，调用与节点相同的解释器并生成未签名请求，不会打开钱包、连接节点、提交操作或出块。默认使用标准网络。使用 capacity、rapid 或 velocity 时，每条命令须保持相同的 QBX_PROFILE。

## 双账户示例

在新目录解压并校验核心 0.7 包，在包根目录执行上方第一组命令。示例中的地址和余额均为虚构数据，请勿向示例地址转账。

示例先发行 Orbit 并转账，设置和使用额度，销毁部分代币并完成代币交易，再创建系列、铸造并出售藏品，最后部署和调用有上限的计数器。13 个操作共需 7,768 个 QBX 最小单位的手续费。代币剩余 9,990 个最小单位，两个账户分别持有 9,670 和 320，剩余额度为 20。第二个账户持有 1 号藏品，计数器槽位 0 的值为 25。将第 7 步价格改为 901 即可观察购买失败，第 6 步的挂单仍然有效。

## 编写计划

- 字段须与示例完全一致。network 为当前网络，height 为首个操作预计所在的正整数区块高度。accounts 包含 1 至 16 个地址互异的账户。填写 64 位小写十六进制原始地址、以最小单位计的初始 QBX 余额和已确认状态对应的下一序号。余额之和不得超过 QBX 上限。数值均使用安全范围内的非负整数。
- steps 包含 1 至 64 个步骤，各含 sender 和 action。所有发送方均须在 accounts 中声明。参数顺序见[操作表](README.md)，地址一律使用原始格式。代币小数位数仅用于显示，数量按最小单位计，报价为整笔挂单的总价。
- 初始资产登记表为空。使用从 1 开始的步骤编号引用之前的创建或挂单操作。例如 `["transfer","@1",recipient,200]` 转移第 1 步发行的代币，`["buy","@10",1500]` 购买第 10 步的挂单。只有依赖前序操作的第一个参数可用此引用。此模型不导入现有资产。模拟已有 VM1 合约请使用[合约工具](CONTRACT-KIT.md)。
- 运行 `node asset-kit.mjs digest metadata.json` 计算不超过 1 MiB 的临时文件摘要。将 SHA-256 摘要填入铸造操作的最后一个参数。摘要覆盖文件原始字节，包括末尾的换行符。原文件请另外保存，操作只包含摘要。
- 每步占一个连续区块，不考虑其他交易、出块收入或分支切换。报告列出发送方、序号、手续费、初始扣款和操作后余额。出售收入和合约付款也会影响净余额。首次执行失败时停止，仅回滚当前步骤，保留先前的内存状态。手续费只统计成功步骤。各步骤是独立交易，无法保证全部上链或跨步骤原子结算。

## 用测试回执生成后续请求

在生成请求前，将示例中的地址、余额、序号和首个高度替换成临时测试账户的实际值。使用新计划和新文件名，每个区块仅执行一步。使用独立的出块地址，避免计划中的账户收到出块收入。若整份计划演练失败，工具拒绝生成任何草稿。

1. 运行报价命令或在同一网络的本机工作台选择“载入请求”。人工核对发送方、条款、代码、序号和费用。草稿只包含网络和操作，签名方由本地钱包决定。每次签名均需单独在终端核对。
2. 确认第一笔交易后，在包根目录运行上方第二组命令。请将 TXID 替换成第一笔已确认交易的标识，并使用本地临时节点路径。新建回执目录，重定向时禁止覆盖文件。
3. 后续完整命令行回执按 2.json、3.json 等顺序保存。生成后续草稿时须提供全部前序回执。工具核对确认状态和预期高度，验证 ML-DSA-87 签名、网络、发送方、序号、费用、标识和完整操作，再用已签名交易的标识替换步骤引用。工作台草稿不会包含模拟标识。
4. 完成后运行 `node asset-kit.mjs match assets.json receipts`。此命令只核验已签名操作。交易签名不能证明区块归属或确认次数。请通过独立节点核对当前分支，并按 [README.md](README.md) 重放账本。分支或计划高度变化时，先停止并检查状态。

计划和单个回执文件上限均为 64 KiB。example 和 draft 命令只写新文件。退出码 0 表示成功，1 表示输入无效、回执不匹配或文件错误，2 表示 demo 或 check 模拟被拒绝。

运行上方 JavaScript 示例时，使用新进程并在首次导入协议模块前选定 0.7。仅使用公开测试数据。后续步骤调用 `draftStep(plan, number, orderedPriorReceipts)`，完整核对使用 `matchReceipts(plan, orderedReceipts)`，回执按步骤排序。
