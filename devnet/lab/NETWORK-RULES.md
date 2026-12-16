# QBX Core economic and consensus rules

## Scope and reproducible review

This release candidate defines private Core 0.6 payments and Core 0.7 actions. Each profile is a separate ledger. Web 0.5 is also separate. No public chain ID, mainnet genesis, balance migration, launch allocation or activation exists here. Test units have no monetary value.

Use a trusted checkout or a verified, unmodified kit. Run from its root with Node.js 24.24.0. Select 6 for Core 0.6 or 7 for Core 0.7. The optional block height defaults to 1. Height 0 represents genesis. The tool reads the local protocol, VM and release checker. It never opens a wallet, contacts a peer or writes node data.

```sh
node network-rules.mjs 6 210001
QBX_PROFILE=velocity node network-rules.mjs 6 6930001
node --test test/network-rules.test.mjs
```

For Core 0.7, compare the policy at the first fee-only height against an independently recorded digest for the same version and profile. Set EXPECTED to the reviewed lowercase hex digest before running.

```sh
QBX_PROFILE=standard node network-rules.mjs 7 6930001 --expect "$EXPECTED"
```

- The command reuses `release-check.mjs spec` to reconstruct genesis and verify all paying heights against an integer schedule. It prints decimal strings for large amounts. `atHeight` reports cumulative issuance through that block and the remaining scheduled supply. It uses no balance data.
- `rulesSha256` hashes the compact UTF-8 bytes of `JSON.stringify(report.rules)` in emitted key order without a trailing newline. It binds the test chain, profile, rule tables, fee vectors and SHA-256 hashes of protocol.mjs and vm.mjs. A new height leaves it unchanged. An unexpected digest returns a nonzero exit code. This comparison covers a subset of the kit. Use [RELEASE.md](RELEASE.md) for whole-kit signatures and evidence.
- `mainnetReady` always stays false. The report never assigns a production genesis. An accepted digest cannot authorize an upgrade or launch.

## Issuance and producer income

Genesis starts at height 0 with zero work, zero supply and no premine. One QBX equals 100,000,000 atoms. At positive height h the subsidy is floor(5,000,000,000 / 2^floor((h−1)/210,000)) atoms. The block producer receives the subsidy plus that block's fees after transactions execute in order. Only the subsidy increases QBX supply.

| Heights | Subsidy per block | QBX issued through last height |
| --- | ---: | ---: |
| 1–210,000 | 50 QBX | 10,500,000 |
| 210,001–420,000 | 25 QBX | 15,750,000 |
| 6,720,001–6,930,000 | 1 atom | 20,999,999.9769 |
| 6,930,001 onward | 0 | 20,999,999.9769 |

The table shows selected milestones. The report provides all 33 paying eras. Rounding leaves 2,310,000 atoms below the 21,000,000 QBX cap. There is no final top-up. Core 0.6 pays zero transaction fees. After the last subsidy its producer gets zero. On 0.7 an empty block then pays zero and a block containing one 1 QBX payment pays 268 atoms. The latter is a transfer from the sender.

## Timing and capacity

The model below counts floor(31,536,000 / target seconds) blocks during 365 days, assuming the first block arrives after one target interval. These are hypothetical issuance totals. Actual issuance follows block height. Faster testing changes how soon subsidies fall even when the total supply is identical.

| Profile / 模式 | Target / 目标秒数 | Clock lead / 时钟超前秒数 | Max tx / 交易上限 | Max KiB / 区块上限 | Blocks in model / 模拟区块数 | QBX issued / 模拟发行量 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standard | 600 | 120 | 32 | 480 | 52,560 | 2,628,000 |
| capacity | 600 | 120 | 64 | 960 | 52,560 | 2,628,000 |
| rapid | 30 | 6 | 64 | 960 | 1,051,200 | 20,345,625 |
| velocity | 10 | 2 | 64 | 960 | 3,153,600 | 20,999,364.619332 |

The standard profile is the default. Keep existing nodes on their original profile. Both transaction count and encoded block bytes must fit. The local 256-entry pending pool is a node policy. It does not change issuance or block validity.

## Consensus and replay

- Genesis commits to the chain ID and parameters via SHA3-512. Each block links to its parent, increments height by one and advances time by at least one second without exceeding the validating clock plus the allowed lead. The ordered SHA3-256 Merkle tree duplicates an unpaired final node.
- The SHA3-512 header proof requires the specified number of leading zero bits. Start at 12 bits. Each 16-block window uses the time between its first and last blocks, with a target of 15 intervals. For the next block increase difficulty by one bit below half the target or reduce by one above twice the target. Equality keeps it unchanged. Clamp to 10–16 bits. These are experimental work limits.
- A valid block adds 2^bits units of work. Prefer greatest cumulative work, then the lower hexadecimal tip ID. Receipts can disappear after a branch change. Recheck the agreed tip and replay an export with verify.py against an independently obtained checkpoint from the same chain.
- ML-DSA-87 signs the ordered JSON array for the chain and payment or action domain. The sender must have enough balance and present its exact next nonce, starting at zero. Successful inclusion increments it by one. Checked addresses include the network prefix and checksum. A raw address omits that protection. Use new disposable identities for each network.

## Fees and assets in Core 0.7

The fee in atoms equals 100 + 2 × compact ASCII action bytes, plus 1,000 for token, collection or deploy, or 640 for call. Other actions have no surcharge. A pay, buy or fund also debits the specified QBX value. A payment of 100,000,000 atoms uses an 84-byte action and costs 100,000,268 atoms including fees. Changing the number of digits can change the fee. The report's 17 vectors illustrate fee calculation and debit, without executing the actions or asserting ownership.

Actions are limited to 512 bytes. A QBX-20 token starts with a positive supply and 0–8 decimals. Burning reduces that asset's supply. A QBX-721 collection has a positive mint count limit. Only its issuer can mint a unique positive serial within that count budget. Serial values need not be consecutive. Token quantities, caps and serials are safe integers up to 9,007,199,254,740,991. Offers lock units or an NFT until purchase at the exact price or cancellation by the seller. VM1 has 1–64 instructions, stack depth up to 16, eight storage slots and no jumps or nested calls. Invalid execution rejects the transition.

## Decisions before any public release

Keep the private schedule as a reference for review. A human decision is still required on the precise issuance and allocation, initial work and timing, fee policy after subsidies, permitted VM and asset operations, unique genesis and replay domain. Record upgrade authority, activation criteria, compatibility and rollback boundaries separately. No values here allocate production funds or set a launch date.

For private upgrades, pin the approved kit and network, verify signatures and checksums, preserve a stopped-node backup, compare checkpoints, then rehearse one node before proceeding. On mismatch halt and use the exact compatible binary and backup in isolation for recovery. Never downgrade a live database in place or copy a private identity to an active second peer. Preserve review evidence for the exact genesis and signed manifest. Independent audit, key custody, operator diversity, sustained load and recovery, and upgrade governance each require external review.

---

# QBX 核心经济与共识规则

## 适用范围与复核

本候选版本仅适用于私有测试。核心版 0.6 处理支付，0.7 处理操作。各模式与网页版 0.5 使用独立账本。没有设置主网标识、创世区块、余额迁移、初始分配或激活机制。测试单位没有货币价值。

使用可信源码或已验证的原始软件包，在根目录通过 Node.js 24.24.0 执行上方命令。核心版 0.6 选 6，0.7 选 7。默认查询高度为 1，高度 0 是创世区块。工具只读取本机规则与验证程序，不访问钱包、节点或网络，也不写入节点数据。

- 程序调用 `release-check.mjs spec` 重建创世区块，以独立整数公式核对所有有补贴的高度。大额数字使用十进制字符串。`atHeight` 给出该高度结束时的累计发行量与剩余计划发行量，不读取余额。
- `rulesSha256` 按输出键顺序对 `JSON.stringify(report.rules)` 的紧凑 UTF-8 字节计算 SHA-256，末尾没有换行。范围包括链、模式、规则表、手续费示例和两个源码文件 protocol.mjs 与 vm.mjs 的摘要。查询其他高度时摘要保持不变。将同版本、同模式下独立记录的可信小写十六进制摘要赋给 EXPECTED，再用 `--expect` 复核。不一致时返回非零退出码。整个软件包的签名与审查材料见 [RELEASE.md](RELEASE.md)。
- `mainnetReady` 始终为 false。程序不会设置主网创世区块。摘要匹配不授予升级或启动权限。

## 发行与手续费

创世高度为 0，累计工作量和发行量均为零，无预挖。每个 QBX 等于 100,000,000 个最小单位。首个区块补贴 50 QBX，每 210,000 个区块减半，向下取整到最小单位。前两个周期末累计发行量分别为 10,500,000 和 15,750,000 QBX。最后一个有补贴的周期为高度 6,720,001 至 6,930,000，每块补贴一个最小单位。共 33 个有补贴周期，累计发行 20,999,999.9769 QBX，比 2,100 万上限少 2,310,000 个最小单位。差额不会补发。

区块内的交易依次执行，随后出块者获得补贴和手续费。仅补贴增加发行量。从高度 6,930,001 开始，0.6 的出块收入为零。0.7 的空块收入也为零，此时若区块仅有一笔 1 QBX 支付，出块者可获得发送者支付的 268 个最小单位。

上方双语表按首个区块在一个目标间隔后产生、每块恰好按时产生的假设，以 31,536,000 秒除以目标间隔并向下取整，计算 365 天的模拟发行量。实际发行取决于高度。缩短间隔会提前减半。默认模式为 standard。已有节点应保留原模式。交易笔数和编码后区块字节数必须同时满足限制。本机待处理池最多容纳 256 笔交易，该节点策略不改变发行量或区块有效性。

## 共识和重放

创世标识使用 SHA3-512 绑定链标识和参数。新区块必须链接父块，高度加一，时间至少增加一秒，且不超过验证节点时钟加上允许的超前秒数。交易按顺序构建 SHA3-256 默克尔树，每层若有落单的末尾节点则复制该节点配对。

区块头的 SHA3-512 哈希必须满足规定的前导零位数。初始难度为 12 位。每 16 个区块比较首尾时间，目标为 15 个目标间隔。用时低于目标一半则下一区块难度加一位，高于两倍则减一位，边界相等时不变。范围限制在 10 至 16 位，仅适用于本次实验。每块增加 2 的难度位数次方个工作量单位。优先选择累计工作量最大的分支，平局时选择链顶十六进制标识较小的一方。分支切换可能撤销回执。请核对链顶，并使用 verify.py 和独立取得的同链检查点重放导出记录。

ML-DSA-87 签名覆盖带有链标识及支付或操作域的有序 JSON 数组。发送者必须有足够余额，交易序号从零开始，每次成功入块后加一。带校验码的地址包含网络前缀和校验码，原始地址不含这项保护。每个测试网使用独立的临时身份。

## 0.7 版资产与虚拟机

手续费以最小单位计算，基础值为 100，加上紧凑 ASCII 操作字节数的两倍。token、collection 和 deploy 额外收取 1,000，call 额外收取 640。pay、buy 和 fund 另扣指定的 QBX 金额。转账 1 QBX 的操作占 84 字节，含手续费共扣除 100,000,268 个最小单位。金额位数变化可能改变费用。报告中的 17 个示例仅展示费用与扣款计算，不执行操作或确认所有权。

操作最多 512 字节。QBX-20 初始数量为正，小数位数为 0 至 8，销毁会减少该代币供应。QBX-721 集合设有正整数铸造数量上限，仅发行者可在数量额度内铸造未使用的正整数序号，序号无需连续。代币数量、集合上限及序号最多为 9,007,199,254,740,991。挂单会锁定代币或 NFT，直至按准确价格成交或卖家取消。VM1 允许 1 至 64 条指令，栈深度最多 16，存储槽 8 个，不支持跳转或嵌套调用。执行无效时拒绝状态变更。

## 正式发布前的决策

私有测试的发行计划仅供评审。正式发行与分配、初始难度和时间参数、补贴结束后的手续费政策、虚拟机及资产操作范围、独立创世区块和签名域仍需人工决定。另行记录升级授权、激活条件、兼容性与回退边界。这里没有分配真实资金或设定上线日期。

私网升级前先固定获批的软件包和网络，验证签名及校验和，停机备份并核对检查点。先在单个节点演练，再决定是否继续。遇到不一致应停止升级，隔离后用匹配版本和备份恢复。禁止直接降级正在运行的数据库，或将同一私有身份复制到第二个运行中的节点。审查材料应绑定具体创世标识和已签名清单。独立审计、密钥保管、运营方多样性、持续负载与恢复及升级治理均需外部审核。
