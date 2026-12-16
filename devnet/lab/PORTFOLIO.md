# Confirmed holdings on Core 0.7

This local read-only view works on Core 0.7. The Web 0.5 wallet and Core 0.6 have separate ledgers. Core 0.6 rejects the portfolio command. Use disposable test wallets. Use the same `QBX_PROFILE` and node folder as your running cluster. The examples below use the standard Studio demo folder.

## Look up an account

In a second terminal in the extracted 0.7 kit, set ADDRESS to the checked public address from your local wallet. You never need a seed, key or password for this lookup. Use a fresh terminal for the HTTP API if you want to run the JavaScript example.

```sh
node portfolio.mjs demo/node1 "$ADDRESS"
node api.mjs 7 demo/node1 48101
```

With a checked address and an optional cursor from the latest page, the HTTP route is `GET /v1/portfolio/ADDRESS` or `GET /v1/portfolio/ADDRESS?cursor=CURSOR`. The CLI accepts the cursor as a third argument. The local API binds to 127.0.0.1 only. Stop it with Ctrl+C. See [API.md](API.md).

```js
import { createClient } from "./client.mjs";
const api = createClient("http://127.0.0.1:48101");
const address = process.env.ADDRESS;
const first = await api.portfolio(address);
const second = first.next ? await api.portfolio(address, first.next) : null;
console.log(first, second);
```

Run the JavaScript with Node.js 24 and an exported ADDRESS. Never pass a private key. A raw 64-character hexadecimal address has no network checksum. Prefer the checked form.

## Interpret the results

Each response includes `network`, raw `address`, `checked`, confirmed QBX `balance` in atoms, confirmed `nonce`, chain `height`, tip `hash`, up to 24 `entries` and an opaque `next` cursor or null. Entries use the asset creation transaction ID as `id`. Two different assets may have the same symbol. The results exclude pending transactions. They can change after a branch switch.

| Kind | Meaning |
| --- | --- |
| QBX-20 | Confirmed token units outside sale offers. Use the asset's decimals to place the decimal point. |
| QBX-20-offer | Locked units in a separate sale, with a listing ID and a total price in QBX atoms. |
| QBX-721 | Owned NFT with serial and metadata digest. A listing locks it. A delegate can move it while authorized. |
| QBX-VM1 | A program created by this address, its call count, eight slots and separate vault balance in QBX atoms. Program rules govern payouts. |

The wallet balance repeats on each page. Count it once. Keep vault funds and sale prices separate from wallet funds. Allowances and NFTs held by others are excluded. Entries follow internal key order. Cursors are bound to the address, network and exact tip. If the tip changes even at the same height, the API returns HTTP 409 with `stale_cursor`. Discard all previous pages and restart at the first page. Malformed or mismatched cursors return HTTP 400. A cursor checksum catches mistakes and grants no permissions.

`node --test test/portfolio.test.mjs` uses temporary data and checks the available kit. The 0.7 tests cover offers, NFT ownership, vault accounting, pagination, a branch switch, older ledgers, restarts and two live local peers. SQLite creates the derived owner index on first writable open and maintains it on rollback. This does not change consensus rules.

# 核心版 0.7 的已确认资产

本机只读资产查询适用于核心版 0.7。网页版 0.5 钱包与核心版 0.6 使用独立账本。核心版 0.6 拒绝此命令。请只使用临时测试钱包，并确保 QBX_PROFILE 与运行中集群的配置一致。上方示例使用标准模式下工作台的 demo 目录。

## 查询账户

在解压后的 0.7 目录中另开终端，将 ADDRESS 设为测试钱包的带校验码公开地址，再运行上方命令。无需种子、私钥或密码。可在单独的终端运行 HTTP 接口，使用 Ctrl+C 停止。本机接口只绑定 127.0.0.1。详情见 [API.md](API.md)。

首个请求使用 `GET /v1/portfolio/ADDRESS`，翻页使用 `GET /v1/portfolio/ADDRESS?cursor=CURSOR`。命令行工具的第三个参数为上页返回的游标。运行上方 JavaScript 示例时请使用 Node.js 24 并导出 ADDRESS 环境变量。原始 64 位十六进制地址不含网络校验码，建议使用带校验码的地址。

## 阅读结果

每页提供网络 network、原始地址 address、带校验码的地址 checked、以最小单位计的已确认 QBX 余额 balance、已确认交易序号 nonce、高度 height、链头哈希 hash、最多 24 条记录 entries 和下一页游标 next。最后一页的 next 为 null。资产标识 id 为创建交易的标识。不同资产的代号可能相同。结果不包含待处理交易，切换分支后可能变化。

| 类别 | 含义 |
| --- | --- |
| QBX-20 | 已确认的代币数量，不含挂单锁定部分。按小数位数换算显示数量。 |
| QBX-20-offer | 单独挂单锁定的代币数量、挂单标识和以 QBX 最小单位计的总价。 |
| QBX-721 | 自有 NFT、序号和元数据摘要。挂单会锁定资产。获授权者在授权有效期内可转移资产。 |
| QBX-VM1 | 此地址创建的程序、调用次数、八个存储槽和以 QBX 最小单位计的独立金库余额。付款取决于程序规则。 |

各页重复显示同一钱包余额，只应计算一次。金库余额和挂单价格不得计入钱包余额。授权额度和他人持有的 NFT 不计入结果。记录按内部键排序。游标绑定地址、网络和链头。即使高度相同，只要链头变化，接口也会返回 HTTP 409 和 stale_cursor。请丢弃之前各页，并从第一页重新查询。格式无效或不匹配的游标返回 HTTP 400。游标校验码用于发现错误，不提供权限。

运行 `node --test test/portfolio.test.mjs` 可使用临时数据验证当前软件包。0.7 测试涵盖挂单、NFT 所有权、金库记账、分页、分支切换、旧账本、重启和两个运行中的本机节点。SQLite 首次以可写模式打开时创建派生的持有人索引，在回滚时同步维护索引，不改变共识规则。
