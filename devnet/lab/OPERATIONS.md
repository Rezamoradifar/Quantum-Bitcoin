# QBX devnet 6 · Operator notes / 运维说明

## Scope and limits

The default configuration stays on 127.0.0.1. Only a fixed roster of 2–16 nodes is supported. Discovery exchanges approved node names. It cannot enroll new operators. This is a private test protocol with deliberately small proofs. Keep it off the public Internet. No public seed service, public transaction API, asset bridge, fees, automatic mining or production wallet recovery service is included.

Payments use ML-DSA-87. Default transport certificates use P-256. New hybrid rosters use ML-DSA-87 and X25519MLKEM768. A successful test does not establish resistance of the entire network to quantum attacks. SQLite keeps all retained branches. Startup replays the entire selected chain and checks account deltas, the transaction index, supply and pending reservations. Large forks, long histories and disk growth still require measurements and operational limits.

### Network and ledger

- The chain is QBX-devnet-v6. The doctor command prints the genesis fingerprint. Integers use 100,000,000 base units per QBX. There is no premine. The block subsidy starts at 50 QBX, halves every 210,000 blocks and rounds down. The upper bound is 21 million QBX.
- Payments cover network, sender public key, recipient, amount and nonce. The address is SHA3-256 of the compact JSON array [network,"address",publicKeyHex]. The first nonce is zero. Only confirmed funds are spendable in the pool. The pool holds up to 256 payments, and a block contains up to 32 payments within 480 KiB.
- Each header commits to its parent, timestamp, target bits, miner, transaction count and ordered Merkle root. The proof uses SHA3-512 with 10–16 leading zero bits. Initial difficulty is 12. Every 16 blocks the difficulty moves by at most one bit based on 15 intervals of 600 seconds. Each timestamp increases and must be at most 120 seconds ahead of the verifier.
- Nodes select the most cumulative work, adding 2^bits per block. The lower hash wins a tie. A database transaction rolls back the losing branch and validates the replacement. Still-valid detached payments can reenter the pending queue. A confirmation is reversible.
- Mutual TLS 1.3, a local certificate authority and pinned certificate fingerprints identify members. Peers compare chain ID, protocol version, genesis and time. The frame format is a four-byte big-endian size followed by a UTF-8 JSON object, at most 1 MiB. Nodes exchange transaction IDs before requesting missing bodies. Pending announcements share a 40 ms timer starting with the first change. A new tip triggers an immediate update. Block locators find a common ancestor. Replies contain at most two blocks. Heartbeats and reconnect timers recover lost links.
- When both peers advertise `anchorProbe`, a routine continuation on the same connection carries only the last verified block hash. If that block has left the serving chain, a matching `miss` triggers one full lookup, adding one round trip. Initial requests, reconnects and links to older peers use the full locator. Compare `probes`, `probeMisses` and `pageTimeouts` in the node statistics.
- If the first two blocks from an ordinary lookup are already on the local chain and the gap to the next higher sample is at least 16 heights, one follow-up can include up to 32 intermediate hashes. If the peer switches forks and the next duplicate pair matches the highest sample or an older fallback, the node can adjust the search once more. On the final adjustment, unused slots sample the largest remaining gaps on the active chain in case the peer switches again. Gap splitting stops when every gap spans at most five heights or the list is full. For chains up to height 310, any remaining slots favor blocks with more confirmed transactions. Newer blocks win ties. This uses the local transaction index and can avoid downloading a large signed block again. Both lookups replace normal continuations and preserve the 64-hash limit. Check `refinements` for the count. Saved side-branch lookups skip this step.
- In peer statistics, `syncRequestBytes` counts outbound `get` frames and `syncReplyBytes` counts outbound `page` and `miss` frames. Both include the four-byte length prefix and exclude TLS overhead. They count bytes queued for transmission across all links since the process started. They reset on restart and do not confirm delivery.
- The local CLI uses a separate loopback listener authenticated with the local node certificate. The control file contains only a port number. Do not copy node keys to wallets, share node directories or expose this listener.

## Before buying hosts

1. Run the clean ZIP checks on Linux. Compare the results with the enclosed report. Prepare distinct operators, expected peer names, private network addresses, clock synchronization, alert ownership and a recovery plan.
2. Example for three future private addresses. Create a JSON file called hosts.json containing `["10.40.0.11","10.40.0.12","10.40.0.13"]`. Replace the examples with actual private interface addresses at provisioning time. Run `node qbx6.mjs init new-cluster 3 46100 discovery hosts.json` once on a trusted offline machine. Each peer listens on its listed private IP and a distinct TCP port starting at 46100. Only allow the intended peers over the private network.
3. Generate fresh identities just before a test. Certificates expire after 30 days. The temporary CA key is deleted. To rotate the entire roster, prepare a replacement cluster, retain verified ledger backups, coordinate a stop and restore on empty node directories, then verify every peer. There is no online rotation service. Each machine needs only its own node directory.
4. The optional qbx-devnet@.service template assumes a dedicated qbx system user, a read-only application tree at /opt/qbx-core, a node directory such as /var/lib/qbx/node1 owned by qbx, and a compatible node executable under /usr/local/bin or /usr/bin. The template is provided for future staging only. Check it with `systemd-analyze verify qbx-devnet@.service` on the target system. Use a single instance such as qbx-devnet@node1 per directory. The service runs a peer only. It never mines or unlocks a wallet.
5. For a live staging rehearsal, check status, time, peer count, errors, disk space and backup recovery on each host. Compare the same block height and hash on all peers. Measure behavior across real routes with distinct operators, variable latency, outages and an extended soak before sizing servers.
6. Keep mainnet on hold pending a reviewed consensus specification, independent implementation checks, reviewed key custody and recovery, participation and incentive rules, production difficulty and timestamp policy, capacity limits, external review, release signing and a separately approved genesis. Never migrate these test balances.

## 适用范围和限制

默认配置仅使用 127.0.0.1。网络支持 2 至 16 个预先登记的节点，节点发现只交换名单内的名称。工作量证明难度特意设得很低。请勿在公网开放此版本。该版本没有公共种子服务、公共交易接口、资产桥、手续费、自动挖矿或生产钱包恢复服务。

转账使用 ML-DSA-87。通信证书默认使用 P-256。新建混合模式集群可使用 ML-DSA-87 和 X25519MLKEM768。通过测试并不代表整个网络具备抗量子攻击能力。SQLite 保留各分支。启动时重放当前主分支并核对账户变动、交易索引、发行量和待处理余额。仍需测量长分支、长历史及磁盘增长。

### 网络与账本

- 链标识为 QBX-devnet-v6。doctor 命令显示创世指纹。每个 QBX 等于一亿个最小单位，无预挖。初始区块奖励为 50 QBX，每 210,000 个区块减半并向下取整，发行上限为 2,100 万 QBX。
- 转账签名涵盖网络、发送方公钥、收款地址、金额和序号。地址由网络标识、地址标签和公钥组成的紧凑 JSON 数组经 SHA3-256 计算得到。序号从零开始。待处理队列仅使用已确认的余额，最多容纳 256 笔交易。每个区块最多 32 笔交易，大小上限为 480 KiB。
- 区块头包含父区块、时间、难度、矿工地址、交易数量和有序默克尔树根。工作量证明使用 SHA3-512，要求前导零位数为 10 至 16 位，初始为 12 位。每 16 个区块调整一次，每次最多一位，目标间隔 600 秒。时间戳必须递增，最多领先本机 120 秒。
- 节点选择累计工作量最大的分支，工作量相同时选取哈希值较小的分支。切换分支时使用数据库事务。失去确认但仍有效的转账可以重新进入队列。已确认交易仍有可能被重组。
- 节点通过双向 TLS 1.3、私有证书颁发机构和固定证书指纹验证身份，并比对链标识、版本、创世指纹及时间。消息采用四字节大端长度和 UTF-8 JSON，最长 1 MiB。节点先交换交易编号，再请求缺少的交易。首次变更启动 40 毫秒的合并计时器，收到新区块后立即更新。定位共同祖先后，每次最多传两个区块。断线后自动重连。
- 双方均声明支持 `anchorProbe` 时，同一连接上的常规续传请求只携带最后一个已验证区块的哈希。如果该区块已离开对方的主链，收到匹配的 `miss` 后会用完整定位列表重试一次，增加一次往返。首次请求、重连和与旧版节点通信时使用完整定位列表。可在节点统计中对比 `probes`、`probeMisses` 和 `pageTimeouts`。
- 普通定位首次返回的两个区块均在本地主链上，且与上一个更高采样点相差至少 16 个高度时，下一次请求可携带最多 32 个中间哈希。如果对端切换分支后又返回两个重复区块，且匹配最高采样点或较早的回退哈希，节点可再调整一次搜索范围。最后一次调整时，用剩余位置在主链上最大的间隔中补充采样，以应对对端再次切换分支。当所有间隔均不超过 5 个区块高度或列表已满时，停止拆分间隔。若链高不超过 310 且仍有空位，节点会根据本地交易索引，优先补充已确认交易较多的区块哈希。交易数量相同时优先选择较新的区块。这样可以减少重复下载含有大量签名交易的区块。两次定位均替换常规续传请求，每次最多携带 64 个哈希。可查看 `refinements` 统计次数。使用已保存的竞争分支记录时跳过此步骤。
- 节点统计中的 `syncRequestBytes` 记录发出的 `get` 帧字节数，`syncReplyBytes` 记录发出的 `page` 和 `miss` 帧字节数。两者均包含 4 字节长度前缀，不含 TLS 开销。统计范围为进程启动后所有连接中已进入发送队列的字节，重启后清零，不能用于确认对端已收到数据。
- 命令行使用独立的本地回环接口，凭本节点证书认证。控制文件只含端口号。请勿共享节点目录或开放控制接口。

### 服务器准备与上线条件

1. 在 Linux 上解压运行完整测试。提前确定运营方、私网地址、时钟同步、告警负责人和恢复方案。
2. 上面 hosts.json 示例中的三个地址仅用于规划。部署时换成实际私网地址，在可信的离线计算机上执行一次初始化命令。各节点按顺序使用从 46100 开始的不同 TCP 端口，只允许指定节点通过私网连接。
3. 测试前新建身份。证书有效期为 30 天，临时根证书私钥在初始化完成后删除。更换证书时应先验证备份，创建新集群，协调停机并恢复到空目录，再逐一核对节点。本版本没有在线轮换服务。每台计算机只接收自己的节点目录。
4. 可选的系统服务模板使用专用 qbx 用户、只读程序目录 /opt/qbx-core 和由 qbx 用户管理的数据目录 /var/lib/qbx/node1。请在目标机器确认 Node.js 路径和服务模板。每个目录只启动一个实例。该服务只运行节点，不会挖矿或解锁钱包。
5. 后续在不同主机上检查网络延迟、断线恢复、长时间运行、磁盘空间、备份恢复和同一高度的区块哈希，再评估实际配置。
6. 主网仍需完成共识规范评审、独立实现比对、密钥管理与恢复、参与和激励规则、正式难度与时间策略、容量限制、外部审查、版本签名及独立创世审批。请勿迁移测试余额。

## Pending payment synchronization / 待处理转账同步

When a peer omits requested payments, the receiver retries those IDs after 0.5, 1 and 2 seconds. It stops retrying after three retries until the announcement is withdrawn and repeated or the chain tip changes. A payment with a missing earlier nonce waits for its sender's sequence to advance. A request still unanswered after 10 seconds closes that connection even if heartbeats arrive. Normal reconnect backoff applies. Inspect inventoryRetries, inventoryExhausted, inventoryTimeouts and nonceGaps in the peer statistics during a local test.

如果对端漏发请求的转账，接收节点会在 0.5 秒、1 秒和 2 秒后重试。三次重试后停止，直到对端撤回并重新公告，或链顶发生变化。序号不连续的转账会等待发送方补齐前序交易。即使仍有心跳，请求超过 10 秒没有响应也会断开连接，随后按正常退避策略重连。在本地测试时可查看节点统计中的 inventoryRetries、inventoryExhausted、inventoryTimeouts 和 nonceGaps。

## Interrupted history check / 历史同步中断测试

Run `node --test --test-name-pattern=1024 test/peers.test.mjs` from the extracted Core directory on Linux. A temporary source builds 1,024 blocks with 128 payments from four disposable signers. At block 256 the source holds the next page. The test stops the relay and follower, restarts the isolated follower and checks the durable head before restarting the relay. Each restarted node must accept exactly 768 additional blocks, match the source audit and preserve all four nonces and the recipient balance. The test deletes its working directory on exit.

The two child processes run with a 64 MiB limit on V8 old space. Total process memory includes other allocations. Compare peakKiB (peak resident memory per process in KiB) and ledgerBytes (SQLite, WAL and shared memory in bytes) before interruption and after restart. Each process restart resets its peak. Page requests are paced by both encoded size and message frequency.

在 Linux 上进入解压后的核心程序目录，执行 `node --test --test-name-pattern=1024 test/peers.test.mjs`。临时源节点生成 1,024 个区块，包含四个临时发送方签名的 128 笔转账。到达第 256 个区块时暂停下一页，强制停止中继及跟随节点。先单独重启跟随节点并检查持久化链顶，再重启中继。两者各自只需接收剩余 768 个区块。测试会比对源节点的账本核验结果、四个发送方的序号及收款方余额，退出后删除临时目录。

两个子进程的 V8 老生代上限为 64 MiB，进程还会使用其他内存。比较中断前和重启后的 peakKiB（单进程峰值常驻内存，单位 KiB）与 ledgerBytes（SQLite、预写日志及共享内存文件总字节数）。重启会重置峰值。分页请求会按编码大小及消息频率控制发送间隔。

## Resuming a competing branch / 竞争分支续传

When a peer offers a branch with more cumulative work, the current balance and receipt view stays on the selected chain until the competing blocks win under the existing selection rules. After validating a page on a competing branch, the node records the last accepted block hash for that peer in SQLite. Opening an older writable Core 0.6 database creates the missing table automatically. The record contains no private key or payment body.

After a disconnect or a verified restore, the first request can offer this saved hash, the active tip and up to 14 earlier hashes sampled from the last 128 parent links on the competing branch. On an open connection, these samples are included for that saved competing branch when the peer lacks anchorProbe or returns a matching miss. Ordinary active-chain requests omit them. The two resume counters below still describe the first request only. If the sender replaced only the end of that branch, the relay can resume from a shared sample. In a full locator the remaining active-chain hashes stay in order and genesis is always last. The request fits the existing 64-hash limit. A deeper change can still require downloading the branch again. A restart during a page may repeat part of that page. Every block still passes normal validation before adoption. The hint is optional and never affects cumulative work. Restarting the process resets the status counters. In `node qbx6.mjs status cluster/node2` check branchResumes for accepted hints and branchFallbacks for responses that started at an earlier sample or a common active block. Continue comparing the actual tips and audit results. During a long fork, also measure disk space for both branches and the SQLite write-ahead log. This release does not prune stored branches.

对端提供累计工作量更大的分支时，余额和回执仍以当前主链为准，直到竞争分支按现有规则胜出。验证完一页竞争分支区块后，节点会在 SQLite 中按对端保存该页最后一个已接受区块的哈希。以可写方式打开旧版 0.6 数据库时会自动创建缺少的表。续传记录不含私钥或转账正文。

断线重连或从已核验的备份恢复后，首次请求可依次提供续传哈希、主链链顶哈希，以及从竞争分支最近 128 个父链接中抽取的最多 14 个较早哈希。连接未中断时，若对端不支持 anchorProbe 或返回匹配的 miss，后续请求该竞争分支时会携带这些采样点。正常的主链请求不携带采样点。下述两个续传计数器仍只统计首次请求。如果对端仅替换了分支末尾，中继节点可以从双方共有的采样点续传。完整定位列表中的其余主链哈希保持原有顺序，创世区块哈希始终位于末尾。请求仍遵守最多 64 个哈希的限制。更深的变更仍可能需要重新下载分支。处理一页期间重启可能会重复接收该页的部分区块。采用前仍须按正常规则验证区块，续传记录不会影响累计工作量。重启进程后统计计数归零。执行 `node qbx6.mjs status cluster/node2`，查看 branchResumes（采用续传记录）和 branchFallbacks（回退至较早采样点或主链共同区块）。仍需核对实际链顶和账本核验结果。处理长分支时，同时监测两个分支和 SQLite 预写日志的磁盘占用。本版本不会自动清理已存储的分支。

To repeat the extended checks from an extracted package, run `node --test test/recovery.test.mjs`. They use a temporary older schema, three forced follower restarts, a changed source branch, Python replay and a payment sequence supplied over two different links. The tests bind only to loopback and create disposable identities.

解压后执行 `node --test test/recovery.test.mjs` 可重复扩展检查。测试使用旧版临时数据库结构，强制重启跟随节点三次，检查源分支切换、Python 重放及通过两条不同连接补齐转账序号。测试仅使用本机回环地址和临时身份。

## Interrupted pages and disk checks / 分页传输中断与磁盘检查

Check `stats.partialFrames` and `stats.partialBytes` in the node status before and after a link outage. They count unfinished peer messages discarded on close and the bytes already received for those messages, including any length prefix. They reset at process startup. A truncated page contributes no blocks. After reconnect, the node asks for a complete page from a validated block. Compare the tip, balances and pending nonces again after synchronization. These counters do not measure transport overhead or bytes sent by the other peer.

The extended checks cut a two-block transfer twice and switch between two long branches eight times with a full queue. The 64 MiB disk check applies only to the sampled SQLite database, WAL and shared memory files in this fixture. It does not impose a storage quota. Both branches stay on disk. Check free space before a private rehearsal and allow room for backups. If an earlier payment returns to a full queue, the last payment may no longer fit. Check its receipt and the sender's next nonce before resubmitting it.

在断线前后查看节点状态中的 `stats.partialFrames` 和 `stats.partialBytes`。前者统计连接关闭时丢弃的不完整消息数，后者统计这些消息已接收的字节数，包括已收到的长度前缀。进程重启后计数归零。节点不会应用不完整分页中的任何区块。重新连接后，节点从已验证的区块开始请求完整分页。同步完成后再次核对链头、余额和待处理转账序号。这两个计数不包括传输层开销，也不表示对端发送的总字节数。

扩展检查在传输两个区块时两次中断连接，并在队列已满时让两条长分支交替胜出八次。64 MiB 仅用于检查该测试中采样的 SQLite 数据库、预写日志和共享内存文件总大小。系统没有设置磁盘配额，两条分支都会保留。私网演练前请检查可用空间并预留备份空间。如果序号较早的转账重新入队，队尾转账可能因容量不足而被移出。重新提交前请核对回执和发送方的下一个序号。

## Catch-up and branch changes / 追赶同步与分支切换

A joining node can receive a list of pending transfers before their funding blocks arrive. It saves the latest list for each connection and requests missing transfers when the local and remote tips agree. It waits for the current page or transfer batch to finish first. Compare pending IDs only after the nodes reach the same tip. The seventh extended check delays 40 pages and sends one complete list of 64 pending transfers while the relay is still behind.

During a fork, the node keeps block IDs and applies saved undo data inside a transaction. It validates the incoming branch one block at a time. If the branch wins, the node checks the displaced blocks and restores eligible payments in sender order, rechecking signatures before requeueing. The eighth check switches away from a branch with 1,024 signed transfers, verifies the queue after restart and switches back. A rejected candidate must leave the tip, balances and pending IDs intact. Memory still grows with the number of block IDs and payment records. Allow disk space for both branches and time for full signature replay.

新节点可能在收到入账区块前就收到待处理转账列表。节点会为每条连接保留最新列表，等当前分页或转账批次完成且双方链头一致后，再请求缺少的转账。请在链头一致后比较待处理转账的标识符。第七项扩展检查对 40 个分页逐一延迟发送。中继节点仍在追赶时，上游只发送一次含 64 笔待处理转账的完整列表。

发生分叉时，节点保留区块标识符，在数据库事务中应用已保存的回退数据，并逐块验证候选分支。若候选分支胜出，节点会检查被替换的区块，按发送方顺序恢复符合条件的转账，重新入队前再次验证签名。第八项检查从含 1,024 笔签名转账的分支切换到另一分支，重启后核对队列，再切回原分支。拒绝候选区块后，链头、余额和待处理转账标识符应保持不变。区块标识符和转账记录越多，占用的内存仍会增加。请为两条分支预留磁盘空间，并为完整重放和验签预留时间。
