# Private fleet rehearsal / 私网多节点演练

Use fresh lab identities and temporary ledgers. This workflow compares observations from separate operators. No operator needs another member's private key. It works on loopback for practice. No wallet, hosted service, automatic mining or public network is involved.

仅使用新建的实验身份和临时账本。本流程比较不同操作员的观测结果。各操作员无需其他节点的私钥。可在回环地址上演练。整个流程无需钱包、托管服务、自动挖矿或公共网络。

## Prepare the coordinator / 准备协调端

1. Use the same extracted kit and profile everywhere. In the combined source tree add `--contracts` immediately after `fleet.mjs` for v7. For a capacity network keep `QBX_PROFILE=capacity` on every command. If set, `QBX_TRANSPORT` must match the initial roster.
2. Follow the kit guide to initialize 3–16 fresh members with discovery. Keep a trusted offline copy of **only** the initial `node1/config.json` and every `nodeN/transport.pem` under `roster/` with the original relative paths. Protect the roster, which includes private endpoint addresses. Distribute only the member's own lab directory to each operator.
3. Synchronize clocks. Agree on a new random round label using 8–64 letters, digits, hyphens or underscores. Replace the illustrative labels below. Never reuse labels. Prepare one test block or more. Wait for convergence and pause all new submissions and block creation.

1. 所有节点使用同一解压包和配置。在合并源码中运行 v7 时，紧跟 `fleet.mjs` 加上 `--contracts`。容量网络的每条命令均设置 `QBX_PROFILE=capacity`。若指定 `QBX_TRANSPORT`，则必须与初始名册一致。
2. 按软件包说明初始化 3 至 16 个新节点并启用发现功能。在可信的离线协调端，仅保留初始 `node1/config.json` 及各节点的 `nodeN/transport.pem`，在 `roster/` 下保持原相对路径。名册含私网地址，需妥善保管。每位操作员只接收自己的实验节点目录。
3. 同步时钟。每轮约定新的随机标识，使用 8 至 64 个英文字母、数字、连字符或下划线。替换下方示例标识，切勿重复使用。准备至少一个测试区块，待节点同步后暂停提交和出块。

## Collect and compare / 采集与比对

Each operator runs the first command once, replacing both occurrences of `node1` with their own member name and adjusting the local directory. Collection contacts only that node's loopback control socket. It compares two snapshots around a ledger replay and creates a new file with mode 0600. A replay may pause that member briefly. Send only the report over a trusted private channel. After receiving every report, the coordinator runs the second command offline.

每位操作员将第一条命令中的两个 `node1` 换成自己的节点名，调整本地目录后执行一次。采集只连接该节点的回环控制端口，对比账本重放前后的快照，创建权限为 0600 的新文件。重放可能令本节点短暂停顿。仅通过可信私密渠道发送报告。协调端收齐报告后离线执行第二条命令。

```sh
node fleet.mjs collect cluster/node1 trial_A_7135 node1-A.json
node fleet.mjs compare roster trial_A_7135 node1-A.json node2-A.json node3-A.json
```

## Verify recovery / 验证恢复

After a passing baseline, stop one disposable member. Create at least one test block on a remaining member. Restart the stopped member, wait for synchronization and pause changes again. Each operator keeps their own signed baseline and supplies it to the next collection. The collector checks that the original tip still appears at its original height. Each new report commits to its own earlier report. The coordinator supplies the complete first group followed by the complete second group. Files within a group can be in any order.

基线通过后，停止一个临时节点，在其他节点上产生至少一个测试区块。重新启动原节点，等待同步，再次暂停更改。每位操作员保留自己的已签名基线报告，下次采集时传入。采集器核对原高度的区块哈希，新报告包含对应旧报告的摘要。协调端先传入全部基线报告，再传入全部新报告，组内顺序不限。

```sh
node fleet.mjs collect cluster/node1 trial_B_9261 node1-B.json node1-A.json
node fleet.mjs recover roster trial_A_7135 trial_B_9261 node1-A.json node2-A.json node3-A.json node1-B.json node2-B.json node3-B.json
```

## Interpret the result / 解读结果

- Exit 0 for collection confirms one file. Exit 0 for comparison requires a complete roster, valid pinned signatures, matching network, genesis, tip, pool digest, supply and counts, zero peer errors, and a reciprocal graph that stays connected after removing any single member. A successful recovery also requires a later round with greater height and the checked baseline links. A reorganization replacing the baseline requires a fresh trial.
- Exit 2 gives reason codes. Check clock skew, roster, peer state and filenames. New reports expire after 15 minutes. A recovery baseline expires after 24 hours. Capture each group within 5 minutes. Clocks may lead the coordinator by at most 30 seconds. Keep both rounds separate in time. Collect a fresh baseline for the next trial.
- `rss` and `ledgerBytes` are bytes. `peakKiB` is process peak memory in KiB. `captured` is Unix milliseconds, `uptime` is seconds and `auditMs` measures local replay round-trip time. Reconnects and page timeouts are process counters. Compare these with your own limits.
- Signatures use the temporary lab transport identity, ECDSA P-256 by default or ML-DSA-87 in hybrid mode. They authenticate reports from roster keys. Operators can misreport local state. Address diversity cannot prove separate machines or operators. This procedure does not establish outage duration, production capacity, backup restoration or mainnet readiness.

- 采集退出码 0 表示成功写入单份文件。比对退出码 0 表示名册齐全、固定证书签名有效，网络、创世区块、链头、交易池摘要、供应量和各项计数一致，没有节点错误，互连图移除任一节点后仍连通。恢复通过还要求新一轮时间更晚、高度增加且基线关联正确。若链重组替换了基线区块，需重新演练。
- 退出码 2 会给出原因代码。检查时钟、名册、节点状态和文件名。新报告有效期 15 分钟，恢复基线有效期 24 小时。每轮在 5 分钟内完成采集。节点时钟最多比协调端快 30 秒。两轮采集不可重叠。下次演练需重新采集基线。
- `rss` 和 `ledgerBytes` 单位为字节，`peakKiB` 为进程峰值内存，单位为 KiB。`captured` 为 Unix 毫秒时间戳，`uptime` 为秒，`auditMs` 为本地重放往返毫秒数。重连及分页超时为进程累计计数。请按自身资源限额评估。
- 使用临时实验传输身份签名，默认采用 ECDSA P-256，混合模式采用 ML-DSA-87。签名验证报告来源，操作员仍可误报本地状态。不同地址无法证明机器或操作员独立。本流程无法证明中断时长、生产容量、备份恢复能力或主网上线条件。

## Repeat the isolated test / 重复隔离测试

```sh
node test/fleet.test.mjs
```

The test creates three temporary peers, checks altered reports and certificates, stops one peer, advances the chain, restarts the peer and verifies both rounds after all three peers stop. Add `--contracts` for v7 in the combined source tree.

该测试创建三个临时节点，检查被修改的报告和证书，停止一个节点，推进链高度，再重启该节点。所有节点停止后，离线验证两轮报告。在合并源码中测试 v7 时加上 `--contracts`。
