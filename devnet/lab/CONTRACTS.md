# QBX Studio · Core 0.7.0

**Private devnet only. No real funds. Experimental and unaudited.** English first. 简体中文见下方。

Core 0.7 runs on QBX-devnet-v7 with its own genesis, addresses, test wallets, signed actions and ledger. Do not mix 0.5 or 0.6 directories, wallets or balances with this chain. These are native QBX interfaces. Solidity, EVM, ERC approvals and cross-chain transfers are unsupported. Payment and action signatures use ML-DSA-87. Transport defaults to P-256 certificates. New hybrid rosters use ML-DSA-87 and X25519MLKEM768. The system has no blanket guarantee of quantum resistance.

## Private test guides · 私有测试指南

[VM1 editor and local simulation · VM1 编辑器与本地模拟](VM-EDITOR.md)

[Upgrade and recovery · 升级与恢复](UPGRADE.md) · [Economic rules · 经济规则](NETWORK-RULES.md) · [Read API · 只读接口](openapi.json) · [Client example · 客户端示例](examples/read-core.mjs) · [Performance · 性能测试](PERFORMANCE.md) · [Asset simulator · 资产模拟器](ASSET-KIT.md)

[Hybrid TLS · 混合通信](TRANSPORT.md) · [Block capacity · 区块容量](CAPACITY.md) · [Rapid · 快速模式](RAPID.md) · [Velocity · 极速模式](VELOCITY.md) · [Monitor · 节点监控](MONITOR.md) · [Receipt agreement · 回执一致性](OBSERVATIONS.md) · [Local explorer and SDK · 本机区块浏览器与开发工具](API.md) · [Operator reports · 节点报告](FLEET.md) · [Release verification · 版本验证](RELEASE.md) · [Portfolio · 资产组合](PORTFOLIO.md) · [VM toolkit · 合约工具](CONTRACT-KIT.md)

## Start a three-node sandbox

Use Linux with Node.js 24.24, Python 3.12 and OpenSSL 3.5. Use a regular account, a local disk and a new directory. No npm dependencies, servers or public connections are needed. Compare the ZIP checksum with a trusted copy. The distributed digest is unsigned.

```sh
sha256sum -c QBX-Core-0.7.0.sha256 &&
unzip -n QBX-Core-0.7.0.zip &&
cd QBX-Core-0.7.0 &&
node qbx7.mjs doctor &&
node --test test/contracts.test.mjs &&
node qbx7.mjs sandbox demo
```

1. Set a new disposable passphrase, 12–256 characters, in the terminal. The test wallet is encrypted with scrypt and AES-256-GCM. The three peers use loopback ports 47100–47102. For another range, supply the first port after a new directory name. Open the printed local URL on the same machine. Do not forward the port.
2. Click **Mine one test block** once to give your new wallet a test balance. No automatic mining runs. The private website and standalone HTML in draft mode can only prepare unsigned requests. Choose **Load request** locally to import the JSON or fill out the form directly.
3. Choose **Tokens → Create token**, set name, symbol, decimals and initial supply in smallest units. Check the preview and total debit. Click **Review in terminal**. Read the actual action, sender, nonce and fee there. Enter the test passphrase in that terminal to sign or submit a blank line to cancel. Never enter private keys or passwords on a web page. A pending ID is not a confirmation.
4. Mine another block on demand. Refresh **Confirmed state**. The creation transaction ID is the permanent asset, contract or listing ID. Copy its 64 lowercase hex characters. Names and symbols need not be unique. Check the ID and issuer. Example supply 100000000 with two decimals displays 1000000.00 units.
5. For NFTs create a capped collection, confirm, then mint a positive unique serial to a raw v7 address. Only the issuer mints. Metadata is represented by its SHA-256 digest. Store the file separately. Transfers clear delegated control. For tokens, delegated spending checks the existing allowance and cannot exceed its remaining value. Burning reduces supply permanently.
6. For contracts, deploy the owner counter, confirm and copy its ID. Call with A set to 5 and B set to 0. Confirm and inspect slot 0. Review code before funding. Deposits may be permanently unavailable if no instruction can release them. Do not send QBX to the ID as a payment. Use **Deposit into contract**.
7. For trading, list token units or an NFT at a fixed total price in QBX base units. Confirm before the buyer acts. The ledger locks the asset. A different wallet can buy the whole lot at the exact price. Only the seller can cancel. Settlement and fees are atomic. There is no order matching engine or liquidity pool.
8. Stop with Ctrl+C. Restart using the same sandbox command. Use **Refresh** after blocks or other peers' actions. Results can change after a branch switch. A state page has at most 64 items. Compare height and hash when paging. If either changes, start again.

### If a prerequisite arrives late

A peer may receive a delegated transfer before the approval. At the same chain tip, peers advertising the same transfer share a limit of three retries after changes to the contract entries it read. A reconnect keeps this limit if another source is still advertising the transfer. Repeated announcements alone do not trigger retries. If a body is still in transit after 750 ms, the node can request it from another source. If the action is still missing, compare the tips, allowance and receipts before signing again.

### After a branch change

When a node switches branches, a previously confirmed action can become pending again. A node selects candidates across senders, then rechecks displaced actions in block order before the remaining pending actions. This preserves valid sequences such as an approval followed by another wallet's delegated transfer. A conflicting nonce, changed contract state, insufficient balance or the 256-action queue limit can still prevent recovery.

If more than 256 candidates compete for space and some fail validation, the node considers up to 32 extra candidates. It replays the combined list once in the original order, reserving room for actions that passed the first check. The queue still holds at most 256 actions. An earlier prerequisite can return while a later action stays out. Check each receipt separately.

Wait for the peers to agree on the block hash. Run `node qbx7.mjs receipt demo/node1 TXID` for each step in order. If a receipt is unknown, check the issuer, current allowance, ownership or listing before signing a replacement. A matching name alone cannot identify an asset. Keep the original creation ID.

### Second wallet and independent checks

In another terminal from the kit folder, create a second wallet and open its own local Studio. Mine a test block to the second wallet or transfer test QBX from the first. Use raw addresses for Studio. The CLI send command also accepts checksummed qbx7 addresses. Allow all three peers to synchronize before verifying.

```sh
node qbx7.mjs wallet second.qwallet
node qbx7.mjs studio demo/node2 second.qwallet
```

Run the following checks from a separate terminal. Use fresh export and checkpoint filenames each time. The verifier checks signatures using OpenSSL and independently replays the VM, fees, balances and asset registry in Python. Use a checkpoint you trust. Checkpoints are unsigned.

```sh
node qbx7.mjs status demo/node1
node qbx7.mjs audit demo/node2
node qbx7.mjs state demo/node1
node qbx7.mjs state demo/node1 offer:
node qbx7.mjs checkpoint demo/node2 tip.json
node qbx7.mjs export demo/node1 ledger.jsonl
python3 verify.py --contracts ledger.jsonl --tip tip.json
```

To submit an exported draft using only the CLI, run `node qbx7.mjs quote request.json` then `node qbx7.mjs apply demo/node1 demo/studio.qwallet request.json`. Check with `node qbx7.mjs receipt demo/node1 TXID`. The sandbox requires its original wallet for the same address. Ledger backups contain plaintext history, independent of encrypted wallets. Never restore over existing data. The local profile uses small proof targets and fixed peers, with no production deployment or real value.

## Action reference · 操作参考

Requests are JSON objects with exactly two keys. Use the same structure in both languages.
请求仅含以下两个字段。两种语言使用相同的格式。

```json
{"network":"QBX-devnet-v7","action":["token","Aurora","AUR",2,100000000]}
```

| Operation · 操作 | Ordered arguments · 参数顺序 |
|---|---|
| pay · 转账 | recipient, QBX units |
| token · 创建代币 | name, symbol, decimals, supply |
| transfer · 转移代币 | token ID, recipient, units |
| burn · 销毁 | token ID, units |
| approve · 设置额度 | token ID, spender, existing limit, new limit |
| spend · 使用额度 | token ID, owner, recipient, units |
| collection · 创建系列 | name, symbol, maximum item count |
| mint · 铸造 | collection ID, serial, recipient, SHA-256 |
| delegate · 授权转移 | collection ID, serial, delegate (owner to revoke) |
| move · 转移藏品 | collection ID, serial, recipient |
| deploy · 部署 | name, instruction array |
| fund · 存入 | contract ID, QBX units |
| call · 调用 | contract ID, A, B |
| sell · 出售代币 | token ID, units, total QBX price |
| list · 出售藏品 | collection ID, serial, total QBX price |
| buy · 购买 | listing ID, exact total QBX price |
| cancel · 取消 | listing ID |

Use unsigned safe integers. One QBX is 100000000 base units. Action arguments, fees, network, public key and nonce are signed. The fee is 100 units plus two per byte of the compact ASCII action array. Add 1000 for token, collection or deploy and 640 for call. All fees go to the block producer. A failed action makes the whole block invalid. No fee is collected for an invalid block.

**VM 1** has 8 persistent unsigned integer slots, a 16-value stack and up to 64 straight-line instructions per call. The action array is limited to 512 bytes. No loops, recursion, network, arbitrary JavaScript or nested contracts. Values range from 0 to 9007199254740991. Deployments cannot be edited or upgraded. Static validation checks stack bounds and requires an empty final stack and at least one write or payout. Runtime failure discards all changes.

- Integers, A, B, HEIGHT, OWNER (caller is creator), FUNDS and GET0…GET7 push a value. DUP copies the top. SET0…SET7 consume one value.
- ADD, SUB, MUL, MIN, LT and EQ consume two values, left then right in expression order. Comparisons return 0 or 1. ASSERT consumes a value and rejects zero. RELEASE pays the caller, REFUND pays the creator. Both consume a base-unit amount from the stack and debit the contract. Payouts have no automatic access control. Include explicit authorization in the program.
- Owner counter example: `["OWNER","ASSERT","GET0","A","ADD","SET0"]`. The owner withdrawal program is `["OWNER","ASSERT","A","RELEASE"]`.

## 简体中文 · 启动与操作

仅限私有开发测试网络。无实际价值，未经独立安全审计。0.7 版使用独立的创世区块、钱包、地址和账本，禁止混用 0.5 或 0.6 版数据。仅支持 QBX 原生接口，不兼容 Solidity、EVM 或跨链资产。操作使用 ML-DSA-87 签名。节点通信证书默认使用 P-256 算法，新建混合模式集群可使用 ML-DSA-87 和 X25519MLKEM768，不能保证整个系统抵御量子攻击。

1. 以普通用户身份，在 Linux 新目录中准备 Node.js 24.24、Python 3.12 和 OpenSSL 3.5。按上方第一组命令校验、解压和测试。校验文件未签名，请与可信来源比对。无需公网、购买服务器或安装 npm 依赖。
2. 在终端创建 12 至 256 个字符的测试口令。钱包使用 scrypt 和 AES-256-GCM 加密。三个本机节点使用 47100 至 47102 端口。可在新目录名后指定其他起始端口。在同一台计算机打开终端打印的本机地址，不要转发端口。
3. 点击“挖出一个测试区块”获取测试币，不会自动挖矿。网站草稿模式只生成未签名的 JSON 请求。在本机工作台点击“载入请求”导入草稿，或直接填写表单。选择“代币”并创建代币。供应量为最小单位，例如 100000000 配合两位小数显示为 1000000.00。
4. 核对金额与手续费，点击“在终端核对”，再次确认实际操作、发送方、序号和费用。只在终端输入口令，直接回车可取消。不要在网页输入私钥或口令。待处理并非已确认。再次手动生成区块并刷新已确认状态。创建交易的 ID 即资产、合约或挂单 ID。名称和代号可重复，请核对完整 ID 和发行人。
5. 创建有上限的藏品系列，确认后由发行人铸造，序列号须为系列内唯一的正整数。填写接收人的 64 位小写十六进制地址。元数据仅保存 SHA-256 摘要，原文件需另存。转移后授权自动清除，填写本人地址可撤销授权。代币额度需核对旧额度，支出不能超过剩余额度。销毁会永久减少供应量。
6. 部署“仅创建者可累加”合约。确认后复制 ID，使用参数 A 为 5、B 为 0 调用。确认后检查存储槽 0。存入前请检查合约指令，若没有可用的释放路径，资金将永久锁定。请使用“向合约存入资金”，不要向合约 ID 直接转账。
7. 出售代币或藏品时按 QBX 最小单位填写总价。确认后资产锁定，另一钱包可按准确总价全部购买，只有卖方可取消。结算与费用同时生效。没有自动撮合或流动性池。可在另一终端执行上文第二组命令，为第二个节点创建钱包和工作台。
8. 三个节点同步后，在独立终端运行上文核验命令，每次使用新文件名。Python 和 OpenSSL 可独立重放签名、合约、费用和余额，检查点未签名，请核实来源。状态每页最多 64 条，若区块高度或哈希已变化，请从头查看。分支切换可能改变确认结果。按 Ctrl+C 停止，再用原命令重启。账本快照为明文，钱包需单独保管，禁止覆盖已有数据。
9. 无需网页也可执行 `node qbx7.mjs quote request.json` 查看费用，执行 `node qbx7.mjs apply demo/node1 demo/studio.qwallet request.json` 签名提交，并使用 `node qbx7.mjs receipt demo/node1 TXID` 查询回执。

所有金额均使用安全整数，一亿个最小单位等于 1 QBX。签名包含网络、公钥、操作、费用和序号。每次基础费用为 100，紧凑 ASCII 操作数组每字节另收 2。创建代币、系列或部署合约加收 1000，调用加收 640。费用归出块者。失败操作会使整个区块无效，无效区块不收费。

虚拟机提供 8 个持久存储槽，栈深度上限 16，最多 64 条顺序指令，操作数组不超过 512 字节。整数范围为 0 至 9007199254740991。没有循环、递归、网络调用、任意脚本或跨合约调用。部署后不可修改。程序结束时栈必须为空，且需包含写入或支付指令。失败时全部回滚。

整数、A、B、HEIGHT（高度）、OWNER（调用者是否为创建者）、FUNDS（合约余额）和 GET0 至 GET7 入栈。DUP 复制栈顶，SET0 至 SET7 写入并弹出数值。ADD、SUB、MUL、MIN、LT、EQ 分别执行加、减、乘、取最小值、小于、等于，比较返回 0 或 1。ASSERT 遇零拒绝执行。RELEASE 向调用者支付，REFUND 向创建者支付。两者都会扣减合约余额，需在代码中明确设置授权检查。


### 前置操作延迟到达时

节点可能先收到代扣转账，随后才收到授权。链顶不变时，通告同一笔转账的多个来源共享三次重试机会。只有该操作读取过的合约状态项发生变化才会触发重试。如果其他来源仍在通告该转账，重新连接不会重置次数。仅重复通告不会触发重试。若等待 750 毫秒后仍未收到交易内容，节点可改向其他来源请求。如果操作仍未出现，请先核对链顶、授权额度和回执，再决定是否重新签名。

### 分支切换后的核对

节点切换分支后，已确认的操作可能重新进入待处理队列。节点先从各发送方选取候选操作，再按原区块顺序复核被替换分支上的操作，最后按原顺序复核剩余的待处理操作。这样可以保留仍然有效的依赖关系，例如先授权，再由另一钱包使用额度。若序号冲突、合约状态变化、余额不足或超过队列的 256 项上限，部分操作仍可能无法恢复。

候选操作超过 256 项且有操作未通过验证时，节点最多再考虑 32 项。节点按原顺序将合并后的候选列表重新执行一次，并为首轮验证通过的操作预留位置。队列上限仍为 256 项。前置操作可能已恢复，而后续操作仍未入队。请逐项核对回执。

等待节点的链顶哈希一致后，按顺序对每一步运行 `node qbx7.mjs receipt demo/node1 TXID`。如果回执为未知，请先核对发行人、当前额度、所有权或挂单，再决定是否重新签名。请保存原始创建交易 ID，不能仅凭同名判断资产。

## Private cluster rehearsal / 私有集群演练

Use a disposable local cluster in discovery mode with three or more members and at least one test block. Pause submissions. Run `node qbx7.mjs rehearse ROOT` from the kit directory. ROOT contains all local node folders. The command reads each node's local control endpoint. Do not copy identities from separate hosts for this test.

- Exit 0 means the private check passed. All configured members agreed on the tip and pending ID set. Reciprocal links would keep the graph connected after any one member is removed. Each node replayed its ledger, and the final sample matched the first.
- Exit 2 means the check did not pass. Read the reasons, restore missing peers, allow synchronization to finish or fix the topology, and rerun. A line with one critical relay cannot pass. Exit 1 indicates an execution or configuration error.
- Replay can temporarily pause the member being checked. Schedule this during a quiet period. This test does not authorize public access, change consensus, start mining or enable a mainnet.

请在本地使用一次性测试集群，开启节点发现，至少启动三个节点并生成一个测试区块。暂停提交交易，在软件包目录运行 `node qbx7.mjs rehearse ROOT`。ROOT 包含各节点的本地目录。请勿从不同主机复制身份文件来执行此测试。

- 退出码 0 表示私有检查通过。所有节点的链顶及待处理交易编号集合一致。双向连接图在移除任意一个节点后仍可保持连通。各节点均完成账本重放，前后两次采样一致。
- 退出码 2 表示未通过。请查看原因，恢复离线节点，等待同步完成或调整拓扑后重试。依赖单个中继的线形网络无法通过。退出码 1 表示执行或配置错误。
- 重放时被检查的节点可能短暂停顿，请在空闲时运行。这项测试不会授权公开访问、修改共识、启动挖矿或启用主网。
