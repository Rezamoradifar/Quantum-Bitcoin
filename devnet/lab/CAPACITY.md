# Private capacity test

Use this profile for disposable local data only. It creates a separate chain for each Core version. Leave `QBX_PROFILE` unset for all existing nodes. Never reuse their directories, snapshots, wallets or balances.

| Core | Default chain | Optional chain | Optional address prefix |
| --- | --- | --- | --- |
| 0.6 | QBX-devnet-v6 | QBX-devnet-v6-capacity | `qbx6c:` |
| 0.7 | QBX-devnet-v7 | QBX-devnet-v7-capacity | `qbx7c:` |

The default limits remain 32 transfers and 480 KiB per block. The optional profile allows up to 64 transfers and 960 KiB per block. Both retain a 256-entry pending pool and a 1 MiB transport frame. Peers split full blocks across separate replies. The 600-second target implies a theoretical maximum of 64 / 600 ≈ 0.107 transfers per second at that interval. Real delivery depends on block timing, validation and network conditions. The local test measures correctness without waiting for the target interval.

## Run the isolated check

Run from the extracted kit with the prerequisites in README.md.

```sh
node --test test/capacity.test.mjs
```

This creates temporary ML-DSA-87 keys and three loopback nodes for each included CLI. Four senders submit 129 transfers. One node stops while two consecutive 64-transfer blocks are accepted. It restarts alongside a fresh node. The test compares their tips, checks the pending transfer, confirms it, verifies a snapshot and replays the export with Python and OpenSSL against a checkpoint from another node. The fixture removes its temporary files when it finishes.

## Start a separate local cluster

The following example uses Core 0.6. For 0.7 substitute `qbx7.mjs`, choose another unused directory and port range, and append `--contracts` to the Python command. Start each node in its own terminal. Stop it with Ctrl+C.

```sh
QBX_PROFILE=capacity node qbx6.mjs doctor
QBX_PROFILE=capacity node qbx6.mjs init capacity6 3 48100 line
QBX_PROFILE=capacity node qbx6.mjs serve capacity6/node1
QBX_PROFILE=capacity node qbx6.mjs serve capacity6/node2
QBX_PROFILE=capacity node qbx6.mjs serve capacity6/node3
```

Use the same prefix on every command, including wallet operations and backups. Compare tips before exporting to fresh files.

```sh
QBX_PROFILE=capacity node qbx6.mjs status capacity6/node1
QBX_PROFILE=capacity node qbx6.mjs checkpoint capacity6/node2 capacity-tip.json
QBX_PROFILE=capacity node qbx6.mjs export capacity6/node1 capacity.jsonl
QBX_PROFILE=capacity python3 verify.py capacity.jsonl --tip capacity-tip.json
```

Use `standard`, `capacity` or the faster experiments in [RAPID.md](RAPID.md) and [VELOCITY.md](VELOCITY.md). Check the full network name from `doctor` and use checked addresses. Raw hexadecimal addresses carry no network tag. The v0.5 website remains separate.

# 私有网络容量测试

此配置只适用于可丢弃的本地测试数据。每个 Core 版本都会使用独立的区块链。现有节点应保持 `QBX_PROFILE` 未设置。切勿复用现有目录、快照、钱包或余额。

默认配置每个区块最多容纳 32 笔交易，大小上限为 480 KiB。容量测试配置将上限提高至 64 笔和 960 KiB。两个配置均保留 256 笔待处理交易和 1 MiB 的传输帧上限。节点会分别发送相邻的满块。按 600 秒的目标出块间隔计算，理论上限约为每秒 0.107 笔交易。实际速度取决于出块时间、验证和网络状况。本地测试不等待目标间隔，只检查结果是否正确。

## 隔离测试

按 README.md 准备环境，在解压后的目录中运行 `node --test test/capacity.test.mjs`。测试会为每个可用版本创建临时 ML-DSA-87 密钥和三个本机节点。四个发送方提交 129 笔交易。一个节点离线期间，另一个节点连续接受两个各含 64 笔交易的区块。离线节点重启时还会启动一个全新节点。测试核对链顶、确认余下的一笔交易、检查备份，再用 Python 和 OpenSSL 重放导出文件并核对另一节点的检查点。测试结束后会清理临时文件。

## 启动独立的本地集群

按上面的命令操作，每个节点单独打开一个终端，按 Ctrl+C 停止。示例使用 0.6 版。使用 0.7 版时，请改用 `qbx7.mjs`，选择其他空目录和未占用的端口段，并在 Python 命令后加上 `--contracts`。每条命令都应加上 `QBX_PROFILE=capacity`，包括钱包和备份操作。导出前先核对链顶，使用新的文件名。

可使用 `standard`、`capacity` 或 [RAPID.md](RAPID.md) 和 [VELOCITY.md](VELOCITY.md) 中的独立快速测试配置。用 `doctor` 检查上表中的完整网络名称。容量测试地址前缀为 `qbx6c:` 或 `qbx7c:`。请使用带校验码的完整地址，原始十六进制地址不含网络标记。0.5 版网站仍与本测试网分开。
