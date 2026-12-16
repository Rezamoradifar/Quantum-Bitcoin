# Pending transactions · 待确认交易

## Private release 43 · 第 43 版私有测试

An exclusive writer now uses one ordered index for pending summaries, counts and inventory. Admission can reuse eight imported ML-DSA-87 public keys and their sender addresses. It matches the entire canonical public key and verifies each signature, including repeated submissions. The verifier retains no signed transaction or signature. Block verification, reorganization and independent audits still import keys afresh. Transaction ID hashing consumes the same UTF-8 bytes directly without allocating a separate transaction-sized buffer.

独占写入节点使用同一份有序索引记录待确认交易摘要、数量和清单。入池时最多复用八个已导入的 ML-DSA-87 公钥及对应地址。节点按规范编码的完整公钥匹配，每次提交都验证签名，包括重复提交。验证器不保留签名或完整交易。区块验证、分支切换和独立审计仍重新导入公钥。计算交易标识时直接处理相同的 UTF-8 字节，省去与交易等大的临时缓冲区。

### Local medians for versions 41 → 42 → 43 · 第 41 → 42 → 43 版的本机中位数

| Core | Blocks × payments / 区块 × 付款 | Admission / 入池 (ms) | Block adoption / 接受区块 (ms) | Peak RSS / 峰值内存 (KiB) |
|---|---|---:|---:|---:|
| 0.6 | 32 × 8 | 110.87 → 120.63 → 94.11 | 243.88 → 132.305 → 128.375 | 97888 → 81384 → 76242 |
| 0.6 | 8 × 32 | 104.02 → 101.915 → 98.82 | 155.705 → 128.23 → 116.885 | 82110 → 86708 → 82938 |
| 0.7 | 32 × 8 | 134.555 → 107.125 → 98.985 | 431.18 → 143.35 → 138.46 | 127264 → 85496 → 80230 |
| 0.7 | 8 × 32 | 115.72 → 100.99 → 96.48 | 193.675 → 126.225 → 124.08 | 102160 → 85006 → 81184 |

Each row used 256 freshly signed payments from eight interleaved senders on the standard profile with in-memory SQLite. All three builds processed identical bytes in six different run orders on one Linux host running Node.js 24.24.0. All 18 fresh processes per row matched on ordered inventories, audit results and final accounts. Admission excludes signing. Adoption includes inventory reads. Peak process RSS includes setup through adoption. Block construction and the final audit fall outside the timings.

On Core 0.6, admission for the eight-payment batches took 22.0% less time than version 42. With full blocks, median peak RSS fell by 3,770 KiB, still 828 KiB above version 41. Host load, runtime allocation and input shape affect these figures. This experiment excludes disk persistence, networking and sustained load. It cannot establish network throughput or long-term memory use.

每行使用八个发送方交替提交的 256 笔新签名付款，采用标准模式与内存 SQLite。在同一台 Linux 主机上使用 Node.js 24.24.0，三个版本以六种不同顺序处理完全相同的输入。每行 18 个独立进程的有序交易清单、审计结果与最终账户摘要均一致。入池计时不含签名，区块接收计时包含清单查询。峰值内存统计从进程启动至接收完所有区块。区块构建和最终审计不计时。

核心版 0.6 在每块八笔付款的测试中，入池耗时比第 42 版减少 22.0%。满块测试中，峰值内存中位数降低 3,770 KiB，仍比第 41 版高 828 KiB。主机负载、运行时内存分配和输入数据都会影响结果。此次测试未涵盖磁盘持久化、网络传输或持续负载，无法据此推算网络吞吐量或长期内存占用。

Run `node test/queue-bench.mjs` from the private checkout with both Git baselines available. See `review/queue-bench.json` for raw samples, CPU time, source hashes and run order. Reproduce the older table below from the version 42 checkout.

请在含两个基线提交的私有源码根目录运行 `node test/queue-bench.mjs`。原始样本、CPU 时间、源码哈希和运行顺序见 `review/queue-bench.json`。下方历史数据请在第 42 版源码中复现。

# Queue replay during block adoption · 接受区块时重放待确认队列

## Private release 42 · 第 42 版私有测试

An exclusive writer keeps up to 256 immutable queue summaries keyed by the verified transaction ID. It copies nested VM instructions and keeps public keys and signatures in the original signed rows. Every adoption recalculates the required outgoing amounts and replays VM actions at the new height. Stable rows no longer require reading and hashing entire signed bodies for each pending action. Only a committed change replaces the summary index. Reopening derives it from fully checked rows. Blocks, displaced transactions selected for return, and independent ledger audits still use the signed data.

独占写入节点按已验证的交易标识保存最多 256 条只读摘要。合约程序指令会单独复制，公钥和签名保留在原始记录中。接受区块时按新状态重算待确认支出，并在新高度重放虚拟机操作。顺序未变时不再重复读取和哈希全部签名数据。只有数据库提交成功才切换摘要索引。重启时从逐笔验证的记录重建索引。区块、从旧分支重新入池的交易和独立账本审计仍使用完整签名数据。

| Core | Blocks × payments / 区块 × 付款 | Admission / 入池 (ms) | Block adoption / 接受区块 (ms) | Peak RSS / 峰值内存 (KiB) |
|---|---|---:|---:|---:|
| 0.6 | 32 × 8 | 97.55 → 122.17 | 219.71 → 156.23 | 97692 → 81636 |
| 0.7 | 32 × 8 | 125.85 → 102.24 | 466.13 → 143.88 | 127172 → 85412 |
| 0.6 | 8 × 32 | 112.05 → 108.61 | 156.33 → 121.04 | 82148 → 86832 |
| 0.7 | 8 × 32 | 112.60 → 109.18 | 195.04 → 131.00 | 102080 → 85228 |

Each cell compares version 41 with version 42. Each row used eight interleaved senders, the same 256 signed payments on both builds, the standard network and in-memory SQLite on one Linux host. Values are medians from three fresh Node.js 24.24 processes per build. All six digests matched within each row, covering ordered inventories, audit results and final accounts. Timings exclude signing, block creation, closing audit, disk persistence and networking. Adoption includes an inventory read per block. Peak RSS includes setup. Core 0.6 admission took longer in the eight-payment run and its memory peak rose with full blocks. These figures measure local processing only. See review/tx-paths.json in the source kit for individual samples.

每个单元格对比第 41 版和第 42 版。每行使用八个发送方交替提交的 256 笔签名付款，新旧版本的输入一致。在单台 Linux 主机使用标准模式与内存 SQLite，每版取三个独立 Node.js 24.24 进程的中位数。每行六份摘要一致，覆盖待确认队列顺序、审计结果和最终账户。计时不包括签名、构造区块、最终审计、磁盘持久化或网络通信。接受区块的时间包括每个区块后查询一次队列。峰值内存包括准备阶段。核心版 0.6 在每块八笔付款的测试中入池耗时增加，满块测试中内存峰值上升。数据仅适用于本机处理。各次测量结果见源码包中的 review/tx-paths.json。

Run from the private checkout containing commit `3ddf7ab6143a6082576cbdf1dfbdb92230c0431f`. Each command creates fresh temporary data.

请在含以上基线提交历史的私有源码根目录运行以下命令。每次运行均使用新建的临时数据。

```sh
node test/tx-paths.mjs
node test/tx-paths.mjs --contracts
node test/tx-paths.mjs --full
node test/tx-paths.mjs --contracts --full
```

# Peer inventory, explorer and receipt reads · 节点清单、浏览器与回执查询

## Read measurements · 16 December 2026 · Versions 40 and 41 / 第 40 版和第 41 版

The exclusive writer keeps up to 256 ordered pending IDs. A successful insert adds one ID. Adopting a block invalidates the list. Status checks can read the queue length without materializing the list. A repeated explorer read at the same tip reuses the 16 frozen headers and returns a fresh outer array. These read optimizations leave block validation, branch selection, transaction signatures, persistent storage and the wire format unchanged.

For each confirmed receipt the ledger checks the active transaction index and block hash again. SQLite extracts just the requested transaction on the first read from a block. A second request in the same block loads that block's transaction list. At most one such list is kept, keyed by block hash. Each returned action is isolated from later reads, even when it contains nested VM instructions. A previous attempt loaded the whole block on each miss and slowed down one alternating-block trial. The final comparison below checks both access patterns.

Node.js 24.24.0 on one Linux host. The baseline is private version 40, commit `f2e5e9524a9d8536134d847dd81e4e311b48a029`. The two sides of each comparison opened byte-identical copies of the same temporary SQLite ledger with 16 blocks, four senders, 256 confirmed payments and 256 pending payments. Each row gives the median of three fresh processes. Run order alternated. The six digests matched per Core version.

| Core | Revision / 版本 | Inventory + headers / 清单与区块头 (ms) | Adjacent / 顺序回执 (ms) | Alternating / 交替回执 (ms) | Peak RSS / 峰值内存 (KiB) |
|---|---|---:|---:|---:|---:|
| 0.6 | Previous / 上一版 | 62.53 | 285.69 | 172.67 | 169544 |
| 0.6 | Current / 当前版 | 11.78 | 39.43 | 42.27 | 82632 |
| 0.7 | Previous / 上一版 | 64.57 | 216.85 | 101.44 | 184292 |
| 0.7 | Current / 当前版 | 12.28 | 30.78 | 43.79 | 85664 |

Inventory and header timings include 128 snapshots and 32,768 membership checks. Adjacent reads cover three passes over 256 receipts in block order. The other 256 reads change block each time, cycling across eight blocks. Timings include serializing and hashing all returned data, excluding setup, signing, network transit and the closing audit. Peak RSS covers the entire process through the reads, including startup verification. The results describe local ledger queries under this workload only.

## 读取性能与复现

拥有独占写入权的节点最多保存 256 个有序待确认交易标识。写入成功后追加标识，主链接受新区块后清空缓存。状态查询可直接读取队列长度。链头未变时，浏览器复用 16 个冻结的区块头，并返回独立的外层数组。验证、分支选择、交易签名、存储和通信格式不变。

每次查回执都重新核对主链上的交易索引和区块哈希。首次查询一个区块时，SQLite 仅提取指定交易。连续第二次查询该区块时才加载该块的交易列表，按区块哈希最多保留一份。修改返回值中的嵌套指令不会影响后续查询。初版每次未命中都加载全块，曾使一项交替读取测试变慢。上表列出调整后的两种读取结果。

在单台 Linux 主机使用 Node.js 24.24.0，与私有版本 40 对比。每个核心版本使用同一份临时 SQLite 数据库的逐字节相同副本，包含 16 个区块、四个发送方、256 笔已确认付款及 256 笔待确认付款。新旧版本交替运行，每行取三个独立进程的中位数。每个核心版本的六份结果摘要一致。

首项计时包括 128 次清单和区块头快照及 32,768 次成员查询。顺序读取按区块顺序检查 256 份回执，共三轮。交替读取在八个区块之间轮换，每次切换区块，共 256 次。计时包括结果序列化和哈希，不包括准备工作、签名、网络传输或最终审计。峰值内存包括启动验证及读取阶段。结果仅代表此负载下的本机账本查询。

Run the comparison from the private checkout containing the baseline Git commit. Each invocation generates fresh payments, so compare output digests within one invocation.

在包含基线提交历史的私有源码根目录运行以下命令。每次运行生成新付款，只在同一次运行中比较结果摘要。

```sh
node test/perf-read-paths.mjs
node test/perf-read-paths.mjs --contracts
```

## Historical admission results · 第 40 版待确认交易与钱包查询

## What changed

Core 0.6 and 0.7 keep the next nonce and available amount for each sender with pending transactions. This map can hold at most 256 entries. A successful insert updates it. A new chain tip clears it. After a restart or tip change, the first lookup reads the sender's pending rows one at a time. Unconfirmed incoming payments never increase the amount available to send.

The node still checks blocks and replays contract state independently. After a tip change, it rebuilds reservations from confirmed balances and checks the order of the remaining queue. If every selected row already occupies its intended position, the node keeps those rows in SQLite. A changed order, a dropped transaction or a returning transfer from another branch triggers a rebuild.

## Local measurements · 16 December 2026

Node.js 24.24.0 on one Linux host. Each row gives the median of three fresh processes. The previous implementation is the private version 39 commit `6d7e8eb6186657c4fdb85e9e2ca02d2e76ad0b9a`. This older table compares private versions 39 and 40. Recreate it from version 40.

| Core | Revision / 版本 | Admission + reads / 入池与查询 (ms) | Peak RSS / 峰值内存 (KiB) | Adopt 8 blocks / 接受 8 个区块 (ms) |
|---|---|---:|---:|---:|
| 0.6 | Previous / 上一版 | 645 | 195604 | 300 |
| 0.6 | Current / 当前版 | 104 | 73020 | 137 |
| 0.7 | Previous / 上一版 | 554 | 183644 | 367 |
| 0.7 | Current / 当前版 | 126 | 77888 | 223 |

Each version used one disposable sender, 256 signed payments on the standard profile and an in-memory SQLite ledger. Each submission included a subsequent wallet lookup. Peak RSS covers the whole child process from launch to the end of admission, including fixture loading. The last column also includes checking the pending inventory after every block. Signing, block construction and the final integrity audit were outside the timed sections. These values depend on host load and exclude disk persistence and network transit. They do not predict network throughput.

All six samples per version matched on the digest of wallet reads, ordered inventories, audit results and final balances. The first comparison during development caught a difference in JSON field order. The cached response now preserves the original order.

Run the first command inside either extracted kit. The two comparison commands require the trusted private source checkout with the previous revision available in Git. Run those from the project root. Every comparison creates fresh signed inputs. Compare digests within each invocation.

## 变更与测试方法

核心程序 0.6 和 0.7 会为有待确认交易的发送方记录下一个序号和可用金额，最多保存 256 条记录。插入成功后更新，链顶变化时清空。重启或链顶变化后，首次查询会逐行读取该发送方的待确认交易。尚未确认的转入款项不会增加可用金额。

节点仍会独立验证区块并重放合约状态。链顶变化后，节点按已确认余额重新计算预留金额，并检查剩余队列的顺序。如果选中的每一行都在目标位置，就保留现有的 SQLite 记录。顺序改变、移除失效交易或从其他分支恢复交易时会重建队列。

上表为 2026 年 12 月 16 日同一台 Linux 主机上的实测数据，使用 Node.js 24.24.0。每行取三个独立进程的中位数，此历史表对比私有版本 39 和 40，请在第 40 版源码中复现。每个核心版本使用一个临时发送方、标准模式、内存数据库和 256 笔已签名付款，每次提交后查询一次钱包。峰值内存为子进程从启动至入池结束时的最高常驻内存，包含加载测试数据的开销。最后一列包含接收每个区块后查询队列的时间。计时不包括签名、生成区块和最终审计。结果受主机负载影响，不含磁盘持久化或网络传输，不能据此推算网络吞吐量。

每个核心版本的六次测试在钱包查询结果、队列顺序、审计和最终余额上的摘要均一致。开发初期的对比发现了 JSON 字段顺序差异，现已保留原顺序。

第一条命令在解压后的任一软件包内运行。其余两条命令需要包含上一版本 Git 历史的可信私有源代码，请在项目根目录运行。每次对比都使用新的临时签名数据，摘要只在同一次对比中核对。

```sh
node --test test/performance.test.mjs
```

```sh
node test/perf-transfers.mjs
node test/perf-transfers.mjs --contracts
```
