# QBX web client for Core 0.7

The English and Simplified Chinese client reads QBX-devnet-v7 Standard. Test units have no monetary value. The three peers in this setup share one machine. They do not represent three independent operators.

## Pages and access

| Page | Public | Authenticated operator |
| --- | --- | --- |
| Home and network | Head, issued supply, block list and peer status | Same |
| Explorer and testnet | Inspect the snapshot and confirmations | Same |
| Wallet | Check a public address | Create or restore an encrypted test wallet, review a payment, sign locally and submit it |
| Mining | Inspect the head, difficulty and reward | Confirm a reward address and compute one block on the device |
| Docs | Download Core and the offline Studio | Same |

A locally launched Lab has its own ledger. The browser does not import balances from earlier Web 0.5 sessions. If the peers cannot agree, the web gateway stops serving a live summary. The block list also waits for a fresh snapshot with a matching tip.

## Build and test

Run the following from the repository root with Node.js 24, npm and Python 3.10+. The wallet compatibility tests need native ML-DSA-87 support.

```sh
cd devnet
npm ci --include=dev --include=optional
node --test web7/wallet.test.mjs
node web7/build.mjs
```

The build writes the site to `devnet/dist/web7`. It does not install a server, create a login or connect local peers to the hosted network.

## Public pages and search

The build renders public content before JavaScript runs. Browser code loads current block data and enables interactive controls. Use the seven host names in `web7/search/metadata.py` as an explicit allowlist. Reject other hosts. Choose the file for each request from the following table.

| Public path | Build output |
| --- | --- |
| `/` | `<host>-en.html` |
| `/?lang=zh-CN` | `<host>-zh.html` |
| `/robots.txt` | `<host>-robots.txt` |
| `/sitemap.xml` | `<host>-sitemap.xml` |
| `/qbx-preview.jpg` | `qbx-preview.jpg` |

Use the Playwright setup below to run `python3 web7/search/preview.py dist/web7` from `devnet`. After generating the PDFs, run `python3 web7/search/check.py dist/web7` to validate all 18 public URLs. Each sitemap lists pages on its own host. The primary site also lists both whitepaper pages and PDFs.

Serve the generic `index.html` only behind the operator login for the wallet and mining hosts. Keep the operator and API paths out of sitemaps and enforce authorization on the server. Keep search verification files separate from the public source tree.

## Whitepaper editions

For PDF downloads, also install Playwright for Python, its Chromium build and Noto Sans CJK SC. Run `python3 web7/paper/render.py` from `devnet` after the site build. Optionally point the `CHROMIUM` environment variable at a compatible Chromium executable. Rendering reads local files only.

Serve `/whitepaper` and `/whitepaper-zh` as HTML from the corresponding files with the `.html` extension. Expose `paper.css`, `paper.js`, both fonts and the favicon at the root. Serve `QBX-Whitepaper.pdf` and `QBX-Whitepaper-ZH.pdf` as PDF attachments. The explorer uses the primary domain for the paper.

The fixed block 4 checkpoint belongs to edition 01. The on-screen tip is read separately from the same-origin snapshot. The converter displays whole Qit using integer arithmetic. It never submits a transaction.

## Integration

- `site.jsx` requests same-origin JSON summaries and a snapshot at `/chain.json`. The public `/api/core` route can only return read results.
- `bridge.mjs` expects a private Unix socket, local peer directories and the Standard profile. A trusted web server must authenticate the operator before forwarding either the operator page or its API. It must discard incoming role headers, assign the role locally, and keep the socket inaccessible to clients. The bridge defaults to read-only.
- `wallet.mjs` uses scrypt and AES-GCM for the encrypted Core file. The wallet passphrase is separate from the web login. Download the encrypted backup before mining and keep it outside browser storage. Clearing site data or closing a private session can remove the browser copy. Use disposable test keys only.
- `proof.mjs` starts after confirmation and stops after one result. The gateway checks the current tip, candidate contents and proof before calling Core. A submitted payment stays pending until a block includes it.
- `wallet.test.mjs` checks address encoding, amounts, fees, signatures and backup exchange with the Node.js CLI. It uses temporary test keys and never sends transactions.

## 简体中文

本客户端读取 QBX-devnet-v7 标准测试网。三台节点运行在同一主机上。访客只能查看区块、余额和网络状态。只有管理员可发送测试币或提交区块。测试币没有货币价值。

钱包在本地签名。请使用独立的钱包口令，并在挖矿前下载加密备份。清除浏览器数据或关闭隐私窗口可能会删除本机副本。
