# QBX Core 0.6.0

**Private P2P development network · 私有点对点开发测试网**

English first. 简体中文指南见下方。 Commands below work in both languages.

Use fresh test identities only. All balances on this disposable network have zero monetary value. The chain identifier, addresses and wallets differ from those in the web portal and the v0.5 node. The v0.5 explorer cannot display this network.

仅使用新建的测试身份。本网络的测试余额没有货币价值。此版本使用独立的链标识、地址和钱包，与网页和 0.5 版节点分离。0.5 版区块浏览器无法显示此网络。

## Private test guides · 私有测试指南

[Upgrade and recovery · 升级与恢复](UPGRADE.md) · [Economic rules · 经济规则](NETWORK-RULES.md) · [Read API · 只读接口](openapi.json) · [Client example · 客户端示例](examples/read-core.mjs) · [Performance · 性能测试](PERFORMANCE.md)

[Hybrid TLS · 混合通信](TRANSPORT.md) · [Block capacity · 区块容量](CAPACITY.md) · [Rapid · 快速模式](RAPID.md) · [Velocity · 极速模式](VELOCITY.md) · [Monitor · 节点监控](MONITOR.md) · [Receipt agreement · 回执一致性](OBSERVATIONS.md) · [Local explorer and SDK · 本机区块浏览器与开发工具](API.md) · [Operator reports · 节点报告](FLEET.md) · [Release verification · 版本验证](RELEASE.md)

## Run on one Linux machine

Use a regular unprivileged user. The tested versions are Node.js 24.24.0 with native ML-DSA-87 and node:sqlite, OpenSSL CLI 3.5.10 and Python 3.12.16. Use a local disk with SQLite file locking. No npm installation, public IP, domain, subscription or remote wallet is needed. The terminal test requires a pseudo-terminal. Allow temporary files and loopback TCP connections.

From the directory containing the ZIP and its checksum, verify the download and run the complete suite. The checksum detects changes to the archive. It is distributed alongside the file and is unsigned.

```sh
sha256sum -c QBX-Core-0.6.0.sha256
unzip QBX-Core-0.6.0.zip
cd QBX-Core-0.6.0
node check.mjs --full
```

This runs preflight, standard and extended recovery checks, operator and interface tests and a finite 2,048-payment fixture. Use `node --test --test-concurrency=1 test/recovery.test.mjs test/snapshot.test.mjs` to repeat just the extended checks. The test runner creates separate processes, shuts them down and removes its temporary folders. Use `node check.mjs` for preflight and the standard checks alone.

### Start a private network

Create a new cluster once. The default discovery mode starts from adjacent seed nodes, learns other authorized peers and reconnects automatically. Use line for a fixed path or isolated for no initial connections.

```sh
node qbx6.mjs init cluster 3 46100 discovery
```

Open three terminals in this directory. Run one command in each. Leave them running until the end of the session. Ctrl+C stops a node. Use the same serve command to resume it. Never run two instances against one data directory.

```sh
node qbx6.mjs serve cluster/node1
node qbx6.mjs serve cluster/node2
node qbx6.mjs serve cluster/node3
```

In a fourth terminal, check that each node sees both peers. Wait until their head hashes match. Create two disposable wallets. A passphrase of 12–256 characters is requested in the terminal. Keep the two wallet files and passphrases separate. Each wallet contains an encrypted ML-DSA-87 private key. Use fresh test passphrases only.

```sh
node qbx6.mjs status cluster/node1
node qbx6.mjs wallet alice.qwallet
node qbx6.mjs wallet bob.qwallet
```

Copy the two printed 64-character addresses into the shell variables. Each mine command creates a single low-difficulty test block. Check for matching heads before continuing. Wait for the payment ID to appear in the pool on node 3 before mining the next block.

```sh
ALICE=replace_with_first_test_address
BOB=replace_with_second_test_address
node qbx6.mjs mine cluster/node1 "$ALICE"
node qbx6.mjs balance cluster/node2 "$ALICE"
node qbx6.mjs send cluster/node2 alice.qwallet "$BOB" 1.25
node qbx6.mjs pool cluster/node3
node qbx6.mjs mine cluster/node3 "$ALICE"
node qbx6.mjs balance cluster/node1 "$BOB"
node qbx6.mjs receipt cluster/node1 replace_with_payment_id
node qbx6.mjs audit cluster/node1
```

Balances in JSON are integers in base units. After these two blocks on a fresh chain, Alice has 9,875,000,000 units and Bob has 125,000,000 units. The command-line amount is in decimal QBX. A pending transfer reserves part of the sender's balance. A confirmed transfer can return to pending if its block is displaced.

### Check a destination

Run `node qbx6.mjs check-address ADDRESS` offline before sending. The `address` command now also prints a `checked` value. Use that full qbx6 string for send, mine or balance. The 8 hex digits following the last separator are the first 32 bits of SHA3-256 over the UTF-8 compact JSON array `["QBX-devnet-v6","address-check",raw]`. A wrong tag or checksum stops the command before signing. Raw 64-digit hexadecimal addresses still work but contain no network information. Check the full destination independently. This checksum catches typing errors and cannot authenticate the owner. Never enter private keys.

The status command reports `stats.stagedPairs` for two-block pages validated together on a competing branch, and `stats.pageTimeouts` for unanswered requests. If a link times out, the node reconnects. Other peers can still provide the missing history. Check the latest hash and run audit on each node after reconnecting.

### Checkpoints, export and recovery

```sh
node qbx6.mjs backup-space cluster/node1
node qbx6.mjs backup cluster/node1
node qbx6.mjs check-backup cluster/node1/replace_with_backup_name.sqlite REPLACE_WITH_SHA256
node qbx6.mjs export cluster/node1 snapshot.jsonl
python3 verify.py snapshot.jsonl
```

Run `backup-space` on a running node before taking a snapshot. Byte counts are decimal strings. The estimate includes committed pages in the SQLite write-ahead log. A restore uses the completed file's size instead. Both operations round up to a filesystem block and require another 16 MiB free, then check that margin again before publishing the copy. This check reserves no space. Allow additional room for SQLite temporary files, other writers and retained backups.

If `enoughSpace` is false, make room before retrying. `verifying` indicates an active verification worker. `stages` counts both active and leftover backup or restore directories. A nonzero count after a forced stop can persist across restarts. Leave those directories untouched.

The live node takes one backup at a time. It briefly pauses other requests to copy SQLite, then checks the copy in a worker while the node continues to receive blocks and payments. The returned height and hash identify the moment of capture. They may already be behind the live tip. If another backup is running, wait for it to finish. Stopping the node during verification cancels publication. Retry after restart and check the returned digest.

The backup command checks the copied chain and ordered pending transfers before making the file available. Keep the returned lowercase `sha256` separately. Replace the filename and digest placeholders with the values from that run. Two copies can have the same chain tip and different pending transfers. A checksum identifies the file but does not authenticate its sender.

Restore into a freshly initialized, stopped node with no existing ledger. Run `node qbx6.mjs restore fresh/node1 path/to/backup.sqlite REPLACE_WITH_SHA256`. For older backups without a recorded digest, omitting the final argument runs internal verification alone. The node refuses to overwrite a ledger or SQLite side files. Compare the restored tip with a trusted peer and check pending transfers before retiring the original node.

If interrupted, keep the node stopped. If `ledger.sqlite` is missing, repeat the restore from the completed backup. Startup is blocked while an unfinished restore is present without a ledger. If the file exists, verify it before starting the node. Never use `snapshot.partial` or copy a live ledger. A forced stop can leave a private staging directory. Treat it as sensitive and leave it alone. SQLite snapshots contain saved branches and pending transfers in plaintext. Keep them on encrypted storage. Wallets and node identity files are separate.

Run the CLI and the local node from the same kit. Restart the node with the updated files before using paged export. The command records the starting height and hash, reads up to 64 blocks per request and rechecks the selected branch after flushing the file. New blocks can extend that history. If the branch changes at the recorded height, wait for the peers to agree and retry with fresh checkpoints. A later branch change can still displace the exported history.

The JSONL export contains the selected chain and public transfer data. It omits pending transfers and private keys. The Python program independently reconstructs addresses, checks signatures using the OpenSSL command line, and recalculates block proofs, difficulty, balances and issuance. Node.js and the OpenSSL CLI may share an underlying cryptographic implementation. A passing replay checks internal consistency. Compare the returned hash with an independently obtained trusted tip.

### Compare checkpoints from other nodes

Capture checkpoints from independently operated, trusted peers. Use new file names. Omit the height for the current tip, or pass a decimal height to select a block on that peer's current branch. Height 0 is genesis. This example assumes three synchronized nodes.

```sh
node qbx6.mjs checkpoint cluster/node3 witness.json
node qbx6.mjs checkpoint cluster/node2 tip.json
node qbx6.mjs export cluster/node1 history.jsonl
python3 verify.py history.jsonl --checkpoint witness.json --tip tip.json
```

The verifier replays from genesis and checks each supplied hash at its height. Repeat `--checkpoint` for earlier observations. A later tip is allowed unless you use `--tip`, which requires the exact final height and hash. Supply up to 32 files in total. Check `checkedHeights` and `tipPinned` in the output. If the chain advanced, capture a fresh tip or check the earlier observation as an ancestor. If hashes differ, compare the branches before accepting the export. These files are unsigned. Confirm their origin separately. A match does not establish finality.

## 简体中文指南

### 在一台 Linux 计算机上运行

使用普通用户和支持 SQLite 文件锁的本地磁盘。已测试的环境为 Node.js 24.24.0、OpenSSL 命令行 3.5.10 和 Python 3.12.16。Node.js 需支持 ML-DSA-87 和内置 SQLite。无需安装 npm 依赖、购买服务器或使用公网地址。测试需要临时目录、伪终端和本机 TCP 连接。

按上文顺序运行命令。先核对 ZIP 的 SHA-256 校验值，解压后执行 `node check.mjs --full`。校验文件与软件一起分发，尚未签名。完整测试会在临时目录中启动独立进程，执行 常规检查、扩展恢复检查、节点运行和接口测试并验证 2,048 笔转账，结束后关闭进程并删除临时数据。执行 `node check.mjs` 可单独进行预检和常规检查。执行 `node --test --test-concurrency=1 test/recovery.test.mjs test/snapshot.test.mjs` 可单独运行扩展恢复检查。

### 启动网络并完成转账

1. 用上面的 init 命令新建一个集群。discovery 模式通过相邻种子节点发现名单中的节点，line 模式仅连接相邻节点，isolated 模式不主动连接。
2. 打开三个终端，在每个终端运行一条 serve 命令。按 Ctrl+C 正常关闭，用原命令重启。每个数据目录只能由一个节点使用。
3. 在第四个终端使用 status，确认每个节点都有两个对等节点，且最新区块哈希一致。用 wallet 创建两个测试钱包。口令长度为 12 到 256 个字符，输入时不显示。请将加密钱包和口令分开保存。
4. 将两个 64 位十六进制地址填入 ALICE 和 BOB。用 mine 创建一个低难度测试区块，等待节点同步。用 send 从第一个钱包向第二个钱包转账 1.25 QBX。等节点 3 的 pool 中出现对应的交易编号，再生成第二个区块。
5. 用 balance 查询余额，用 receipt 查询交易状态，用 audit 重放账本。命令行转账金额用 QBX 表示，输出中的余额以最小单位表示。按上述步骤操作后，Alice 应有 9,875,000,000 个最小单位，Bob 应有 125,000,000 个。待处理转账会预留余额。链重组后，已确认的转账可能重新进入待处理队列。

### 核对接收地址

转账前可离线执行 `node qbx6.mjs check-address ADDRESS`。address 命令还会显示带校验码的 checked 地址。send、mine 和 balance 都可使用完整的 qbx6 地址。最后 8 位十六进制校验码来自紧凑 UTF-8 JSON 数组 `["QBX-devnet-v6","address-check",raw]` 的 SHA3-256 前 32 位。网络或校验码错误时会在签名前停止。旧版 64 位十六进制地址仍可使用，但不含网络信息。校验码可发现输入错误，无法证明收款人身份。请独立核对完整地址，切勿输入私钥。

status 命令中的 `stats.stagedPairs` 表示竞争分支上成对验证的双区块页数，`stats.pageTimeouts` 表示历史分页请求超时次数。连接超时后节点会重新连接，同时可通过其他节点获取缺失的历史记录。重连后请核对最新区块哈希，并在每个节点运行 audit。

### 备份与恢复

备份前，请对运行中的节点执行 `node qbx6.mjs backup-space cluster/node1`。字节数以十进制字符串返回。备份估算包含 SQLite 预写日志中已提交的数据页，恢复时则使用完整备份文件的大小。两项操作都按文件系统块大小向上取整，另需 16 MiB 可用空间，并在生成正式文件前再次检查这部分余量。检查不会锁定空间，请为 SQLite 临时文件、其他写入和保留的备份留出额外空间。

若 `enoughSpace` 为假，请先腾出空间再重试。`verifying` 表示工作线程正在核验备份。`stages` 统计正在使用及遗留的备份和恢复暂存目录。强制停止后，重启时该数字可能仍大于零。请勿修改这些目录。

运行中的节点一次只处理一个备份。复制 SQLite 数据时会短暂停止处理其他请求，随后由工作线程核验副本，节点可继续接收区块和转账。返回的高度和哈希对应复制时的链顶，可能已落后于当前链顶。如果已有备份任务，请等待其完成。核验期间停止节点会取消生成正式文件。重启后请重试并核对返回的摘要。

备份命令先核验副本的主链和待处理交易顺序，再生成正式文件。请单独保存返回的小写 `sha256`，并用本次备份的文件名和摘要替换示例中的占位符。即使链顶相同，待处理交易也可能不同。校验值可以识别文件，但无法证明发送方身份。

在已初始化、已停止且没有账本的节点目录执行 `node qbx6.mjs restore fresh/node1 path/to/backup.sqlite REPLACE_WITH_SHA256`。如果旧备份没有保存摘要，可省略最后一个参数，仅进行内部核验。程序拒绝覆盖账本或 SQLite 辅助文件。请先与可信节点比对链顶并检查待处理交易，再停用原节点。

恢复中断时请保持节点停止。若缺少 `ledger.sqlite`，请使用已完成的备份重新恢复。此时若存在未完成的恢复目录，节点将拒绝启动。若账本已存在，请先核验再启动。切勿使用 `snapshot.partial` 或复制运行中的账本。强制停止后可能留下私有暂存目录，请妥善保护，不要修改。SQLite 备份以明文保存分支和待处理交易，请存放在加密存储中。钱包和节点身份文件需另行保管。

请使用同一软件包中的命令行工具和本地节点。使用分页导出前，先用更新的文件重启节点。程序记录起始链顶的高度和哈希，每次最多读取 64 个区块，文件写入磁盘后再次核对所选分支。允许在该高度之后继续追加区块。如果记录高度的区块发生变化，请等待节点达成一致，重新获取检查点后再试。导出后发生的分支切换仍可能改变这段历史。

export 导出当前主分支的公开交易数据，不包含待处理交易或私钥。用 `python3 verify.py snapshot.jsonl` 独立重放，并通过 OpenSSL 命令行验证签名。两个程序可能使用相同的底层密码库。重放成功只能说明导出数据内部一致，请另行比对可信的最新区块哈希。

### 比对其他节点的检查点

从独立运行的可信节点获取检查点。请使用新文件名。省略高度时记录当前链顶，也可以指定十进制高度来选择该节点当前主分支的区块。高度 0 表示创世区块。以下示例假设三个节点已同步。

```sh
node qbx6.mjs checkpoint cluster/node3 witness.json
node qbx6.mjs checkpoint cluster/node2 tip.json
node qbx6.mjs export cluster/node1 history.jsonl
python3 verify.py history.jsonl --checkpoint witness.json --tip tip.json
```

验证程序从创世区块开始重放，逐一核对指定高度的哈希。可以重复使用 `--checkpoint` 核对较早的记录，允许链顶继续增长。使用 `--tip` 时，最终高度和哈希都必须完全一致。合计最多 32 个文件。请查看输出中的 `checkedHeights` 和 `tipPinned`。如果链已增长，可重新获取链顶或将先前的记录作为祖先检查点。如果哈希不同，请先核对分支。检查点未签名，需另行确认来源。核对一致不代表区块已经最终确定。

## Operator notes · 运维说明

See OPERATIONS.md for network rules, service configuration, test boundaries and remaining release work. 详见 OPERATIONS.md 中的网络规则、服务配置、测试范围和发布前待办事项。

## Local node report / 本地节点报告

From the extracted Core folder, run `node qbx6.mjs report cluster` while the test nodes are running. To create a file with a new name, use a shell with overwrite protection.

```sh
(set -C && node qbx6.mjs report cluster > peers.json)
```

Open the file under Network → Core peers in the private portal or the v0.5 local interface. The report queries local control endpoints only. Run it on a single machine where the node directories already coexist. Never collect separate operators' keys. No response means a node could not be sampled. A matching hash reflects the captured instant. Offline reports cannot prove ongoing connectivity or consensus. Memory values show resident and process peak usage. File size includes SQLite, WAL and shared memory at the sampling time. The report contains operational details. Keep it private.

在解压后的核心程序目录内，启动本机节点后执行上述命令。使用新文件名。在私有网站或 0.5 版本地界面的“网络”中选择“核心节点”，打开报告。报告仅读取本机管理接口，适用于节点目录本就在同一台计算机上的环境。切勿集中收集不同运营者的密钥。无响应表示无法读取节点状态。哈希相同仅代表采样时的数据，离线报告不能证明持续连接或共识。内存值为常驻内存和进程峰值。账本文件大小包含采样时的 SQLite、预写日志和共享内存文件。报告包含运维信息，请妥善保管。

## Core explorer and local replay / 核心浏览器与本地重放

With the private cluster running, save a new read-only snapshot and a full chain export. The first command uses a shell that refuses to overwrite an existing file. Run the commands in the extracted Core directory on Linux.

```sh
(set -C && node qbx6.mjs inspect cluster > core.json)
node qbx6.mjs export cluster/node1 history.jsonl
python3 verify.py history.jsonl
```

Open **Core 0.6** on the live dashboard. Choose **Open snapshot** for core.json. Node 1 supplies its latest 16 headers, ordered transaction IDs and up to 256 queued IDs. The count beside a pending ID is the number of responding nodes that also saw it. The nodes are sampled separately, so a transfer can change state during collection. The file is unsigned. It includes public miner addresses and transaction IDs. Keep it private. There are no passwords, raw transactions or signing keys in it.

Use **Verify history** with history.jsonl to check the chain from genesis in your browser. This file contains public keys, signatures and transfer details. It stays on this device. Compare the resulting tip against another trusted node. The recent snapshot alone cannot establish balances or verify signatures. The wallet and mining controls still operate on the separate 0.5 ledger.

在 Linux 上解压核心程序，启动私有集群后在解压目录执行以上命令。第一条命令防止覆盖已有文件。请使用新文件名。

在实时面板选择“核心 0.6”，点击“打开快照”并选择 core.json。节点 1 提供最近 16 个区块头、有序交易 ID 和最多 256 个待确认交易 ID。每条待确认记录旁的数字表示有多少个响应节点也看到了此交易。各节点分别采样，采集期间交易状态可能变化。此文件未经签名，包含公开矿工地址和交易 ID，请妥善保管。文件不含密码、完整交易或签名密钥。

在“验证历史”中选择 history.jsonl，即可在本机浏览器从创世区块开始重放。此文件含公钥、签名和转账详情，仅在本机处理。请用另一个可信节点核对最终哈希。仅凭近期快照无法确认余额或验证签名。钱包和挖矿功能仍使用独立的 0.5 版账本。

## Private cluster rehearsal / 私有集群演练

Use a disposable local cluster in discovery mode with three or more members and at least one test block. Pause submissions. Run `node qbx6.mjs rehearse ROOT` from the kit directory. ROOT contains all local node folders. The command reads each node's local control endpoint. Do not copy identities from separate hosts for this test.

- Exit 0 means the private check passed. All configured members agreed on the tip and pending ID set. Reciprocal links would keep the graph connected after any one member is removed. Each node replayed its ledger, and the final sample matched the first.
- Exit 2 means the check did not pass. Read the reasons, restore missing peers, allow synchronization to finish or fix the topology, and rerun. A line with one critical relay cannot pass. Exit 1 indicates an execution or configuration error.
- Replay can temporarily pause the member being checked. Schedule this during a quiet period. This test does not authorize public access, change consensus, start mining or enable a mainnet.

请在本地使用一次性测试集群，开启节点发现，至少启动三个节点并生成一个测试区块。暂停提交交易，在软件包目录运行 `node qbx6.mjs rehearse ROOT`。ROOT 包含各节点的本地目录。请勿从不同主机复制身份文件来执行此测试。

- 退出码 0 表示私有检查通过。所有节点的链顶及待处理交易编号集合一致。双向连接图在移除任意一个节点后仍可保持连通。各节点均完成账本重放，前后两次采样一致。
- 退出码 2 表示未通过。请查看原因，恢复离线节点，等待同步完成或调整拓扑后重试。依赖单个中继的线形网络无法通过。退出码 1 表示执行或配置错误。
- 重放时被检查的节点可能短暂停顿，请在空闲时运行。这项测试不会授权公开访问、修改共识、启动挖矿或启用主网。
