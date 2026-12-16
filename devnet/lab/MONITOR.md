# Local peer health

Run from the extracted kit on the machine that already runs your private test peers. Select the matching version, profile and cluster directory. The examples below are alternatives. Keep each node directory in its original location. For separate hosts, use the signed operator reports in [FLEET.md](FLEET.md). Never gather private keys from other hosts.

```sh
node monitor.mjs 6 cluster
QBX_PROFILE=rapid node monitor.mjs 7 demo 3 1000
QBX_PROFILE=velocity node monitor.mjs 6 velocity6 5 1000
```

The optional last two numbers are sample count (1–60) and milliseconds between rounds (250–5000). The default is one round, with 1000 ms between rounds if you request more. Total scheduled pauses cannot exceed 180 seconds. Each local RPC uses a two-second inactivity timeout. Allow extra time for the reads. The process prints one JSON object and exits. It never submits transactions, mines blocks, restarts services or writes reports to disk.

The monitor reads the trusted roster from node1. It uses each member's local authenticated control channel for two read-only requests, `inspect` and `backup-space`. Keep all test configuration and control files private. No wallet access is required. Set QBX_TRANSPORT=hybrid to require the hybrid mode when your test identities support it. Always set QBX_PROFILE to the cluster's original mode for nonstandard networks.

| Exit | status | Meaning |
| --- | --- | --- |
| 0 | healthy | All sampled rounds passed the checks. |
| 0 | recovered | The final round passed after a degraded round or a detected restart. |
| 2 | degraded | At least one member replied. Check the current reasons. |
| 2 | offline | No configured member supplied a valid reading in the final round. |
| 1 | invalid | Check the version, directory, node1 configuration and arguments. |

- `missing` lists unavailable or inconsistent members. `partition` means the remaining members lack a connected graph of bidirectional links. A line topology can be connected yet depend on one relay.
- `tip` describes only responding members. It is null on divergence or if none replied. Compare `online` against `configured`. Per-member `behind` shows the height gap to the highest observed member. `pending-mismatch` compares the actual sets of pending transaction IDs.
- `stalled` flags a member on the same tip and behind for two consecutive rounds. It also flags a stationary tip with a nonempty queue in both rounds when the last block is at least two target intervals old. At genesis the waiting time begins with the first observed nonempty queue. A scheduled pause or lack of a manual producer can explain this warning. An empty idle chain is normal.
- `members` includes queue depth, uptime in seconds, connection names, transport checks, errors, reconnects and page timeouts. Errors are cumulative for the current process. RSS and ledger size use bytes. Peak RSS uses KiB. Available and required disk bytes are decimal strings for a single backup and its reserve. Nodes may share a disk. Do not add their available space.
- `events` records the first round, issue transitions and likely restarts. A rewritten control file or decreasing uptime suggests a restart. Multiple restarts between samples may appear as one. A new monitor invocation starts a new observation window.

These checks describe local observations. For full replay use the rehearsal in README.md. For a self-contained drill, run `node --test test/monitor.test.mjs`. It starts three temporary peers, stops and restarts the middle peer, and checks for recovery without generating blocks.

# 本机节点健康检查

在已运行私有测试节点的机器上进入解压目录，按版本、模式和目录选择上方一条命令。各节点目录应保留在原处。多台主机请按 [FLEET.md](FLEET.md) 使用签名报告。切勿集中其他主机的私钥。

最后两个参数可选，分别为采样次数（1 至 60 次）及轮次间隔（250 至 5000 毫秒）。默认采样一次，多次采样的默认间隔为 1000 毫秒。计划等待时间合计不超过 180 秒。每个本机请求的空闲超时为两秒，读取本身也需要时间。工具输出一个 JSON 对象后退出，不会提交交易、挖矿、重启服务或将报告写入磁盘。

工具从 node1 读取可信节点列表，使用各节点本机的认证控制通道发送两个只读请求 `inspect` 和 `backup-space`。请保护测试配置和控制文件。无需访问钱包。已使用混合通信身份的集群可设置 QBX_TRANSPORT=hybrid 强制检查通信模式。非标准网络必须设置与原集群匹配的 QBX_PROFILE。

| 退出码 | status | 含义 |
| --- | --- | --- |
| 0 | healthy | 所有采样轮次均通过检查。 |
| 0 | recovered | 曾出现异常或检测到重启，最后一轮已通过。 |
| 2 | degraded | 至少一个节点响应。请查看当前异常原因。 |
| 2 | offline | 最后一轮没有收到任何有效节点数据。 |
| 1 | invalid | 请检查版本、目录、node1 配置与参数。 |

- `missing` 列出无法读取或配置不符的成员。`partition` 表示仍在线的节点未通过双向连接形成连通网络。线形拓扑即使连通也可能依赖单个中继。
- `tip` 仅代表有响应的成员。链头不一致或全部离线时为空。请比较 `online` 和 `configured`。`behind` 表示该节点与本轮最高节点的高度差。`pending-mismatch` 表示待处理交易标识集合不同。
- `stalled` 提示连续两轮停在同一链头且持续落后，或连续两轮链头未变、队列非空且上次出块距今已有两个目标间隔。创世状态从首次观察到队列非空时开始计时。人工暂停出块也可能触发提示。空闲且队列为空的链可以保持不动。
- `members` 显示队列长度、运行秒数、对等节点名称、通信检查、错误、重连和分页超时。错误按当前进程累计。常驻内存和账本大小以字节计，峰值内存以 KiB 计。可用和所需空间为十进制字节字符串，仅对应单次备份和预留空间。共享磁盘的节点不能累加可用空间。
- `events` 记录第一轮、异常变化与可能的重启。控制文件重写或运行时间缩短可提示重启。两次采样间的多次重启可能只记录一次。每次启动工具都会开始新的观察窗口。

本机观察不能替代完整重放。重放步骤见 README.md。单独运行 `node --test test/monitor.test.mjs` 可启动三个临时节点，停止并重启中间节点，验证网络恢复。测试不会生成区块。
