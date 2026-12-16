# QBX Lab · 16 December 2026

[Release 43 data · 第 43 版数据](lab-43.json) · [Queue measurements · 队列测量](queue-bench.json) · [Difficulty comparison · 难度比较](difficulty.json)

Run `python3 QBX-Lab.zip --verify` to validate the embedded releases and run the offline tests before starting peers. The last line names the tested archive digest, Core versions and counts. Use the extracted source tree for the following checks after rebuilding the outer archive. Clock tests simulate only the inspector. Use the foreground trials in the guide for real elapsed time. The review JSON lists the other commands. Tests of previous releases require the private checkout and its Git history.

启动节点前运行 `python3 QBX-Lab.zip --verify` 验证内嵌版本并执行离线测试。末行显示实际测试的压缩包摘要、核心版本和测试数。在解压源码中重建外层压缩包后，可执行下列检查。时钟测试仅模拟检查工具。请使用指南中的前台测试测量实际运行时间。其余命令见评审 JSON。涉及旧版本的测试需要私有仓库和 Git 历史。

```sh
python3 -B scripts/release-lab.py
python3 -B test/lab-verify.py
python3 -B test/trial-clock.py
python3 -B test/lab-trials.py
node test/rejoin-43.mjs --package
node test/rejoin-43.mjs --package --contracts
```

[Lab results · 实验结果](../public/QBX-Lab-Trials.txt) · [Release 42 data · 第 42 版数据](lab-42.json) · [Block processing · 区块处理](tx-paths.json) · [Release 41 · 第 41 版](lab-trials.json) · [Read benchmark · 读取基准](read-performance.json) · [Reproduction · 复现步骤](../scripts/lab/README.md)

From the extracted source directory, run `python3 -B scripts/release-lab.py` to recreate the outer archive before running `python3 -B test/lab-bundle.py`. The latter rebuilds once more and checks both versions with temporary local nodes. For the site tests, install the pinned development dependencies first. Run `python3 -B test/lab-trials.py` to exercise interruption, replay and incomplete evidence. Use `python3 -B review/verify-rehearsal.py` to check the economic scenarios. The measurements below refer to previous releases.

从解压后的源码目录运行 `python3 -B scripts/release-lab.py` 重建外层压缩包，再运行 `python3 -B test/lab-bundle.py`。此测试再次重建压缩包，使用临时本机节点验证两个版本。运行网站测试前，请先安装锁定版本的开发依赖。使用 `python3 -B test/lab-trials.py` 检查中断、重放和记录缺失。使用 `python3 -B review/verify-rehearsal.py` 核对经济模型。下方保留旧版测量结果。

# QBX private release review · 16 December 2026

[Recovery measurements](recovery-trials.json) · [Transfer benchmark](transfer-performance.json) · [Bilingual report](../public/QBX-Recovery-Trials.txt) · [Issuance proposal](LAUNCH-CANDIDATE.md) · [Model output](issuance-proposal.json)

Use a fresh private checkout with versions 38 and 39 in its history. Run from the project root on Linux. Use the supported Node.js and Python versions, curl and the project dependencies. The release commands rebuild local archives. Compare the recorded checksums with the saved release before rebuilding. Endurance uses a disposable loopback cluster and removes it on exit. Each extended run stops a peer for ten blocks in each of 40 rounds. Every fifth round also restarts two other peers together with four transfers pending. The timed mode spaces the same work over a requested interval and checks the observer while waiting. The ten-minute trials can run at the same time. Do not add their wall times together.

请在 Linux 上使用含第 38 和 39 版历史记录的全新私有源码副本。从项目根目录运行，准备支持的 Node.js、Python、curl 和项目依赖。发布命令会重建本地压缩包，重建前请先核对保存版本的摘要。耐久测试使用临时回环集群，结束后删除。每次扩展测试共 40 轮，每轮让一个节点离线十个区块。每五轮在四笔交易待确认时同时重启另外两个节点。定时模式把同一批工作分布到指定时间段，等待时检查观察节点。两次十分钟测试可以并行执行，不能将两者时长相加。

```sh
set -e
npm test
node_modules/.bin/tsc --noEmit
python3 -B scripts/release-core.py --test
python3 -B scripts/release-contracts.py --test
python3 -B scripts/release-miner.py
python3 -B scripts/release.py
python3 -B scripts/release-server.py
python3 -B scripts/release-guides.py
(cd public && sha256sum --check *.sha256)
python3 -B test/package.py
python3 -B test/miner.py
python3 -B test/server-setup.py
python3 -B test/server.py
node test/mobile-loopback.mjs
node test/kit-signatures.mjs
node test/upgrade.mjs 6d7e8eb6186657c4fdb85e9e2ca02d2e76ad0b9a
node test/portfolio-upgrade.mjs --package
node test/loopback-load.mjs
node test/dashboard-load.mjs --million
QBX_TRANSPORT=hybrid node test/inspect-load.mjs --package
QBX_TRANSPORT=hybrid node test/contract-history.mjs --package
for kit in "" "--contracts"
do
  node test/perf-transfers.mjs $kit
  node test/upgrade-flow.mjs --package $kit
  node test/fleet-maximum.mjs --velocity $kit
  node test/rapid-cadence.mjs --velocity $kit
  node test/endurance.mjs --extended $kit
  node test/endurance.mjs --extended --package $kit
  node test/endurance.mjs --minutes=10 --package $kit
  for profile in standard capacity rapid velocity
  do
    QBX_PROFILE=$profile node test/dev-requests-live.mjs $kit
    QBX_PROFILE=$profile QBX_TRANSPORT=hybrid node test/observer-network.mjs --package $kit
    QBX_PROFILE=$profile QBX_TRANSPORT=hybrid node test/partition.mjs --package --full-pool $kit
  done
done
```

The previous unpaced stress run on both version 39 kits hit the clock guard after the height 304 checkpoint. The updated driver waits for the clock. It leaves network validation intact. The direct HTTP test simulates the worker environment. Run `python3 -B test/mobile.py` separately with Playwright and a working Chromium executable for full browser coverage. Check installation on physical phones independently. No production performance or security guarantee follows from these local checks.

第 39 版的两次未限速压力测试在高度 304 检查点后触发时钟限制。更新后的测试程序会等待时钟，不改变网络验证。HTTP 测试模拟工作线程环境。浏览器测试需另行准备 Playwright 和可运行的 Chromium，并执行 `python3 -B test/mobile.py`。还需在真实手机上验证安装。单机结果不能保证生产性能或安全性。

## Historical measurements · 历史数据

The following archive hashes belong to older releases. Use the recovery report above for the current kits.

下面的摘要属于历史版本。当前软件包请以上方恢复测试报告为准。

## Version 39 · 15 December 2026

## Velocity and recovery · 极速模式与恢复测试

[Measured results and five archive hashes](velocity-trials.json) · [English and Chinese report](../public/QBX-Velocity-Trials.txt)

Use a disposable checkout containing the previous private revision for the upgrade tests. Run from the project root on one machine with no existing peer data. The commands rebuild local ZIPs. Each cadence test schedules nine full blocks over 90 seconds. The HTTP run uses eight local clients. The million reads call a handler in one process. These tests do not measure public capacity. The kits contain checksums. The release rehearsal signs temporary copies with disposable keys.

上方链接包含实测数据、五个压缩包的摘要和双语报告。升级测试需要包含上一私有版本的临时源码副本。请在没有现有节点数据的单台主机上从项目根目录运行。命令会重建本地压缩包。每次节奏测试在 90 秒内生成九个满块。HTTP 测试使用八个本机客户端。百万次读取由单一进程直接调用处理函数。这些结果不能证明公网容量。下载包附带校验和。签名演练仅使用临时密钥和临时副本。

```sh
set -e
npm test
node_modules/.bin/tsc --noEmit
python3 -B scripts/release-core.py --test
python3 -B scripts/release-contracts.py --test
python3 -B scripts/release.py
python3 -B scripts/release-server.py
(cd public && sha256sum --check *.sha256)
python3 -B test/package.py
python3 -B test/miner.py
python3 -B test/server-setup.py
python3 -B test/server.py
node test/kit-signatures.mjs
node test/upgrade.mjs 74467fcf158cabb10d3b70fb85f38023e3c5cdd7
node test/portfolio-upgrade.mjs --package
node test/loopback-load.mjs
node test/dashboard-load.mjs --million
QBX_TRANSPORT=hybrid node test/inspect-load.mjs --package
QBX_TRANSPORT=hybrid node test/contract-history.mjs --package
for kit in "" "--contracts"
do
  node test/fleet-maximum.mjs --velocity $kit
  node test/rapid-cadence.mjs --velocity $kit
  node test/endurance.mjs $kit
  node test/endurance.mjs --package $kit
  for profile in standard capacity rapid velocity
  do
    QBX_PROFILE=$profile QBX_TRANSPORT=hybrid node test/observer-network.mjs --package $kit
    QBX_PROFILE=$profile QBX_TRANSPORT=hybrid node test/partition.mjs --package --full-pool $kit
  done
done
```

The previous measurements below belong to version 38. Use the Velocity report for version 39 archive checksums.

下方为第 38 版历史结果。第 39 版压缩包校验和见上方极速模式报告。

## Rapid and receipt observations · 快速模式与回执观察

Use [the run data and release hashes](observer-trials.json) and [the bilingual report](../public/QBX-Observer-Trials.txt) for this candidate. The scripts use temporary loopback nodes. Run them from the trusted private checkout. Each cadence check produces three full blocks on a fixed schedule after funding. The Web 0.5 read test uses synthetic SQLite data. The figures describe individual runs on one host. The release rehearsal signs disposable copies with temporary keys. The downloaded kits have checksums only.

本次候选版本的运行数据、压缩包摘要与双语报告见上方链接。在可信的私有源码目录内运行下列脚本。节点只使用本机回环地址和临时数据。每次节奏测试在测试账户获得余额后，定时生成三个满块。网页版 0.5 的读取测试使用模拟 SQLite 数据。结果仅代表单台主机上的单次测试。发布演练使用临时密钥签署测试副本，下载包仅提供校验和。

```sh
python3 scripts/release-core.py --test
python3 scripts/release-contracts.py --test
node test/kit-signatures.mjs
node test/upgrade.mjs ab2af8c4bfeadef00adbd247c35dc9510f24953b
node test/loopback-load.mjs
for kit in "" "--contracts"
do
  node test/fleet-maximum.mjs --rapid $kit
  node test/rapid-cadence.mjs $kit
  for profile in standard capacity rapid
  do
    QBX_PROFILE=$profile QBX_TRANSPORT=hybrid node test/observer-network.mjs --package $kit
    QBX_PROFILE=$profile QBX_TRANSPORT=hybrid node test/partition.mjs --package --full-pool $kit
  done
done
```

The first fleet attempt created funding blocks too rapidly and reached the six-second clock tolerance. The revised test waits for the next real second before each funding block. Production rules were unchanged by this correction. The observer CLI now completes module initialization before its integration test imports the API. Both corrections passed on the extracted kits.

首次测试连续生成测试账户的资金区块，触发六秒时钟限制。修正后的测试在生成下一个资金区块前等待真实时钟进入下一秒。此修正未调整时间规则。观察工具现在先完成模块初始化，再由集成测试加载接口。两个解压包均通过修正后的测试。

## Previous private rehearsal · 上一轮私有网络测试

Use the [previous measurements and ZIP hashes](private-trials.json) with the [bilingual test report](../public/QBX-Private-Trials.txt). The earlier measurements below identify the previous builds. Every operator process used temporary data on a single Linux host. The site wallet remains on 0.5. Both Core versions now include TRANSPORT.md, CAPACITY.md, FLEET.md, API.md and RELEASE.md.

上次测试的结果与压缩包摘要见上方链接。下方旧记录对应上一版软件包。所有节点均在同一台 Linux 主机使用临时数据。网页钱包仍使用 0.5 版。两个核心版本均包含通信、容量、节点验证、接口与版本签名的双语说明。

Run the following checks separately in the private source tree. The full roster test starts 16 loopback processes, deliberately stops four of its own temporary processes and removes the entire fixture on completion. Do not use any existing node directories or real signing material.

在私有源码目录内分别运行下方命令。完整名单测试会启动 16 个本机进程，主动停止其中 4 个临时进程后重新启动。完成后清除本轮临时数据。禁止使用已有节点目录及真实签名材料。

```sh
node test/kit-signatures.mjs
node test/fleet-maximum.mjs
node test/fleet-maximum.mjs --contracts
QBX_PROFILE=capacity QBX_TRANSPORT=hybrid node test/partition.mjs --package --full-pool
QBX_PROFILE=capacity QBX_TRANSPORT=hybrid node test/partition.mjs --package --full-pool --contracts
QBX_TRANSPORT=hybrid node test/inspect-load.mjs --package
QBX_TRANSPORT=hybrid node test/contract-history.mjs --package
node test/upgrade.mjs b1353de426817505cf135efe573ccb9085ad1b6a
```

For the current kits run `python3 scripts/release-core.py --test` and `python3 scripts/release-contracts.py --test` in a disposable checkout. These rebuild their ZIPs. Confirm the hashes match the new measurements. Test signers are ephemeral. Publication of a checksum does not authenticate a publisher.

在一次性检出目录执行上方两个打包测试命令，重新生成压缩包。请根据最新测量文件核对哈希。测试签名密钥是临时生成的。单独提供校验值无法认证发布者身份。

## Earlier baseline · 早期基准

**Keep all ledgers private.** This evidence covers a local rehearsal. Independent review, multi-host operations and production capacity remain open. No launch credentials or real balances are required.

[Measurements and file hashes](measurements.json) identify the exact tested artifacts. Use a disposable Linux workspace with the locked dependencies, Node 24.24.0, OpenSSL 3.5.10 and Python 3.12. Record the Git tree, toolchain and hashes before repeating tests. Older reports in the kits describe their own dated runs.

## Evidence to reproduce

```sh
(cd public && sha256sum -c *.sha256)
npm test
node --test test/signature-vectors.test.mjs test/action-interop.test.mjs test/interop.test.mjs
node test/dashboard-load.mjs --million
node test/partition.mjs --package --full-pool
node test/partition.mjs --package --full-pool --contracts
node test/inspect-load.mjs --package
python3 -B test/server.py
```

For complete package tests, extract the Core archives into new temporary folders. In each kit verify `sha256sum -c SHA256SUMS`. Run `node check.mjs --full` in 0.6. In 0.7 run `node qbx7.mjs doctor` then `node --test --test-concurrency=1 test/readiness.test.mjs test/contracts.test.mjs`.

### Signature checks

The [NIST ACVP data](https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files/ML-DSA-sigVer-FIPS204) in test/ML-DSA-87-sigVer.json combines group 5 of prompt.json with expectedResults.json by case ID. The fixture records both source blob IDs. Cases 61–75 cover the external pure verification interface with contexts. Both Node crypto and the wallet library accepted 63, 65 and 73 and rejected the remaining 12. Additional tests cross-check signatures over Core 0.6 payments and 0.7 contract deployments. Web 0.5 has separate OpenSSL interoperability tests. No certification or independent audit has been awarded.

For third-party review, record the exact revision and scope. Check signing formats and chain separation, entropy and key lifecycle, encrypted backup recovery, protocol and VM state transitions, consensus and restart behavior, implementation dependencies and release provenance. Require a report documenting findings, resolution, retests and residual risk. The private network uses P-256 transport certificates. Transaction signatures alone do not establish end-to-end post-quantum protection.

### Network rehearsal

The rehearsal CLI is documented in each Core kit. It checks a single host with a fixed roster and local control connections. Each member replays its own database. The Python verifier separately replays exported data. A second implementation does not supply independent organizational oversight. Tests with five local processes cover a paused relay, disconnection, recovery and 256 pending actions. Core 0.7 counts the deployment as a separate transaction. No public operator has joined.

Before any public test, define membership and consensus rules for independent operators and choose a single protocol candidate. Conduct a separately authorized private multi-host exercise with distinct operators, restore from verified backups, compare checkpoints, document rollback and run an extended soak. Do not copy real node identities into the local rehearsal. Web 0.5, 0.6 payments and 0.7 contracts use distinct ledgers. No balance migration is implied.

### Read capacity

The GET benchmark uses an in-memory SQLite adapter with prepared statements, synthetic metadata for 10,001 blocks and a single new tip halfway through the million-call run. It invokes the compiled GET handler in one process with batches of up to 64 and consumes each JSON response. A fresh database wrapper forces a cache miss for the first 4,096-call control. A stable wrapper models repeated calls in one worker. Every call reads the head. Concurrent misses can repeat aggregate queries. The one-entry cache is valid for one database binding, tip and rolling-window second.

The long run included 83,335 full snapshots and 916,665 unchanged responses. It excludes HTTP transport, hosted database latency, asset loading, browser work and concurrent writes. Treat timings as local evidence only. For a future staging exercise, specify visit duration, peak concurrency, request mix, regions and response targets. Measure cache reuse, SQL volume, p95 and p99 latency, errors, data freshness during writes and recovery on the actual deployment stack. One million open dashboards polling every five seconds would average 200,000 checks per second before any other traffic.

### Release decision

Keep mainnet disabled. A launch decision also needs a reviewed chain specification and genesis, difficulty and issuance policy, operator governance, incident response, key custody, signed reproducible releases, and a separately authorized launch. The rehearsal command cannot grant that approval.

## 简体中文 · 私有版本复核

**结论为继续私有测试。** 请在一次性 Linux 环境中核对上方文件哈希并执行命令。本次使用本机临时数据。独立评审、多主机演练和生产容量验证仍待完成。

- 签名。根据上方 NIST 数据源第 5 组的用例编号核对输入与预期结果。两种实现均接受 63、65、73，拒绝其余 12 项。另行测试了 0.6 支付和 0.7 合约部署的双向签名兼容性。传输证书仍使用 P-256。请由第三方复核签名编码、网络隔离、密钥管理、备份恢复、共识、合约状态转换、依赖项和发布来源，并记录整改和复测结果。
- 网络。分别解压两个核心软件包，核对清单后按上方命令执行测试。演练命令仅检查单机固定名单集群。五个本地进程测试了中继暂停、断线、恢复和 256 项待处理操作。公开测试前还需确定协议版本和独立运营规则，经授权在多台私有主机上验证检查点、备份恢复、回滚和长期稳定性。三个账本保持分离。
- 容量。测试使用内存 SQLite、模拟区块元数据和进程内 GET 调用，每批最多 64 次。共返回 83,335 份完整快照和 916,665 份未变化的响应。未覆盖真实网络、托管数据库、浏览器渲染及并发写入。若有一百万个活跃页面每五秒轮询一次，平均每秒需要二十万次检查。需要在获准的预发布环境中验证实际负载、延迟、错误率和数据时效。
- 主网。继续停用主网。独立评审、创世配置、难度和发行规则、治理、事件响应、密钥托管、可复现的签名版本和单独的上线授权均需落实。
