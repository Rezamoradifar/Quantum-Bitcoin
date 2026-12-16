# QBX · Consensus proposal 2 · 16 December 2026

## English

This is a proposal for a future public chain. All current networks remain private, with their original schedules. No switch, account, public chain ID or genesis is created. The operator has not approved any allocation or launch. Revision 2 retains the supply schedule in revision 1. Its target and clock settings are numerical test inputs. Approval and production measurements are outstanding.

### Supply and timing

Start at zero. No premine, founder allocation, test balance conversion, reserve or special minting key. One QBX contains 100,000,000 atoms. Cap issuance at 21,000,000 QBX. There is no tail subsidy. Supply follows block height, so the dates of future halvings are unknown.

The proposal targets 10 seconds per block. Spread the existing 600-second reward across 60 blocks. Halve the group reward after every 12,600,000 blocks, approximately four years if the target holds. Resolve rounding in integer atoms with one deterministic formula. Each group of 60 pays exactly the same total as one Standard block in the same era.

For positive height h, use the following equations.

    E = floor((h - 1) / 12600000)
    j = h - E * 12600000
    R = floor(5000000000 / 2^E)
    subsidy(h) = floor(j * R / 60) - floor((j - 1) * R / 60)

Use arbitrary precision integers. Set the subsidy to zero for E at least 33. At genesis the subsidy and fees are zero. Credit the producer after applying all actions. The first three rewards are 83,333,333, 83,333,333 and 83,333,334 atoms. Some individual blocks in late eras pay zero before subsidies end. Height 415,800,000 earns the final atom. Total issuance is 20,999,999.9769 QBX. The remaining 0.0231 QBX below the cap is never issued.

At exact target spacing, 365 days would produce 3,153,600 blocks and issue 2,628,000 QBX. The current Velocity test schedule would issue 20,999,364.619332 QBX in that same model. Keep Velocity isolated. Do not copy its per-block reward onto a public network.

### Validation and fees

Use a distinct signed network domain and an empty ledger. Require ML-DSA-87 signatures, canonical action encoding, the exact next sender sequence, sufficient confirmed funds and ordered execution. Reject an invalid block in full. Retain the SHA3-256 ordered transaction tree. For initial evaluation, model up to 64 transactions and 983,040 encoded bytes per block and 512 bytes per action. Both block limits apply. At target timing this permits at most 6.4 transactions per second on average before byte constraints. This figure is a design limit.

Model Core 0.7 fees in atoms. Charge 100 plus twice the encoded action length, then add 1,000 for token creation, collection creation or program deployment, or 640 for a program call. The producer receives these fees. They never increase supply. After subsidies end, an empty block earns zero. The initial evaluation covers the 17 native actions and the bounded VM1 interpreter only. Keep permanent asset IDs separate from display symbols. Independent replay of every supported action is a prerequisite for inclusion.

### Difficulty and branch choice

Use the full SHA3-512 digest as an unsigned big-endian integer. A digest is eligible exactly when it is below T. Both T and block IDs use 128 lowercase hexadecimal characters with leading zeroes. The model starts with T = 2^488 and bounds it between 2^256 and 2^492 inclusive. These are simulation settings. The production target remains unset.

Height zero supplies the reference timestamp and zero work. Timestamps and heights are integers from 0 to 9,007,199,254,740,991. Use Unix seconds for time. A child must advance height by one and exceed the parent's timestamp by at least one second. A receiver defers an otherwise eligible block more than five seconds ahead of its own clock and retries later. A difference of exactly five seconds passes this check.

Apply the parent’s next target to the entire current block. At each positive height h divisible by 120, compare the last 120 intervals on that branch. The first interval starts at height zero. The new target first applies to h + 1. All other heights keep the same target. Use integer arithmetic with unlimited intermediates.

    clamp(x, low, high) = min(high, max(low, x))
    elapsed = time[h] - time[h - 120]
    span = clamp(elapsed, 600, 2400)
    nextT = clamp(floor(T * span / 1200), 2^256, 2^492)
    blockWork = floor(2^512 / T)
    chainWork = parentWork + blockWork

At a steady ten seconds the target stays unchanged. At five seconds the next threshold halves, so expected work doubles. Recompute from the common ancestor after a branch change. Keep clock deferral separate from permanent invalidity. The comparison uses validated branches only, with no automatic finality at a fixed depth. Choose more cumulative work. With equal work choose the smaller numerical tip ID. Identical tips never trigger a switch. In the fixture, a 122-block branch has 2,080,374,784 work units. It wins over 123 blocks with 2,038,431,744 units.

### Difficulty and payout rehearsal

Three offline calculations each cover 26,280 windows of 120 blocks. All end at height 3,153,600 with 2,628,000 QBX issued. Only the reference path takes 365 simulated days. Fees move existing atoms. They do not change the height-based subsidy.

| Relative work rate in equal phases | Simulated seconds | Final window |
| --- | ---: | ---: |
| 1 | 31,536,000 | 1,200 s |
| 1, 3/2, 1/3, 8, 1/8, 1 | 31,678,540 | 1,200 s |
| 1, 1/64, 1 | 63,193,170 | 1,200 s |

At 1/64 of the reference rate, the easing limit prevents a return to ten seconds. The last 8,756 windows of that phase each take 4,800 seconds, averaging 40 seconds per block. After the rate returns, the fifth window meets the target. Production settings remain open. Measure sustained rates on independent machines and review the maximum target before choosing a launch value.

The model divides each window's expected work by the assumed rate. The reference rate is 2^24 work units per ten seconds. Round each window to the nearest second, breaking ties up, with a minimum of 120 seconds. No hashes are searched. Results describe deterministic synthetic time. They provide no measurement of live network speed or endurance. Each history digest covers the height, elapsed seconds, work, next target and issuance at every window, encoded as comma-separated decimal integers followed by a line feed.

Two additional scenarios split 60 blocks before the first halving and the final subsidy. At each split, the earlier 150-block extension loses to a 140-block extension with more work. Recomputing balances from the shared parent replaces 75 modeled payments with 28. In the final scenario the new branch producer receives the last subsidy atom and 7,504 fee atoms. Issuance remains 20,999,999.9769 QBX. These scenarios check accounting and branch selection with synthetic inputs. They do not execute signed transfers.

### Low-rate sensitivity study

This offline study changes no active rule. It compares proposal 2 with three alternatives over 1,920 simulated blocks each. All start at T = 2^488 with a minimum T of 2^256. For a window of N blocks, replace 1,200 seconds in the adjustment formula with 10N and clamp elapsed time to 5N through 20N seconds. The new target applies to the next block. With no new blocks the target cannot adjust.

| Profile | N | Maximum T | Minimum work per block | Time before first ten-second average at 1/64 | Final average at 1/128 |
| --- | ---: | ---: | ---: | ---: | ---: |
| v2 | 120 | 2^492 | 1,048,576 | Never reached | 80 s |
| wide120 | 120 | 2^494 | 262,144 | 42 h | 20 s |
| wide60 | 60 | 2^494 | 262,144 | 21 h | 20 s |
| wide30 | 30 | 2^494 | 262,144 | 10.5 h | 20 s |

At 1/64, each wider profile takes six adjustments to reach a ten-second average. Its easiest block contributes just a quarter of the previous minimum work. At 1/128 even that limit is insufficient. None of these profiles is selected for activation.

The 11 histories per profile include six constant rates (4, 1, 1/16, 1/32, 1/64, 1/128), a return to normal after 960 low-rate blocks at 1/64, an hour without progress after block 600 and alternating half and double rates every 30, 60 or 120 blocks. Each interval has a one-second minimum. Round the sum within each window to the nearest second, with ties rounded up. The pause disturbs two windows. When the rate switches every N blocks, the window averages alternate between 20 and 2.5 seconds. At 30-block switches the 60-block profile meets the average in 31 of 32 windows while the 30-block profile misses all 64. Shorter windows can amplify timing variation.

A separate branch check starts at each profile's maximum T at height 960. The 200-block extension with one-second spacing earns more work than the 240-block extension with 40-second spacing. Work totals omit the shared prefix. Review measured rate changes and reorganization costs across independent machines before narrowing the options. These simulated histories do not measure real network uptime or validate proofs.

### Reproduce the review

From the source root, run these offline commands. The second command sends freshly generated vectors directly to a separate Python arithmetic check. It requires no node history, wallet or running network.

    node --test test/candidate.test.mjs test/candidate-rehearsal.test.mjs
    node review/candidate.mjs | python3 -B review/verify-candidate.py -
    python3 -B review/verify-candidate.py
    node review/rehearsal.mjs | python3 -B review/verify-rehearsal.py -
    python3 -B review/verify-rehearsal.py
    node --test test/difficulty.test.mjs
    node review/difficulty.mjs | python3 -B review/difficulty.py -
    python3 -B review/difficulty.py

The compact UTF-8 JSON of the rules field in review/consensus-proposal-v2.json, with emitted key order and no trailing newline, has SHA-256 digest b20ca113199609d7146ec01bb0e0df592833453c078def61dc57c35d820adc5e. The rule set records the parent rules digest and the Core 0.7 VM source digest. The checks cover 33 eras, 44 adjustments, 12 proof boundaries, six clock cases, four synthetic histories, five fork comparisons and 17 fee examples. The digests used as proof inputs are synthetic. These checks cover arithmetic and rule agreement. They do not measure production hash rate, validate actual block signatures or constitute a security audit.

### Change control

The private 10–16 bit difficulty range remains isolated. Test timing, target limits and reorganization costs across independent hosts before choosing production settings. This model does not implement a public node.

A candidate change must identify its parent specification digest, migration, compatibility tests, checkpoint and activation height. Each operator verifies a separately signed release and decides whether to install it. An in-place software rollback is only appropriate if the persisted state remains compatible. Stop and compare independent checkpoints after a conflicting history. Never use a local backup to reverse a public payment.

Hold activation until the economic proposal, launch identity and genesis, production work settings, key custody, review process and governance have been approved independently. Require reproducible builds, operator diversity, sustained latency and recovery measurements, wallet recovery tests, and an independent implementation of these rules. An automatic update must not activate consensus changes.

## 简体中文

这是未来公链的发行方案，尚未生效。现有网络保持私有，继续使用原有发行规则。方案不会创建启动开关、账户、公链标识或创世区块。运营者尚未批准分配或上线。第二版沿用第一版的发行计划。目标值和时钟参数仅用于模拟，仍需审批和生产环境评估。

### 供应量与出块时间

初始供应量为零。无预挖、创始人分配、测试余额兑换、储备金或特殊增发密钥。每个 QBX 包含 100,000,000 个最小单位。发行上限为 21,000,000 QBX，无永久补贴。发行取决于区块高度，未来减半日期无法预先确定。

目标为每 10 秒出一个区块。把原来 600 秒的补贴分配给 60 个区块。每 12,600,000 个区块将整组奖励减半，按目标间隔计算约为四年。使用上方公式进行整数运算。每连续一组 60 个区块的补贴总额与同一周期的标准模式一个区块相同。

h 为正整数高度，E 为从零开始的周期编号，j 为周期内从 1 开始的区块序号，R 为整组补贴。应使用任意精度整数。E 达到 33 后补贴为零。创世区块的补贴和手续费均为零。所有操作执行后再向出块方记账。前三个区块依次获得 83,333,333、83,333,333 和 83,333,334 个最小单位。发行后期部分区块补贴为零。高度 415,800,000 发放最后一个最小单位。累计发行 20,999,999.9769 QBX，距上限的 0.0231 QBX 不再发行。

按目标间隔，365 天内将产生 3,153,600 个区块并发行 2,628,000 QBX。当前极速测试模式在同一模型中会发行 20,999,364.619332 QBX。必须隔离极速测试网，不应将其单块补贴直接用于公链。

### 验证与手续费

使用独立的网络签名域和空账本。验证 ML-DSA-87 签名、规范化操作编码、发送方下一个序号、可用确认余额和执行顺序。任一操作无效则拒绝整个区块。使用 SHA3-256 有序交易树。初步模型每块最多 64 笔交易、编码后最多 983,040 字节，每项操作最多 512 字节。两个区块上限同时生效。按目标间隔计算，在字节约束生效前每秒平均最多 6.4 笔，仅为设计上限。

采用核心版 0.7 手续费模型。基础费为 100 个最小单位，每个编码字节再加 2 个。创建代币、创建藏品集或部署程序另收 1,000 个，调用程序另收 640 个。手续费归出块方，不增加发行量。补贴结束后空块收益为零。初步范围仅含 17 种原生操作和受限的 VM1 解释器。永久资产标识与显示简称分离。纳入规则前必须独立重放每种操作。

### 难度与分支选择

将完整的 SHA3-512 摘要按大端无符号整数读取。仅当摘要严格小于目标值 T 时才满足工作量条件。T 和区块标识均使用 128 个小写十六进制字符，保留前导零。模拟初始值为 2^488，允许范围为 2^256 至 2^492，包含两个端点。生产网络目标值尚未设定。

高度零提供起始时间戳，累计工作量为零。高度和 Unix 秒时间戳为 0 至 9,007,199,254,740,991 之间的整数。子区块高度须增加一，时间戳至少比父区块增加一秒。若区块时间比接收方的本地时钟超前五秒以上，先暂缓处理，稍后重试。恰好超前五秒可通过时钟检查。

整个当前区块使用父区块指定的下一个目标值。在每个能被 120 整除的正高度 h，按当前分支最近 120 个间隔调整。首次计算从高度零开始。新目标从 h + 1 生效，其他高度保持原值。中间计算使用任意精度整数。

    clamp(x, low, high) = min(high, max(low, x))
    elapsed = time[h] - time[h - 120]
    span = clamp(elapsed, 600, 2400)
    nextT = clamp(floor(T * span / 1200), 2^256, 2^492)
    blockWork = floor(2^512 / T)
    chainWork = parentWork + blockWork

稳定每十秒出块时目标不变。每五秒出块时下个目标减半，预期工作量翻倍。切换分支时从共同祖先重新计算。时钟暂缓不代表永久无效。仅比较通过全部验证的分支，没有固定深度的自动最终确认。选择累计工作量更大的分支。工作量相同时选择链头标识数值更小的分支。链头相同则不切换。示例中，122 个区块的累计工作量为 2,080,374,784，高于另一个 123 个区块分支的 2,038,431,744。

### 难度与收益模拟

三组离线计算各覆盖 26,280 个窗口，每个窗口包含 120 个区块。三组均在高度 3,153,600 时累计发行 2,628,000 QBX。只有基准路径用时恰好为模拟的 365 天。手续费只转移已有的最小单位，不影响按高度计算的补贴。

| 各等长阶段的相对算力 | 模拟秒数 | 最后一个窗口 |
| --- | ---: | ---: |
| 1 | 31,536,000 | 1,200 秒 |
| 1、3/2、1/3、8、1/8、1 | 31,678,540 | 1,200 秒 |
| 1、1/64、1 | 63,193,170 | 1,200 秒 |

当算力降至基准值的 1/64 时，难度已降至下限，平均出块间隔仍无法回到十秒。该阶段最后 8,756 个窗口各用时 4,800 秒，平均每个区块 40 秒。算力恢复后，第五个窗口重新达到目标。生产参数尚未确定。选择启动参数前应在独立主机上实测持续算力，并复核最大目标值。

每个窗口的预期工作量除以假定算力即可求得模拟时长。基准算力为每十秒 2^24 个工作量单位。将时长四舍五入到整数秒，下限为 120 秒。不进行哈希搜索。模拟时间由公式确定，不能用于证明真实网络的速度或稳定性。每个窗口按顺序记录高度、累计秒数、累计工作量、下一目标值和发行总量，以十进制整数编码，使用英文逗号分隔，行末为换行符 LF。每条路径均对全部记录计算摘要。

另外两个场景分别在首次减半及最后一次补贴前 60 个区块产生分叉。两次均由累计工作量更大的 140 个区块分支取代原有的 150 个区块分支。从共同祖先重新计算余额后，原来的 75 笔模拟付款由 28 笔替代。在最后一次补贴的场景中，新分支出块方获得最后一个补贴单位和 7,504 个手续费单位。发行量保持在 20,999,999.9769 QBX。这些场景只用模拟输入核对记账和分支选择，不执行真实签名转账。

### 低算力敏感性分析

本次离线研究未修改任何生效规则。第 2 版提案与三种备选方案分别模拟 1,920 个区块。初始目标值 T 为 2^488，下限为 2^256。窗口长度为 N 个区块时，将调整公式中的 1,200 秒替换为 10N 秒，并将实际耗时限制在 5N 至 20N 秒之间。新目标值从下一个区块开始生效。没有新区块就无法调整目标值。

| 方案 | N | T 上限 | 每个区块的最低工作量 | 在 1/64 算力下首次达到平均十秒前的耗时 | 在 1/128 算力下的最终平均间隔 |
| --- | ---: | ---: | ---: | ---: | ---: |
| v2 | 120 | 2^492 | 1,048,576 | 未达到 | 80 秒 |
| wide120 | 120 | 2^494 | 262,144 | 42 小时 | 20 秒 |
| wide60 | 60 | 2^494 | 262,144 | 21 小时 | 20 秒 |
| wide30 | 30 | 2^494 | 262,144 | 10.5 小时 | 20 秒 |

在 1/64 算力下，三种提高上限的方案均需六次调整才能达到平均十秒。此时最低难度区块的工作量仅为原下限的四分之一。在 1/128 算力下，新上限仍然不足。尚未选定任何方案启用。

每种方案包含 11 条模拟历史。六条采用固定算力倍数（4、1、1/16、1/32、1/64、1/128），一条在以 1/64 算力生成 960 个区块后恢复正常，一条在第 600 个区块后停顿一小时，其余三条每隔 30、60 或 120 个区块交替使用一半和两倍算力。每个区块间隔至少一秒，窗口内的总耗时四舍五入到整秒。停顿影响两个窗口。当算力每 N 个区块切换一次时，窗口平均间隔在 20 秒与 2.5 秒之间交替。每 30 个区块切换一次时，60 个区块的方案有 31 个窗口达标，共 32 个窗口。30 个区块的方案共 64 个窗口，均未达标。缩短窗口可能放大出块时间的波动。

分支测试从高度 960 和各自的 T 上限开始。间隔一秒的 200 个区块比间隔 40 秒的 240 个区块累积了更多工作量。统计时排除共同历史。缩小备选范围前，需在独立设备上测量算力变化并评估链重组成本。模拟历史无法衡量真实网络的持续运行时间，也不验证工作量证明。

### 复现评审

请从源码根目录执行以下离线命令。第二条命令把刚生成的向量直接交给独立的 Python 算术检查程序。无需节点历史、钱包或运行中的网络。

    node --test test/candidate.test.mjs test/candidate-rehearsal.test.mjs
    node review/candidate.mjs | python3 -B review/verify-candidate.py -
    python3 -B review/verify-candidate.py
    node review/rehearsal.mjs | python3 -B review/verify-rehearsal.py -
    python3 -B review/verify-rehearsal.py
    node --test test/difficulty.test.mjs
    node review/difficulty.mjs | python3 -B review/difficulty.py -
    python3 -B review/difficulty.py

文件 review/consensus-proposal-v2.json 的 rules 字段按输出顺序编码成紧凑 UTF-8 JSON，末尾无换行。其 SHA-256 摘要为 b20ca113199609d7146ec01bb0e0df592833453c078def61dc57c35d820adc5e。规则中保留了上一版规则和核心版 0.7 虚拟机源码的摘要。检查涵盖 33 个发行周期、44 个难度调整样例、12 个工作量边界样例、六个时钟样例、四段模拟历史、五次分支比较和 17 个手续费样例。工作量输入使用模拟摘要。上述检查用于核对计算和规则一致性，不能用于测量生产算力、验证真实区块签名或替代安全审计。

### 变更管理

私有测试网的 10 至 16 位难度范围保持隔离。选择正式参数前，需在独立主机上实测时间、目标值边界和分支重组成本。此模型不包含公链节点。

变更提案需要记录上一版规则摘要、迁移步骤、兼容性测试、检查点和生效高度。各运营者应独立验证签名版本，自主决定是否安装。只有持久化状态仍兼容时才适合原地回退。发现历史冲突时，应暂停操作并核对独立检查点。不得利用本地备份撤销公链支付。

发行方案、网络标识、创世区块、生产工作量参数、密钥保管、审查流程和治理机制均需独立批准。上线前还需要可复现构建、独立运营者、持续延迟及恢复测试、钱包恢复验证和独立实现。自动升级不得激活共识变更。
