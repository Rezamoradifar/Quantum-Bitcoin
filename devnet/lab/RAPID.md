# Rapid private devnet

Rapid is an opt-in experiment for disposable loopback nodes. Existing nodes default to `standard`. Use a fresh directory, fresh test keys and one profile per cluster. Keep the v0.5 website separate. Never import real keys, funds, snapshots or data from another network.

| Core | Network | Checked address prefix |
| --- | --- | --- |
| 0.6 | QBX-devnet-v6-rapid | `qbx6r:` |
| 0.7 | QBX-devnet-v7-rapid | `qbx7r:` |

Each network has its own genesis and signature domain. Use checked addresses. A raw hexadecimal address has no profile tag. Set `QBX_PROFILE=rapid` on every command, including wallet, snapshot and verification commands. Unknown profiles fail. To return to an existing cluster, use its original profile and directory.

## Run locally

From the extracted kit, follow the prerequisites in README.md. These commands inspect Core 0.6 and test every included CLI. For Core 0.7, use `qbx7.mjs`, `spec 7` and `--contracts` on Python replay.

```sh
QBX_PROFILE=rapid node qbx6.mjs doctor
QBX_PROFILE=rapid node release-check.mjs spec 6
node --test test/rapid.test.mjs
```

The test generates temporary ML-DSA-87 keys. It stops one peer, submits 65 transfers from four senders and confirms them in two blocks. Synthetic timestamps exercise three 16-block difficulty windows. A single foreground CLI command builds block 49. The returning peer and a new peer must match the first node. The test checks a backup, replays a third node's export against a second node's checkpoint using Python and OpenSSL, and checks rejection under both other profiles. It removes the temporary cluster on exit.

For a separate manual run, choose an unused directory and port range. Run each `serve` command in its own terminal and stop it with Ctrl+C. Nodes do not produce blocks automatically.

```sh
QBX_PROFILE=rapid node qbx6.mjs init rapid6 3 49100 line
QBX_PROFILE=rapid node qbx6.mjs serve rapid6/node1
QBX_PROFILE=rapid node qbx6.mjs serve rapid6/node2
QBX_PROFILE=rapid node qbx6.mjs serve rapid6/node3
```

After the tips agree and while the chain is idle, export to fresh files.

```sh
QBX_PROFILE=rapid node qbx6.mjs status rapid6/node1
QBX_PROFILE=rapid node qbx6.mjs status rapid6/node2
QBX_PROFILE=rapid node qbx6.mjs checkpoint rapid6/node2 rapid-tip.json
QBX_PROFILE=rapid node qbx6.mjs export rapid6/node1 rapid.jsonl
QBX_PROFILE=rapid python3 verify.py rapid.jsonl --tip rapid-tip.json
```

## Timing and limits

- Each block allows 64 transactions and 960 KiB. The pending pool holds 256 entries. At one full block every 30 seconds the theoretical rate is 2.13 transactions per second. The test measures correctness only. Validation, larger messages and slower links can reduce throughput and increase competing tips. A confirmation has no fixed deadline or finality guarantee.
- Synchronize clocks. Blocks may lead the local clock by at most 6 seconds. Every 16 blocks the node measures 15 intervals against 450 seconds. Below 225 seconds the next difficulty rises by one bit. Above 900 seconds it falls by one bit. The range is 10–16 bits. Blocks still require explicit production. A target interval does not enforce a fixed cadence.
- The initial 50-unit subsidy, 210,000-block halving period and 21 million cap stay unchanged. At target cadence an era lasts about 72.9 days. That accelerates the calendar schedule by 20× relative to the 600-second profiles. All balances are disposable test data.

# Rapid 私有开发网络

Rapid 是可选的本地回环实验配置，仅用于可丢弃的测试节点。现有节点默认使用 `standard`。每个集群都应使用新目录、新测试密钥和统一的配置。请与 v0.5 网站保持隔离。切勿导入真实密钥、资金或其他网络的快照和数据。

Core 0.6 使用 `QBX-devnet-v6-rapid` 和地址前缀 `qbx6r:`。Core 0.7 使用 `QBX-devnet-v7-rapid` 和前缀 `qbx7r:`。每条链都有独立的创世区块和签名域。请使用带校验码的地址，原始十六进制地址没有网络标记。每条命令都应设置 `QBX_PROFILE=rapid`，包括钱包、快照和验证命令。未知配置会被拒绝。返回原有集群时，请使用其原始配置和目录。

## 本地运行

在解压后的软件包中按 README.md 准备环境。上方第一组命令检查 Core 0.6 并测试包内所有版本。使用 Core 0.7 时请改用 `qbx7.mjs` 和 `spec 7`，并为 Python 回放命令添加 `--contracts`。

测试会生成临时 ML-DSA-87 密钥。一个节点离线期间，四个发送方并发提交 65 笔交易，分两个区块确认。测试用模拟时间戳覆盖三个难度调整窗口，每个窗口包含 16 个区块。前台命令生成第 49 个区块。重启的节点和新加入的节点都必须与第一个节点同步。测试会检查备份，使用 Python 和 OpenSSL 回放第三个节点的导出文件并核对第二个节点的检查点，还会验证其他两种配置会拒绝不匹配的数据。结束时清理临时集群。

手动运行时请选用未占用的目录和端口范围。按上方第二组命令初始化集群，在不同终端分别运行各条 `serve` 命令，用 Ctrl+C 停止。节点不会自动出块。链顶一致且暂停出块时，按第三组命令导出至新文件并验证。

## 时间与限制

- 每个区块最多 64 笔交易、960 KiB，待处理池最多容纳 256 笔交易。若每 30 秒产生一个满块，理论速率为每秒 2.13 笔。测试仅验证正确性。验证开销、较大的消息和较慢的连接可能降低吞吐量并增加分叉概率。确认时间和最终性均无保证。
- 请保持时钟同步。区块时间最多可领先本地时间 6 秒。节点每 16 个区块检查一次，其中 15 个间隔的目标总时长为 450 秒。低于 225 秒时难度增加一位，高于 900 秒时降低一位，范围为 10 至 16 位。仍需手动触发出块，目标间隔无法保证固定速度。
- 初始补贴为 50 个测试币，每 210,000 个区块减半，上限仍为 2,100 万。按目标间隔计算，每个减半周期约 72.9 天，日历发行速度为 600 秒配置的 20 倍。所有余额都是可丢弃的测试数据。
