# QBX Server • Linux private lab / Linux 私有测试环境

## English

Use a regular Linux account on a single machine. This offline archive contains the full QBX Core 0.6.0 package and the separate QBX Node 0.5.0 package with its web interface. It does not install dependencies, enable services, start mining or connect to a public chain. All peers listen on loopback. Use fresh test data only. Test balances have no cash value.

The tested environment uses Python 3.12.16, Node.js 24.24.0 with native ML-DSA-87 and SQLite, and the OpenSSL 3.5.10 command line. Python 3.10+ and OpenSSL 3.5+ are required. The optional test suite requires Linux pseudo-terminals. Copy the two private downloads to a folder on your host. Compare the digest against the one you obtained separately. This checksum is unsigned.

```sh
sha256sum -c QBX-Server.sha256 &&
python3 QBX-Server.zip --preflight &&
python3 QBX-Server.zip --check &&
python3 QBX-Server.zip --setup &&
python3 QBX-Server.zip
```

Use the standard Core 0.6 network for this combined bundle. Run the preflight and setup commands while the group is stopped. Keep the data path and its parents free of symbolic links. The default commands above leave QBX_PROFILE and QBX_TRANSPORT unset. For a fresh hybrid roster, put `QBX_TRANSPORT=hybrid` before the preflight and setup commands. A later launch detects the saved transport automatically.

- `--preflight` verifies the archive manifest, checks local software, exercises ML-DSA-87 and SQLite in temporary storage, tests the four ports and reports free bytes. It returns a JSON plan of `create` or `reuse` without creating a persistent folder. Free space is a measurement. It does not predict future ledger growth. Compare the bundle SHA-256 with a trusted digest before executing any version.
- `--setup` stages and checks three loopback identities, then exits without starting services or writing a ledger. Another run validates the saved roster, genesis, transport and certificates and returns `created: false`. It never migrates a ledger or replaces saved identities. If setup encounters incomplete data, preserve the folder and use a separate empty test directory.
- `--status` checks the running processes in a second terminal. The result is a momentary observation. Exit 0 means the three nodes have matching tips and full connectivity and the separate web ledger responds. Exit 2 means the group was offline or incomplete. Exit 1 indicates an installation or runtime check failed. A syntax error also exits 2 and prints usage instead of JSON. Repeat your original directory and port options.

```sh
python3 QBX-Server.zip --status
```

The `--check` option runs in a temporary directory, using disposable keys and local test blocks. It exits after checking both packages. Normal startup uses ~/qbx-devnet, creates a three-peer roster once, then reuses that data. You can set --dir to a new private location. The directory must be empty or previously created by this program. Ports 46100 through 46102 are used for P2P. Use --first-port to choose a different range on first startup and repeat it for restarts. Use --web-port to change the default 3005.

Wait for QBX READY. Readiness requires three peers at one tip, two neighbors per peer and a responding v0.5 web ledger. The web wallet and explorer at http://127.0.0.1:3005/ use v0.5 only. To view them from your own computer while the program runs on a separate Linux host, use a local SSH tunnel in another terminal. Replace the login and host with your own.

```sh
ssh -N -L 127.0.0.1:3005:127.0.0.1:3005 user@host
```

Use Ctrl+C to stop the group. Restart with the same command and directory. Keep the data directory private. It contains each node's transport identity, 30-day certificates and ledger. Do not copy it to a public repository. All three peers on one machine share the same failure domain. For distinct private hosts, read the Core operations guide before provisioning. Each host should receive only its own node directory.

To use the CLI while the group is running, extract a copy of the archive into a new folder. The built-in tests and bilingual guides are included.

```sh
python3 -m zipfile -e QBX-Server.zip qbx-tools
node qbx-tools/QBX-Core-0.6.0/qbx6.mjs status "$HOME/qbx-devnet/cluster/node1"
```

## 简体中文

请使用单台 Linux 计算机上的普通用户账户。离线软件包包含 0.6.0 版核心程序和 0.5.0 版网页节点，两者账本相互独立。程序不安装依赖、不启用系统服务、不自动挖矿，也不连接公网区块链。仅使用新建的测试数据，测试余额没有货币价值。

测试环境为 Python 3.12.16、支持 ML-DSA-87 和 SQLite 的 Node.js 24.24.0，以及 OpenSSL 3.5.10 命令行程序。需要 Python 3.10 或更高版本和 OpenSSL 3.5 或更高版本。测试需要 Linux 伪终端。

将 ZIP 文件和校验文件复制到主机。请先使用可信渠道提供的摘要核对 ZIP 文件，然后按英文部分第一组命令依次执行。整合包使用标准版 Core 0.6 网络。请在节点停止时预检和初始化。数据目录及其父目录不能是符号链接。默认无需设置 QBX_PROFILE 和 QBX_TRANSPORT。新建混合通信集群时，请在预检和初始化命令前加 `QBX_TRANSPORT=hybrid`，以后启动时会自动识别已保存的通信模式。

- `--preflight` 验证软件包清单，检查本机依赖、四个端口和磁盘空间，在临时目录测试 ML-DSA-87 和 SQLite。返回的 JSON 计划中 `create` 表示新建，`reuse` 表示复用。预检不创建持久数据目录。可用空间仅反映当前状态，无法预测未来账本增长。
- `--setup` 准备并核验三个本机节点的身份后退出，不启动服务，也不写入账本。再次运行会核验节点列表、创世区块、通信模式和证书，并返回 `created: false`。不会迁移账本或覆盖节点身份。如数据不完整，请保留原目录，另选空目录进行测试。
- `--status` 请在另一个终端运行 `python3 QBX-Server.zip --status`，使用原目录和端口设置。结果只反映当前状态。退出码 0 表示三个节点的链头一致、互相连接，且独立网页账本可用。退出码 2 表示节点离线或服务不完整，1 表示安装或运行检查失败。命令格式错误也返回 2，此时显示用法而非 JSON。

运行 `--check` 测试，通过后初始化并启动。校验文件未签名。测试在临时目录使用一次性密钥和测试区块，完成后退出。正常启动时首次创建三个节点，以后复用 ~/qbx-devnet。可用 --dir 指定新的私有目录。默认使用 46100 至 46102 端口，可在首次启动时使用 --first-port 改动，重启时请保持一致。网页端口默认为 3005，可用 --web-port 修改。

看到 QBX READY 表示三个节点的最新区块哈希相同，每个节点都有两个对等节点，且独立的网页节点可用。钱包和区块浏览器仅显示 0.5 版账本。若在远程 Linux 主机运行，请在本机另开终端使用上方 SSH 命令，将 user@host 替换为自己的登录名和主机，然后访问 http://127.0.0.1:3005/ 。

按 Ctrl+C 停止整组进程。使用原命令和原目录重启。数据目录中包含各节点的身份信息、有效期为 30 天的证书和账本，请妥善保管，不要上传到公共仓库。同一台机器的三个节点会受到同一次主机故障影响。如需在独立私网主机上部署，请先阅读核心程序运维指南，每台机器只接收自己的节点目录。需要命令行工具时，可按上面最后一组命令将软件包解压至新目录并查看节点状态。

## Peer snapshot / 节点快照

In the bundled web interface, Network → Core peers reads a separate local status snapshot sampled about every five seconds. The launcher writes it only in its temporary folder. Stale reports expire. The hosted website never connects to this local service. The standalone v0.5 node uses manual reports.

软件包中的网页界面通过“网络”中的“核心节点”显示独立的本地状态快照，约每 5 秒采样一次。启动程序只在临时文件夹中写入快照。旧快照会过期。托管网站不会连接此本地服务。独立的 0.5 版节点使用手动报告。

While the bundle runs, open a second terminal and use a new filename. Repeat --dir if you set a custom location. Open the JSON file from Network → Core peers on the website. It stays in the browser tab. It contains peer names, hashes, connectivity and resource measurements. It is an unsigned snapshot. It cannot change the v0.5 ledger.

软件运行时，另开终端并使用新文件名。如果自定义了目录，请使用相同的 --dir 设置。在网站“网络”的“核心节点”中打开 JSON 文件。文件仅在当前浏览器标签页中读取。这份未签名快照包含节点名称、哈希、连接状态及资源使用数据，不会改变 0.5 版账本。

```sh
python3 QBX-Server.zip --report peers.json
```

## Core 0.6 explorer / 核心 0.6 区块浏览器

Open http://127.0.0.1:3005/#live/core in this bundle. The read-only view follows node 1 and compares the responding peers. The wallet stays on 0.5. To view an offline copy on the private site, run the following command in another terminal. Use a new filename and include the same --dir argument if you changed the data folder.

```sh
python3 QBX-Server.zip --explorer core.json
```

Select Core 0.6 and Open snapshot. The unsigned file includes the last 16 headers, miner addresses and queued and confirmed transaction IDs. Keep this file private. The browser checks linkage within the sample, proof of work and transaction roots. Full transaction verification requires a Core JSONL export. See the Core README.

在此软件包中打开 http://127.0.0.1:3005/#live/core 。只读面板跟踪节点 1 并比较有响应的节点。钱包仍使用 0.5 版账本。在第二个终端执行上面的命令，即可在私有网站查看离线副本。请使用新文件名。如已更改数据目录，请指定相同的 --dir 参数。

选择“核心 0.6”，然后点击“打开快照”。该文件未经签名，包含最近 16 个区块头、矿工地址、待确认及已确认的交易 ID，请妥善保管。浏览器检查快照内部的区块链接、工作量证明和交易树根。完整交易验证需要核心程序导出的 JSONL 文件，详见核心程序说明。
