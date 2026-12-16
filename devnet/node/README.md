# QBX 0.5.0

[English](#local-quick-start) · [简体中文](#简体中文使用指南)

## Local quick start

The live dashboard checks this local node every five seconds while visible. Green blocks show scheduled rewards. Blue blocks open confirmed records. The 0.5 ledger includes transfers directly in blocks and has no separate pending queue. Open Mining & setup for the browser and terminal walkthroughs. A single mining action stops after one proof. Use a fresh directory and a different wallet for the separate 0.6 Core network.

Requirements are Python 3.10+ and OpenSSL 3.5+ on Linux. Run these commands in the extracted folder, then open [the local app](http://127.0.0.1:3005/?lang=en) on the same machine. The interface defaults to English. Choose 中文 for Simplified Chinese and EN to return to English.

```sh
openssl version
python3 -m unittest -v
python3 qbx.py serve --web
```

See [MOBILE.md](MOBILE.md) for installing a home-screen shortcut and reconnecting to the same-device node.

The web application and scripts are bundled. Chinese text uses your system fonts. Do not expose this development server to the Internet. Use only disposable test keys. No real money is accepted.

For the command line, leave the server running and use another terminal in this directory.

```sh
python3 qbx.py wallet alice
python3 qbx.py wallet bob
A=$(python3 qbx.py address alice)
B=$(python3 qbx.py address bob)
python3 qbx.py mine "$A"
python3 qbx.py send alice "$B" 1.25
python3 qbx.py balance "$B"
python3 qbx.py status
python3 qbx.py export verified.json
python3 qbx.py verify verified.json
```

A balance is in base units. 100000000 units equal one test QBX. The send command signs and mines one block. The sender receives its subsidy separately. The CLI creates an encrypted PKCS#8 private.pem and a public.der. Back up the entire wallet folder and keep the password separately. Browser backup JSON uses another format. Treat each password and backup as confidential.

### Local peers

In another terminal, launch a follower on its own port with its own data file.

```sh
python3 qbx.py serve --port 3006 --data follower.json --peer http://127.0.0.1:3005 --web
```

The follower polls the specified peer every 10 seconds, replays a proposed chain and adopts only strictly greater verified cumulative work. For bidirectional sync configure each node with the other as a peer. Equal work preserves the local fork. Only one process should own each chain file. The 16 MiB snapshot limit and full replay are intentional prototype limits. Back up the ledger before changing peers. There is no peer discovery, network finality or public node directory.

### Hosted ledger and offline exchange

Each fresh node starts its own chain. To check a hosted snapshot, download it through Explorer and use the verify command. To start from that snapshot, copy it to a new filename and use --data with that file. Do not overwrite another running node's ledger. Use the following commands with your own 64-character test address in place of ADDRESS. The original snapshot stays unchanged.

```sh
python3 qbx.py verify snapshot.json
python3 qbx.py extend snapshot.json ADDRESS next.json
python3 qbx.py verify next.json
```

Check the resulting file in Explorer. Only a direct one-block extension can be submitted after reviewing its contents. Snapshot files include all public transfers, addresses and signatures. Keep them private if your activity is confidential.

### Release contents

The web folder is a local build. The source folder contains the corresponding frontend, core and build inputs. QBX-Protocol.txt describes the wire format. See THIRD-PARTY.txt for attribution. This experimental software has no independent audit or signed production binaries. Use newly generated test keys only.

## 简体中文使用指南

实时面板在页面可见时每 5 秒检查一次本地节点。绿色区块显示计划奖励，蓝色区块可以打开已确认的记录。0.5 版账本直接在区块中确认转账，没有独立的待确认队列。请在“挖矿与安装”页面查看浏览器及终端操作步骤。每次挖矿在找到一次工作量证明后停止。独立的 0.6 版核心网络需要新的目录及单独的钱包。

本版本仅供测试。测试币没有实际价值。地址只适用于 QBX-testnet-v5。切勿向这些地址发送比特币、USDT 或任何真实资产。请将 0.3 版文件单独保管。

### 启动本地节点

请参阅 [MOBILE.md](MOBILE.md)，了解如何添加主屏幕快捷方式及重新连接本机节点。

在 Linux 上安装 Python 3.10 或更高版本和 OpenSSL 3.5 或更高版本。解压后在软件包目录运行以下命令。本地运行无需联网或额外安装 Python 包。

```sh
openssl version
python3 -m unittest -v
python3 qbx.py serve --web
```

在同一台设备上打开[本地中文版](http://127.0.0.1:3005/?lang=zh-CN)。也可以点击页面顶部的“中文”或“EN”切换语言。按 Ctrl+C 停止节点。请勿将本地服务暴露到互联网。

### 创建钱包和测试转账

1. 打开“钱包”，创建测试钱包并下载加密备份。请将密码单独保存，密码无法重置。
2. 复制第一个钱包的收款地址。点击“添加钱包”创建第二个钱包，在“挖矿”页面选择当前钱包，点击“挖一个区块”。
3. 从第二个钱包向第一个钱包转账 1.25 QBX。检查地址和金额后输入密码签名。对于新建的空链，如果两个区块的奖励都为 50 QBX，收款方余额应为 1.25，付款方余额应为 98.75。
4. 可以在“区块浏览器”中搜索交易 ID、区块哈希或钱包地址。点击“验证当前链”，然后点击“下载快照”。快照仅包含公开链数据，无法用于恢复钱包。
5. 浏览器钱包只保存在当前浏览器和站点中。换设备前请下载加密备份。在新设备上点击“恢复备份”，选择文件并输入密码。浏览器和命令行钱包使用不同的备份格式。切勿分享私钥、密码或钱包备份。

### 命令行与节点同步

保持节点运行，在同一目录打开另一个终端。使用英文指南中的命令创建 alice 和 bob 钱包、挖矿并转账。余额以最小单位显示，100000000 个最小单位等于 1 QBX。请备份完整钱包目录，包括加密的 private.pem 和 public.der。

如需启动跟随节点，可单独指定端口和账本文件。

```sh
python3 qbx.py serve --port 3006 --data follower.json --peer http://127.0.0.1:3005 --web
```

跟随节点每 10 秒检查一次指定节点。它会重新验证候选链，并且仅在该链的累计工作量更大时切换。各进程必须使用不同的账本文件。自动发现节点和交易最终性尚未实现。

### 与私有网站交换区块

在托管网站的区块浏览器中验证并下载快照，保存为 snapshot.json。将下面的 ADDRESS 替换为自己的 64 位十六进制测试地址。

```sh
python3 qbx.py verify snapshot.json
python3 qbx.py extend snapshot.json ADDRESS next.json
python3 qbx.py verify next.json
```

在网站的区块浏览器点击“检查文件”，选择 next.json。若该快照正好比当前链多一个有效区块，页面会显示待提交区块。核对信息后点击“提交此区块”。如果链顶已变化，请重新下载快照。此流程不需要私钥。快照最大为 16 MiB。

协议细节见 web/QBX-Protocol-zh-CN.txt。当前软件尚未经过独立安全审计，请仅使用新生成的测试密钥。

## Network and wallet tools / 网络和钱包工具

Open Network to inspect the latest 16, 32 or 64 blocks. A payment request can fill in a transfer. Confirm the full recipient and amount before signing. Use Test my backup to check an encrypted v0.5 file against the selected wallet without replacing it. The address book stays in this browser and is separate from wallet backups. The explorer can filter an address by role, export the displayed page in CSV and check an individual proof. Use full replay for the account history.

Core peers can display a saved v0.6 report. The combined Linux bundle also refreshes this data locally. Its web wallet still uses only the v0.5 ledger.

打开“网络”可查看最近 16、32 或 64 个区块。可以使用收款请求填写转账信息。签名前请核对完整地址及金额。选择“测试备份”可核对加密的 0.5 版备份与当前钱包是否匹配，不会替换钱包。地址簿仅保存在当前浏览器中，与钱包备份分开。区块浏览器支持按角色筛选地址记录、将当前页导出为 CSV 和核验单个区块的工作量证明。验证账户历史须重放整条链。

“核心节点”可以打开已保存的 0.6 版报告。Linux 组合软件包还会在本地自动更新此数据。网页钱包仍只使用 0.5 版账本。

## Reading the explorer / 查看区块浏览器

Search by height, block hash, address or transaction ID. An address and a transaction ID both use 64 hexadecimal characters. Use Find address or Find transaction to select one explicitly. The rolling 24-hour volume counts signed payments only. A single block may show both a payment and a separate reward on the same address. Rankings show up to 20 entries. Use Check proof & signature on a transfer and then verify the entire chain before relying on its history. Core 0.6 status is separate from all explorer amounts and counts.

可按高度、区块哈希、地址或交易 ID 搜索。地址和交易 ID 均为 64 位十六进制字符串，可选择“查找地址”或“查找交易”。近 24 小时转账量仅统计签名转账。同一区块内，同一地址的转账和区块奖励分别显示。排名最多列出 20 项。先在交易页面选择“验证工作量及签名”，再验证整条区块链以核对历史记录。核心程序 0.6 的状态与区块浏览器的所有金额及统计数据相互独立。

## Address checks / 地址校验

Use `python3 qbx.py check-address ADDRESS` offline to read or generate a qbx5 address. The site and local app support it in the wallet, address book, explorer and reward field. The CLI accepts it for send, balance, mine and extend. The original 64 hexadecimal digits remain valid. They carry no checksum or network information. Compare the complete address and network with the recipient independently. Never paste a private key. The home page runs optional signature, backup and proof tests with temporary data.

离线运行 `python3 qbx.py check-address ADDRESS` 可以读取或生成 qbx5 地址。网站和本地应用的钱包、地址簿、区块浏览器和奖励地址栏均支持此格式。命令行的 send、balance、mine 和 extend 也可使用。原有 64 位十六进制地址仍有效，但没有校验码或网络信息。请与收款人独立核对完整地址和网络，切勿粘贴私钥。主页可使用临时数据检查签名、备份和工作量证明。

## Core 0.6 explorer / 核心 0.6 区块浏览器

Open `/#live/core` in the local web app. This standalone 0.5 package includes an offline test recording. Only the combined QBX Server launcher can refresh the display from three local Core peers automatically. Open a Core snapshot to view recent activity, or verify a Core history file from genesis to check signatures and balances. A snapshot alone cannot establish balances. Keep wallet files and secret keys out of both file pickers.

在本地网页应用中打开 `/#live/core`。此独立的 0.5 安装包包含离线测试记录。只有使用 QBX Server 组合包启动时，页面才能自动刷新三个本地核心节点的状态。打开核心快照可查看近期活动。要核对签名和余额，请选择核心历史文件，从创世区块开始验证。仅靠快照无法确认余额。请勿在这两个文件选择框中选择钱包或私钥文件。
