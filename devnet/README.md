# QBX · Web 0.5, Core 0.6 and Core 0.7

This directory contains the QBX Lab, Core and Web sources. From this directory, run `python3 -B scripts/release-lab.py`, then `cd public` and follow the [local setup guide](scripts/lab/README.md). Use disposable test data only. The optional web client has a separate ledger.

## Lab 43 · 16 December 2026 · 更新

[Developer guide](lab/API.md) · [OpenAPI](public/QBX-OpenAPI.json) · [Asset tools](lab/ASSET-KIT.md) · [Mobile wallet](node/MOBILE.md) · [Offline updates](lab/UPGRADE.md) · [Measurements](review/README.md)

[Start a three-node lab · 启动三节点实验室](scripts/lab/README.md) · [VM1 editor · VM1 编辑器](lab/VM-EDITOR.md) · [Lab results · 实验结果](public/QBX-Lab-Trials.txt)

On Linux, build the local archive as above. Keep the ZIP and checksum together. Run `sha256sum -c QBX-Lab.sha256 && python3 QBX-Lab.zip` to start three Core 0.7 peers and the local explorer. The Core wallet prepares plans from live data. Sign separately offline, then review and confirm the relay. The Web 0.5 mobile wallet can restore an encrypted test backup and sign offline for its own ledger. A draft expires in 24 hours. Signed transactions do not expire. Use disposable files only.

在 Linux 上进入本目录，运行 `python3 -B scripts/release-lab.py`，然后进入 `public` 目录。运行 `sha256sum -c QBX-Lab.sha256 && python3 QBX-Lab.zip` 启动三个核心版 0.7 节点和本机浏览器。核心钱包根据实时数据准备转账计划。请单独离线签名，再复核并确认转发。网页版 0.5 移动钱包可恢复加密测试备份，并为自己的账本离线签名。草稿在 24 小时后过期，已签名交易没有到期时间。请仅使用临时测试文件。

Run `python3 QBX-Lab.zip --verify` to test both bundled Core versions in temporary directories. See [the guide](scripts/lab/README.md) for individual checks, time limits and the separate 24 h and 72 h trials.

运行 `python3 QBX-Lab.zip --verify`，在临时目录中测试两个内嵌的核心版本。单独检查、时间限制和独立的 24 与 72 小时测试见[使用指南](scripts/lab/README.md)。

[Private network rules · 私网规则](lab/NETWORK-RULES.md) · [Proposed issuance · 发行提案](review/LAUNCH-CANDIDATE.md) · [Local performance · 本机性能](lab/PERFORMANCE.md)

The proposed 10-second reward schedule is for review only. The existing Velocity test reward would issue nearly the entire supply within a year at its target interval. No existing chain changes.

十秒出块的补贴方案仅供评审。按目标间隔计算，现有极速测试模式会在一年内发行几乎全部供应量。现有链的规则保持不变。

## Private Core tests · 核心私有网络测试

[Velocity · 极速模式](lab/VELOCITY.md) · [Peer health · 节点健康](lab/MONITOR.md) · [Linux setup · Linux 安装](scripts/server/README.md) · [Core 0.7 holdings · 资产](lab/PORTFOLIO.md) · [VM1 developer kit · 开发工具](lab/CONTRACT-KIT.md)

Open Downloads → Read the Core white paper to compare issuance and block limits. Use a fresh directory for Velocity. It targets 10 seconds between blocks on a separate test network. Keep the original profile for existing nodes. The offline VM1 tools prepare unsigned drafts.

在下载页选择“阅读核心白皮书”，对比发行计划和区块限制。极速模式使用独立测试网，目标区块间隔为 10 秒。请使用新目录，已有节点应保持原模式。离线 VM1 工具生成未签名草稿。

[Rapid · 快速模式](lab/RAPID.md) · [Receipt agreement · 回执一致性](lab/OBSERVATIONS.md) · [Results and reproduction · 结果与复现](review/README.md)

Keep the standard network for existing test directories. Rapid uses a new genesis and a 30-second target. Follow the local API guide to compare receipts across 3–16 nodes. This comparison does not connect the web wallet to a Core ledger.

现有标准网络目录应保留原配置。快速模式使用独立创世区块，目标间隔为 30 秒。请按本机接口指南核对 3 至 16 个节点的回执。核对回执不会将网页钱包连接到核心账本。

## Private contract sandbox · 私有合约沙盒

[QBX Studio and Core 0.7 instructions · 工作台与 0.7 版使用说明](lab/CONTRACTS.md)

Open Studio from Home or Downloads. The hosted page prepares unsigned requests. Review and sign them only in a local terminal with a new test wallet. Use the separate 0.7 ZIP. The combined server kit continues to run Web 0.5 and Core 0.6. Each network has its own ledger, address domain and wallet format. No bridge or automatic migration is provided.

从首页或下载页打开工作台。网站仅生成未签名请求，请使用独立的 0.7 版压缩包和新的测试钱包，在本机终端核对并签名。整合服务器包仍运行网页版 0.5 和核心 0.6。各网络拥有独立的账本、地址和钱包，不支持跨链或自动迁移。

### Reproduce the loopback tests · 复现本地测试

Run in the source checkout with Node.js 24.24, Python 3.12 and OpenSSL 3.5. The longer tests use disposable clusters on one Linux host. The five-node test pauses the relay and restarts it twice. The long-history test changes forks twice and checks the result against a second upstream and independent replay.

在 Linux 源码目录中使用 Node.js 24.24、Python 3.12 和 OpenSSL 3.5。测试只在单台主机上建立临时集群。五节点测试会暂停并两次重启中继。长历史测试两次切换分支，使用另一上游节点核对结果并独立重放。

```sh
node --test lab/test/contracts.test.mjs
python3 scripts/release-contracts.py --test
node test/partition.mjs --contracts --full-pool
node test/partition.mjs --contracts --full-pool --package
node test/contract-history.mjs
node test/contract-history.mjs --package
```

## Components

- app/page.jsx contains the mobile UI, transfer review, on-demand proof generation, wallet backup/restore and explorer.
- app/Station.jsx adds recent activity, local payment requests, address labels, backup verification and read-only peer status. The portal accepts a local JSON report. The bundled Linux build can also read a temporary summary produced by the foreground launcher. The graph example in core/example.mjs comes from a disposable three-process run.
- core/station.mjs validates the status format, computes chart values with exact base units, checks individual block proofs and transaction signatures, and exports the visible page as CSV. Use full replay to verify historical balances and nonce ordering.
- lab/ contains Core 0.6.0 with an independent network identifier, ledger and wallet. See lab/README.md and lab/OPERATIONS.md.
- core/network.mjs specifies the wire rules, amount arithmetic and independent replay.
- core/vault.mjs runs client-side key generation and signing. The network endpoint has no private-key or password field.
- core/store.mjs validates the head and writes blocks and affected account states atomically. Schema and migration history are in db/ and drizzle/.
- node/qbx.py is the independent Python/OpenSSL implementation. See [the node guide](node/README.md).
- [Protocol](public/QBX-Protocol.txt) describes wire rules and operational limitations.
- [Private domain plan / 私有域名计划](DOMAINS.md) maps the seven service names to their in-app routes and lists the ownership checks before activation.
- [Lab results](review/lab-43.json) record the scope and measurements of the local tests.

## Checks and reproducible package

Use Node.js 24, Python 3.10+ and OpenSSL 3.5+ on Linux. For optional web development, see the [local build instructions](scripts/lab/README.md#optional-website-development). The node package includes time-independent ZIP metadata and a pinned local UI build. Regenerate after changing its inputs, then verify the archive.

```sh
node lab/check.mjs --full
python3 scripts/release-core.py --test
npm run node:package
python3 scripts/release-server.py
python3 test/server.py
python3 public/QBX-Server.zip --check
npm test
python3 test/package.py
node_modules/.bin/tsc --noEmit
```

Local databases do not ship with the application. Start an empty hosted ledger without premine. Never commit test or user key materials, snapshots of private activity or environment values.

## Review boundaries

A test transaction uses an ML-DSA-87 signature and a proof-bearing block. No background mining. All local proofs and transfers in the test suite run on temporary fixtures. The hosted validator is a single point of trust. A valid snapshot does not establish global consensus. Avoid reusing test keys across networks, including independent branches with the same chain identifier. Verify any change to the protocol using both implementations before considering a rollout.
