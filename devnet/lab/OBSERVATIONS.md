# Check one receipt across local nodes

Run these checks in a fresh extracted kit. The first uses fixtures. The second runs three temporary peers, submits a test transfer, produces two blocks on demand and stops and restarts one peer. Use 7 for Studio. Each temporary run cleans up its own data.

```sh
node qbx-observer.mjs --self-test
QBX_PROFILE=rapid QBX_TRANSPORT=hybrid node qbx-observer.mjs --lab-test 6
```

For an existing disposable cluster, follow [API.md](API.md) to start the three read-only local APIs. Use HTTP ports, not P2P ports. The dashboard reads agreement only when the operator sets QBX_OBSERVER. The CLI works separately. Replace TX_ID below with one or more distinct 64-character lowercase hex transaction IDs at the same height. Use the exact network, height and local ports. Put `--hybrid` before the IDs to count only peers reporting hybrid transport.

```sh
node qbx-observer.mjs QBX-devnet-v6 2 node1=48101,node2=48102,node3=48103 TX_ID
```

| State | How to read the result |
| --- | --- |
| unanimous | All configured nodes report the same stable tip, block hash and ordered IDs. |
| majority | A strict majority of the full roster agrees. Check unavailable or lagging nodes. |
| inconclusive | No stable majority. Wait for synchronization and check again. |
| conflict | Competing tips at one height or inconsistent block observations override any majority. Check the branch before relying on the receipt. |

Exit codes are 0 for inclusion of every requested ID, 1 for an invalid invocation or execution failure, 2 for no agreement, 3 for at least one ID missing at this height under agreement. A missing ID can appear elsewhere. New lookups sample again. Concurrent queries share a pending read at a height. The limit is four distinct heights at once per observer. Batches follow the network block limit of 32 or 64 IDs.

These are observations of operator-selected loopback services. A node name or transport report is self-reported. Correlated nodes can agree on the wrong history. Agreement is not finality, a signature proof or independent validation. Check the export using verify.py against a separately obtained checkpoint as described in README.md. Keep the 0.5 portal isolated.

# 在本机多个节点间核对回执

请在新解压的软件包中运行上方两条测试命令。第一条使用模拟数据。第二条启动三个临时节点，提交一笔测试转账，按需生成两个区块，再停止并重启一个节点。工作台使用版本号 7。测试结束后会清理临时数据。

已有临时集群的用户请按 [API.md](API.md) 启动三个本机只读接口。请填写 HTTP 端口，不要使用节点通信端口。管理员设置 QBX_OBSERVER 后，区块浏览器才显示一致性。命令行工具也可单独使用。将上方命令中的 TX_ID 换成同一高度的一个或多个交易标识，每个标识为 64 位小写十六进制且不能重复。核对网络全名、高度和本机端口。可在标识前加 `--hybrid`，只统计报告使用混合通信的节点。

- unanimous 表示所有配置节点报告的稳定链头、区块哈希和交易顺序完全一致。
- majority 表示全部配置节点中超过半数一致。请检查离线或落后的节点。
- inconclusive 表示没有稳定多数。等待同步后再试。
- conflict 表示同一高度存在不同链头或区块记录不一致。即使有多数，也要先检查分支。

退出码 0 表示全部交易均已包含，1 表示命令或运行错误，2 表示未达成一致，3 表示已达成一致但此高度缺少至少一笔交易。缺少的交易可能出现在其他高度。新查询会重新读取，同一高度的并发查询共享进行中的读取。每个实例最多同时查询四个不同高度。单批上限为 32 或 64 笔，取决于网络配置。

结果来自管理员选择的本机接口。节点名称与通信方式由节点自行报告。相关节点可能同时认可错误的历史。一致并不代表最终确认、签名证明或独立验证。请按 README.md 使用单独获取的检查点和 verify.py 重放导出记录。请将 0.5 版网站与本测试网隔离。
