# QBX Lab · One-command private network / 一键私有网络

## English

Use a regular Linux account on a trusted computer with Python 3.10+, Node.js 24 with ML-DSA-87 and SQLite, and OpenSSL 3.5+. From the devnet directory, run `python3 -B scripts/release-lab.py` and change into `public` for the following commands. Verify the SHA-256 separately before execution. The checksum alone does not establish authorship.

```sh
sha256sum -c QBX-Lab.sha256 && python3 QBX-Lab.zip
```

This checks local dependencies and ports, validates the manifest, initializes three hybrid loopback peers and opens a read-only API connected to node 1. Wait for QBX LAB READY, then open http://127.0.0.1:48100/ on the same computer. No package download, public listener, mining, wallet creation or permanent service is involved. Keep the ports private. Press Ctrl+C to stop the group. Repeat the command to reuse the private data in ~/qbx-lab-v7. These balances have no cash value.

- Run `python3 QBX-Lab.zip --preflight` while stopped to check the environment without creating a roster. Use `--setup` to initialize and exit. Specify a fresh directory with `--dir`, change the three peer ports with `--first-port` (default 47100), or select a different local port with `--api-port`. Keep the peer ports unchanged on subsequent runs.
- The default is Core 0.7 Standard. To use Core 0.6, stop the group, append `--core 6` and use its separate ~/qbx-lab-v6 directory. The private Web 0.5 wallet and offline signing files are in the separate source/public/QBX-Node-0.5.0.zip. Web 0.5 backups, signatures and balances never transfer to a Core ledger.
- For a source copy, extract the archive to a **new folder**. The package includes the Core, wallet, Studio, local deployment, client and site source. The offline runtime needs no registry. The web development build needs the dependencies pinned in package-lock.json. No operator credentials, hosted ledger or Git history are included. Historical tests that read older Git commits need the original checkout.

```sh
python3 -m zipfile -e QBX-Lab.zip qbx-source
cd qbx-source/source
node lab/qbx7.mjs status "$HOME/qbx-lab-v7/cluster/node1"
node lab/qbx7.mjs report "$HOME/qbx-lab-v7/cluster"
```

### Optional website development

The website source builds separately from the Core nodes. It omits the private project manifest and uses a local DB binding. In the extracted source directory, with the locked development dependencies already installed, run `python3 -B scripts/release-lab.py` followed by `python3 -B test/lab-bundle.py --web`. This checks TypeScript, builds the site, applies the schema to a fresh local database and checks both node groups. Allow about 2 GB of temporary space. It does not publish or import a hosted ledger. The one-command Core lab does not need these dependencies.

### Payments, contracts and releases

In the local explorer, open Core wallet. Check a public qbx7 test address and review the fee, amount and nonce. Download the unsigned plan. Follow lab/API.md for separate offline review and signing and explicit relay. The signed payment itself has no expiry. Never enter private keys in the explorer. No test wallet or test subsidy is created automatically. For a first disposable wallet and individual block instructions see lab/CONTRACTS.md. Open public/QBX-Studio.html to compile and simulate VM1 programs. See lab/VM-EDITOR.md for syntax, lab/UPGRADE.md for pinned rolling updates, and review/LAUNCH-CANDIDATE.md for the unapproved proposal.

### Check a package locally

After checking your copy against a trusted digest, run `python3 QBX-Lab.zip --verify`. Allow several minutes. This validates five embedded archives, compares the server and miner copies with their sources, runs the Web 0.5 Python tests, checks the launcher and the offline economic models, and tests both extracted Core kits on loopback. Use `--verify --core 6` or `--verify --core 7` to select one Core suite. Install the system utilities `sha256sum` and `openssl` before running. The check uses temporary files, with no lab data directory. It stops on an error or an incomplete suite. Look for `"status": "passed"` in the last line and a zero exit code.

The wallet check uses a new encrypted fixture in memory. It signs a payment through the bundled Web signer and checks it with Python and OpenSSL. It then changes the amount, nonce, recipient and signature separately. All four modified payments must fail and the original must still verify. No transfer is broadcast. The check measures compatibility. External review remains outstanding.

This command excludes tests requiring Git history, the website development environment, browser and physical device checks, the extended network matrix and the timed trials below. The release report describes those results separately.

### Stability tests

Use an awake Linux machine with the dependencies above. The following commands run directly from the ZIP. Each trial requires a new report directory. Run the status command in a second terminal or after the trial. Use the same ZIP version as the runner.

```sh
python3 QBX-Lab.zip --trial smoke --dir ./short-7
python3 QBX-Lab.zip --trial cycles --dir ./cycles-7
python3 QBX-Lab.zip --trial-status ./cycles-7
python3 QBX-Lab.zip --core 6 --trial 24h --dir ./hours-6
python3 QBX-Lab.zip --trial 72h --dir ./hours-7
```

These foreground trials use four temporary loopback nodes and three independent senders. They prepare synthetic blocks before the timer starts and rotate a disconnected peer each round. The smoke check and 72 restart cycles do not count as hours. Timed runs perform one round per hour. The 72-hour test also checks the 24-hour milestone. No production wallet, network or remote service is used.

The report directory contains a snapshot, journal and public test blocks with their tip pins. The status tool reads these files locally. It checks every heartbeat and recovery across the completed run and replays each saved checkpoint with Python. Exit 0 indicates the chosen test passed. Only verifiedHours lists actual hourly milestones. Exit 2 indicates a recent heartbeat, 3 indicates failure or interruption and 4 means the evidence could not be verified. Closing the terminal, suspending the machine or a gap over two minutes can invalidate a run. Recheck a stale snapshot with --trial-status. Keep incomplete evidence separate and start over in a fresh directory. The journal is local evidence and is not externally attested.

While a 72-hour test continues, the tool can replay its first complete 24-hour checkpoint. If the run stops later, only the verified portion survives. The last verified tip may be older than the displayed round. Release 43 also recognizes release 42 by the Core archive and verifier hashes. `currentKit: false` identifies historical evidence. It does not certify the current release.

### Offline tools

Use Recovery check in the standalone Web 0.5 wallet for a disposable self-test. The check restores an in-memory encrypted backup, verifies a challenge and a signed payment, and rejects an altered amount. The local report contains no keys or account details. Signing locks after two minutes of inactivity or when the page is hidden. Core 0.7 users can save the local status and compare files in the website explorer. This is a read-only comparison of unsigned files. Use the local dashboard for live data. See lab/VM-EDITOR.md for recording and replaying contract checks.

## 简体中文

请使用可信 Linux 计算机上的普通账户，准备 Python 3.10 以上版本、支持 ML-DSA-87 和 SQLite 的 Node.js 24 及 OpenSSL 3.5 以上版本。在 devnet 目录运行 `python3 -B scripts/release-lab.py` 并进入 `public` 目录，另行核实摘要后运行上方第一条命令。仅凭校验值无法确认发布者身份。

程序检查环境、端口和文件清单，创建三个混合通信回环节点，并启动连接节点一的只读接口。等待 QBX LAB READY，然后在同一台计算机上打开 http://127.0.0.1:48100/ 。不会下载依赖、监听公网、自动挖矿、创建钱包或安装常驻服务。请勿公开端口。按 Ctrl+C 停止，再次运行原命令可复用 ~/qbx-lab-v7 数据。测试币没有货币价值。

- 停止状态下使用 --preflight 检查环境，不创建节点。使用 --setup 完成初始化并退出。--dir 指定新目录，--first-port 指定三个节点的首个端口（默认 47100），--api-port 指定本机接口端口。再次启动时保持相同节点端口。
- 默认核心版 0.7 标准模式。停止后加上 --core 6 可切换到核心版 0.6 的独立目录 ~/qbx-lab-v6。网页版 0.5 钱包及离线签名工具位于 source/public/QBX-Node-0.5.0.zip。网页版备份、签名和余额不能用于核心账本。
- 上方第二组命令把源码解压到新目录并查看节点。包含核心、钱包、工作台、本机部署、客户端和网站源码。运行本机实验室无需联网。网页开发构建需要 package-lock.json 锁定的依赖。软件包不含运营凭据、托管账本和 Git 历史。需要读取旧提交的测试请使用原始源码仓库。

### 可选的网站开发

网站源码与核心节点分开构建。源码包不包含私有项目配置，默认使用本地 DB 绑定。安装锁定的开发依赖后，在解压源码目录依次运行 `python3 -B scripts/release-lab.py` 和 `python3 -B test/lab-bundle.py --web`。此检查会验证 TypeScript，构建网站，在全新的本地数据库中创建数据表，并检查两个节点组。请预留约 2 GB 临时空间。不会发布网站或导入托管账本。一键启动核心实验室无需这些依赖。

### 支付、合约与升级

在本机浏览器打开核心钱包，输入公开 qbx7 测试地址，检查费用、金额和序号。下载未签名计划，按 lab/API.md 说明离线核对、签名并手动中继。签名交易本身不会过期，切勿在浏览器输入私钥。此命令不会创建钱包或自动发放补贴。临时钱包及单次出块说明见 lab/CONTRACTS.md。打开 public/QBX-Studio.html 编译和模拟 VM1 程序。语法见 lab/VM-EDITOR.md，固定摘要的滚动升级见 lab/UPGRADE.md，尚未生效的提案见 review/LAUNCH-CANDIDATE.md。

### 在本机检查软件包

使用可信摘要确认文件后，运行 `python3 QBX-Lab.zip --verify`。此操作需要几分钟，会验证五个内嵌压缩包，比对服务器、挖矿工具与原始文件，运行网页版 0.5 的 Python 测试，检查启动器和离线经济模型，并在回环网络测试两个解压后的核心版。可用 `--verify --core 6` 或 `--verify --core 7` 仅选择一个核心版。请先准备系统工具 `sha256sum` 和 `openssl`。程序仅在临时目录内测试，不使用实验室数据目录。遇到错误或测试不完整时会停止。退出码为 0 并且最后一行含有 `"status": "passed"` 表示通过。

钱包检查会在内存中新建加密测试数据。它使用内嵌的网页版签名工具签署付款，再用 Python 和 OpenSSL 验证。随后分别修改金额、序号、收款地址及签名。四种修改都必须验证失败，原始付款仍须通过验证。不会广播付款。这仅用于验证兼容性，不能替代外部审计。

此命令不包含依赖 Git 历史或网站开发环境的测试、浏览器与真机测试、扩展网络测试及下方的计时测试。各项结果单独列在发布报告中。

### 稳定性测试

在保持唤醒的 Linux 计算机上使用上方第三组命令。可直接从压缩包运行，每次使用新的报告目录。请在另一终端或测试结束后使用同一版本的压缩包检查结果。

前台测试在计时前准备模拟区块。四个临时回环节点和三个发送方参与测试，每轮轮流断开一个节点。短测和 72 次重启测试均不计入长测小时数。计时测试每小时执行一轮，72 小时测试也核对 24 小时结果。不会使用正式钱包、公网或远程服务。

报告目录包含状态快照、日志、公开测试区块和链顶校验文件。状态工具在本机核对完整测试的每次心跳和恢复记录，并用 Python 重放每个保存的检查点。退出码 0 表示所选测试通过，只有 verifiedHours 列出通过核验的小时数。退出码 2 表示最近有心跳，3 表示失败或中断，4 表示记录无法验证。关闭终端、计算机休眠或超过两分钟的检测空档可能使测试失效。请用 --trial-status 核查旧快照，保留未完成的记录并在新目录重新开始。日志仅是本地证据，未经外部认证。

在 72 小时测试仍在运行时，工具可以重放首个完整的 24 小时检查点。若此后中断，仅保留已验证的部分。最近验证的链顶可能早于当前显示的轮次。第 43 版还会用核心压缩包和验证程序的摘要识别第 42 版。出现 `currentKit: false` 时，证据属于旧版本，不能证明当前版本通过测试。

### 离线工具

在网页版 0.5 独立钱包中选择“恢复检查”，仅在内存中恢复临时加密备份，验证挑战消息及付款签名，并确认修改金额后验证失败。本地报告不含密钥或账户信息。两分钟未操作或隐藏页面即锁定签名。核心版 0.7 可在本机保存状态，在网站浏览器比较未签名的只读文件。请在本机查看实时数据。记录和重放合约检查的方法见 lab/VM-EDITOR.md。
