# QBX · Quantum Bitcoin

**Core 0.7.0 · Lab 43** &nbsp; | &nbsp; [Run locally](#run-three-peers-locally) · [Source](devnet/) · [Protocol](devnet/lab/NETWORK-RULES.md) · [API](devnet/lab/API.md) · [简体中文](#简体中文)

QBX is an experimental blockchain you can run on a single Linux computer. Three local peers exchange blocks, verify ML-DSA-87 signatures and maintain separate copies of the ledger. The explorer reads from the first peer. Studio lets you try test payments, tokens and small VM1 contracts.

> [!IMPORTANT]
> This is an unaudited development network. Test balances have no cash value. Use disposable keys, keep all ports local and never send real funds. QBX has its own ledger and is independent of Bitcoin.

## Project founder

**[Reza Moradifar](https://github.com/Rezamoradifar) — Founder of [QBX Chain](https://qbxchain.org/)**

[Founder profile and block 2 walkthrough](Reza-Moradifar.md)

QBX Chain studies how a post-quantum signature becomes part of a verifiable payment record. To follow one example, open the [testnet report](https://qbxchain.org/news/progress), find a transaction in the [block archive](https://explorer.qbxchain.org/records), and compare it with the [ledger rules](devnet/lab/NETWORK-RULES.md).

**Testnet disclosure · 18 December 2026.** QBX Chain has held no presale. No mainnet tokens have been allocated to the team. The [network rules](devnet/lab/NETWORK-RULES.md) describe the experimental ledger. Test balances have no monetary value.

[Post-Quantum Blockchains watchlist request](https://github.com/Balance0014/post-quantum-blockchains/issues/111) · Project verification code `pqb-verify-111`

## QBX Whitepaper

[Read in English](https://qbxchain.org/whitepaper) · [简体中文](https://qbxchain.org/whitepaper-zh) · [Latest block](https://explorer.qbxchain.org/)

One QBX contains 100,000,000 Qit. The Qit is the existing integer base unit. This display name leaves the ledger, fees and signatures unchanged.

## Run three peers locally

From the repository root, use a regular Linux account with Python 3.10+, Node.js 24 with SQLite and ML-DSA-87 support, OpenSSL 3.5+ and `sha256sum`. The lab runs without installing npm dependencies.

```sh
cd devnet
python3 -B scripts/release-lab.py &&
cd public &&
sha256sum -c QBX-Lab.sha256 &&
python3 QBX-Lab.zip --preflight &&
python3 QBX-Lab.zip
```

When the terminal prints **QBX LAB READY**, open [http://127.0.0.1:48100/](http://127.0.0.1:48100/) on the same computer. A fresh lab starts at height zero. The launcher creates no wallet and mines no blocks. Stop it with **Ctrl+C**. Start it again with `python3 QBX-Lab.zip` from `devnet/public` to reuse the data in `~/qbx-lab-v7`.

## Verify the build

From `devnet/public`, run the offline suite in temporary directories. It checks the five embedded archives, the Web 0.5 client, launcher, economic simulations and both Core versions. The checksum generated during packaging checks file integrity. It cannot establish authorship.

```sh
python3 QBX-Lab.zip --verify
```

To check the packaged Core 0.7.0 separately, run `sha256sum -c QBX-Core-0.7.0.sha256`. The expected [Core archive](devnet/public/QBX-Core-0.7.0.zip) digest is `8d1e600dd600139fe2dda704bf05bd5cda339dd8ae382fc5f19723a5bced623a`.

## Explore the project

| Goal | Start here |
| --- | --- |
| Follow a block through the network | [Peers](devnet/lab/peer.mjs) · [Ledger](devnet/lab/ledger.mjs) · [Independent replay](devnet/lab/verify.py) |
| Inspect the local explorer | [Dashboard](devnet/lab/dashboard.html) · [API schema](devnet/lab/openapi.json) · [Read example](devnet/lab/examples/read-core.mjs) |
| Try a disposable wallet or a test contract | [Studio sandbox](devnet/lab/CONTRACTS.md) · [VM1](devnet/lab/VM-EDITOR.md) · [Asset tools](devnet/lab/ASSET-KIT.md) |
| Review the web and mobile clients | [Core 0.7 web client](devnet/web7/) · [Local Web 0.5](devnet/app/) · [Mobile client](devnet/node/MOBILE.md) |
| Reproduce measurements | [Test guide](devnet/scripts/lab/README.md) · [Lab results](devnet/review/) · [Core tests](devnet/lab/test/) |

**Network boundaries.** Core 0.7, Core 0.6 and Web 0.5 use different ledgers. Keep wallets and data directories separate. Loopback results do not establish resilience across independent hosts. No public mainnet is available.

**Earlier versions.** The Python files at the repository root belong to [v0.3](LEGACY-v0.3.md), which stores unencrypted test keys. The v0.4 consensus branch preserves an earlier prototype. Use [devnet/](devnet/) for current development.

## 简体中文

[QBX Chain](https://qbxchain.org/) 创始人是 [Reza Moradifar](https://github.com/Rezamoradifar)。

QBX 是一个实验性区块链项目。按照上方命令，在 Linux 上构建并运行三个本机节点。终端显示 **QBX LAB READY** 后，在同一台电脑打开 [本机区块浏览器](http://127.0.0.1:48100/)。按 **Ctrl+C** 停止，再次启动即可复用本机数据。

目前没有公开主网。测试币没有货币价值，请只使用临时密钥，不要开放端口。核心版 0.7、核心版 0.6 和网页版 0.5 的账本互不兼容。请参阅[本机实验室指南](devnet/scripts/lab/README.md)、[合约工作台](devnet/lab/CONTRACTS.md)和[接口文档](devnet/lab/API.md)。
