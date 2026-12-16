# QBX Miner 0.5.0

A private, local test ledger. This ZIP contains Python source and tests. The browser wallet is available separately in QBX Node. The 0.6 P2P network uses a different ledger. Never use real funds or existing keys.

## English

Use a regular Linux account with Python 3.10+, OpenSSL 3.5+ with ML-DSA-87 support, sha256sum and unzip. Put the ZIP and its checksum in a new empty directory. An unsigned checksum detects a file change but cannot prove who published it. Stop on any error.

```sh
sha256sum -c QBX-Miner-0.5.0.sha256 &&
unzip -n QBX-Miner-0.5.0.zip &&
cd QBX-Miner-0.5.0 &&
openssl version &&
python3 -m unittest -v
```

Start the local node in this directory. Leave it open. It listens on 127.0.0.1:3005 and stores its chain in chain-v5.json. Do not expose this port or start a second node on the same port.

```sh
python3 qbx.py serve
```

Open another terminal in the extracted QBX-Miner-0.5.0 directory. Create a new test wallet once. Enter a unique test passphrase of at least 12 characters twice at the prompts. Keep the miner directory private and store the password separately. Only the public address is needed for mining.

```sh
python3 qbx.py wallet miner
A=$(python3 qbx.py address miner)
python3 qbx.py mine "$A"
python3 qbx.py balance "$A"
python3 qbx.py status
```

Each mine command attempts one SHA3-512 block and exits. On a fresh chain, expect height 1 and 5,000,000,000 base units (50 test QBX). Inspect the height and hash again after replay. Choose a new filename if one exists.

```sh
python3 qbx.py export sample.json
python3 qbx.py verify sample.json
```

Stop the node with Ctrl+C in the first terminal. The test reward has no monetary value. ML-DSA-87 signs transfers. This software has no independent security audit.

## 简体中文

这是私有本地测试账本。压缩包包含 Python 源码与测试。浏览器钱包单独包含在 QBX Node 中。0.6 版点对点网络使用独立账本。请勿使用真实资金或已有密钥。

使用普通 Linux 账户。需要 Python 3.10 或更高版本、支持 ML-DSA-87 的 OpenSSL 3.5 或更高版本、sha256sum 和 unzip。请将压缩包和校验文件放入新的空目录。未签名的校验值只能检测文件变化，无法验证发布者身份。如出现错误，请立即停止。

```sh
sha256sum -c QBX-Miner-0.5.0.sha256 &&
unzip -n QBX-Miner-0.5.0.zip &&
cd QBX-Miner-0.5.0 &&
openssl version &&
python3 -m unittest -v
```

在该目录启动节点，保持此终端打开。节点监听 127.0.0.1:3005，将账本保存在 chain-v5.json。请勿公开端口或在同一端口启动第二个节点。

```sh
python3 qbx.py serve
```

在解压后的 QBX-Miner-0.5.0 目录打开第二个终端。仅首次创建新的测试钱包。按提示两次输入至少 12 个字符的独立测试口令。请妥善保管 miner 目录并单独保存口令。挖矿只需要公开地址。

```sh
python3 qbx.py wallet miner
A=$(python3 qbx.py address miner)
python3 qbx.py mine "$A"
python3 qbx.py balance "$A"
python3 qbx.py status
```

每次执行 mine 只尝试挖出一个 SHA3-512 区块，随后退出。新链的预期高度为 1，余额为 5,000,000,000 个最小单位，即 50 个测试 QBX。重放后再次核对高度与哈希值。若文件已存在，请更换文件名。

```sh
python3 qbx.py export sample.json
python3 qbx.py verify sample.json
```

在第一个终端按 Ctrl+C 停止节点。测试奖励没有货币价值。转账使用 ML-DSA-87 签名。此软件尚未经过独立安全审计。
