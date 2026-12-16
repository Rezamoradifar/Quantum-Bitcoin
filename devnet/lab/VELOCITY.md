# Velocity private network

Use this profile only for disposable local testing. Existing directories stay on the profile that created them. Standard remains the default. Web 0.5 has a different ledger and cannot submit payments to either network below.

| Core | Network | Checked address |
| --- | --- | --- |
| 0.6 | QBX-devnet-v6-velocity | `qbx6v:` |
| 0.7 | QBX-devnet-v7-velocity | `qbx7v:` |

The network name enters the genesis hash, address derivation and signed payload. Always check the full network name and use addresses with a prefix and checksum. Raw hexadecimal addresses carry no network tag. Use new keys, wallets and empty directories. Never import real credentials, funds or data from other networks.

## Verify the kit first

Use the prerequisites and ZIP checksum instructions in README.md. In the extracted directory, before setting any environment variables, run the following commands. The tests use hybrid transport, temporary keys and loopback sockets.

```sh
sha256sum -c SHA256SUMS
node --test test/velocity.test.mjs
QBX_PROFILE=velocity node qbx6.mjs doctor
QBX_PROFILE=velocity node release-check.mjs spec 6
```

For Core 0.7 use `qbx7.mjs`, `spec 7` and add `--contracts` to the Python replay command below. Stop on any failure. The test checks all earlier genesis IDs for each included CLI, rejects cross-network signatures and addresses, and fills one block with 64 payments from four senders. A returning node and a new node both catch up to height 65. Python replays the third node's history against a checkpoint from the second. The block timestamps in this test are synthetic.

## Try three local nodes

Choose a free port range. Create the cluster once and run each serve command in a separate terminal. Use `QBX_PROFILE=velocity` on every command including wallets, snapshots and explorer tools. The hybrid setting applies when creating identities. Use Ctrl+C to stop each process.

```sh
QBX_PROFILE=velocity QBX_TRANSPORT=hybrid node qbx6.mjs init velocity6 3 48300 line
QBX_PROFILE=velocity node qbx6.mjs serve velocity6/node1
QBX_PROFILE=velocity node qbx6.mjs serve velocity6/node2
QBX_PROFILE=velocity node qbx6.mjs serve velocity6/node3
```

Follow README.md to submit test payments and produce individual test blocks on demand. No automatic production runs. After all three tips agree and the cluster is idle, export to unused filenames.

```sh
QBX_PROFILE=velocity node qbx6.mjs report velocity6
QBX_PROFILE=velocity node qbx6.mjs checkpoint velocity6/node2 velocity-tip.json
QBX_PROFILE=velocity node qbx6.mjs export velocity6/node3 velocity.jsonl
QBX_PROFILE=velocity python3 verify.py velocity.jsonl --tip velocity-tip.json
```

## Timing and supply

- Velocity targets 10 seconds per block. The 64-transaction and 960 KiB limits both apply. The pending queue allows 256 transactions. A full block at each target interval would average 6.4 transactions per second. Actual rates depend on block production, propagation and verification.
- Keep clocks synchronized. Each timestamp must exceed its parent's timestamp and lead local time by at most two seconds. If the CLI reports `wait for clock`, let the clock catch up. Do not advance it manually.
- Each set of 16 blocks spans 15 intervals. Difficulty increases one bit below 75 seconds and decreases one bit above 300 seconds, within 10–16 bits. At exactly 75 or 300 seconds it stays unchanged.
- The initial 50 QBX subsidy halves every 210,000 blocks, about 24.31 days at the target. Faster blocks shorten the calendar while preserving the 21 million cap. These test units have no monetary value.

# Velocity 私有网络

本模式仅用于可清理的本机测试。已有目录应保留创建时的配置，默认仍为标准模式。网页版 0.5 使用独立账本，无法向上表的两条链提交付款。

核心版 0.6 的网络名为 `QBX-devnet-v6-velocity`，校验地址以 `qbx6v:` 开头。核心版 0.7 的网络名为 `QBX-devnet-v7-velocity`，校验地址以 `qbx7v:` 开头。网络名参与创世哈希、地址派生和签名。请核对完整网络名并使用带前缀和校验码的地址。原始十六进制地址不含网络标记。请使用新密钥、新钱包及空目录，禁止导入真实凭证、资金或其他网络的数据。

## 先验证软件包

按 README.md 准备环境并校验压缩包。进入解压目录，在设置环境变量前运行上方第一组命令。核心版 0.7 使用 `qbx7.mjs` 和 `spec 7`，并在 Python 重放命令中添加 `--contracts`。如有失败，请立即停止。

测试使用混合通信、临时密钥和本机回环地址。每个随包提供的版本都会核对先前各模式的创世标识，拒绝跨网络签名和地址，再由四个发送方提交 64 笔付款，填满一个区块。重新上线的节点和新节点均需同步至高度 65。Python 使用第二个节点的检查点核对第三个节点导出的历史。本测试使用模拟区块时间戳。

## 启动三个本机节点

选择空闲端口段。按第二组命令创建一次集群，再为每个服务命令单独打开终端。每条命令均须设置 `QBX_PROFILE=velocity`，包括钱包、快照和区块浏览器操作。创建身份时启用混合通信。按 Ctrl+C 分别停止各进程。

按 README.md 提交测试付款并按需手动生成区块。节点不会自动出块。待三个链头一致且集群空闲时，按第三组命令导出并验证，请使用新的文件名。

## 时间与供应量

- 目标出块间隔为 10 秒。每个区块同时受 64 笔交易和 960 KiB 两项上限约束。待处理队列最多容纳 256 笔。若每个目标间隔产生一个满块，平均每秒为 6.4 笔。实际速度取决于出块、传播和验证。
- 保持时钟同步。区块时间须晚于父区块，且最多领先本机时钟两秒。如出现 `wait for clock`，请等待时钟追上，不要手动拨快。
- 每组 16 个区块包含 15 个间隔。总时长低于 75 秒时难度增加一位，超过 300 秒时减少一位，范围为 10 至 16 位。恰好为 75 或 300 秒时保持不变。
- 初始奖励为 50 QBX，每 210,000 个区块减半。按目标间隔计算，约每 24.31 天减半一次。出块加快会缩短实际减半周期，供应上限仍为 2,100 万。测试币没有货币价值。
