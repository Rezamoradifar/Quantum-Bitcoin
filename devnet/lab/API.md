# QBX local explorer and read-only API

[OpenAPI 3.1](openapi.json) · [Node.js example · 示例](examples/read-core.mjs) · [Confirmed holdings · 已确认资产](PORTFOLIO.md)

## Read your first node · 首次读取节点

The kit includes a runnable client for Node.js 24. In one terminal, use the matching `api.mjs` command below after starting your disposable node. In another terminal, replace 48100 with the printed HTTP port and choose the matching version and profile. The reader needs no wallet or sign-in. Use only public test addresses and transaction IDs.

软件包内含可直接运行的 Node.js 24 示例。启动临时节点后，在一个终端按下方说明运行对应的 `api.mjs` 命令。在另一个终端将 48100 替换为输出的 HTTP 端口，选择匹配的版本和模式。读取无需钱包或登录。仅可使用公开测试地址和交易标识。

```sh
node examples/read-core.mjs 48100 6 standard
node examples/read-core.mjs 48100 7 velocity
```

Optional arguments narrow the lookup. Set ADDRESS to a public checked test address and TXID to a public transaction ID. Use a single dash in place of the address to inspect only the receipt.

可选参数用于查询账户和回执。将 ADDRESS 设为带校验码的公开测试地址，TXID 设为公开交易标识。仅查询回执时用一个短横线代替地址。

```sh
node examples/read-core.mjs 48100 7 standard "$ADDRESS" "$TXID"
node examples/read-core.mjs 48100 6 standard - "$TXID"
```

The example checks the network before looking up an account, verifies confirmed inclusion against that node's block and compares the opening and closing tips. It restarts once on a moving tip or stale cursor. Concurrent pending activity can still change between reads. It counts asset rows by kind across at most 128 pages and fails with `page_limit` on a longer list. Counts are separate from unit balances. It never signs or submits a transaction.

示例先核对网络，再查询账户。它将确认回执与本地节点的区块核对，并比较开始和结束时的链顶。链顶变化或游标过期时，示例从头重试一次。待处理队列仍可能在读取之间发生变化。示例按类别统计最多 128 页资产记录，超出时报告 `page_limit`。记录数与资产数量分开。示例不会签名或提交交易。

| Profile · 模式 | Core 0.6 network · 网络 | Core 0.7 network · 网络 | Address prefix · 地址前缀 |
| --- | --- | --- | --- |
| standard | QBX-devnet-v6 | QBX-devnet-v7 | qbx6 / qbx7 |
| capacity | QBX-devnet-v6-capacity | QBX-devnet-v7-capacity | qbx6c / qbx7c |
| rapid | QBX-devnet-v6-rapid | QBX-devnet-v7-rapid | qbx6r / qbx7r |
| velocity | QBX-devnet-v6-velocity | QBX-devnet-v7-velocity | qbx6v / qbx7v |

## Offline Core 0.7 status · 离线查看核心版 0.7 状态

Open the local Core 0.7 dashboard. Once connected, choose **Save node status** in the footer. This saves one timestamped JSON file with the network, node name, tip, peer count, queue size, uptime and resource counters. It excludes addresses, transaction IDs and wallet data. Keep it private. On the website go to **Core → Core 0.7 status → Open status files**. Select up to 16 different nodes from the same network together. Only dated reports at most five minutes old are compared. Closing the panel clears the browser view. Delete downloaded copies separately.

The website reads these files in the current tab without contacting the local node. Reports are unsigned. A matching tip cannot prove the validity of transactions or who controls each node. A direct, compact JSON response from `GET /v1/status` also works, with unknown capture time and no peer comparison. The limit is 4 KiB per file. Use the original unedited JSON. Keep Core 0.6 history and Web 0.5 wallet files separate.

打开本机核心版 0.7 面板。连接后在页脚选择**保存节点状态**。带时间戳的 JSON 文件包含网络、节点名称、链头、相邻节点数、队列长度、运行时间及资源统计，不包含地址、交易标识或钱包数据。请妥善保管文件。在网站选择**核心 → 核心 0.7 状态 → 打开状态文件**，一次可选同一网络中最多 16 个不同节点的报告。仅比较最近五分钟内有时间戳的报告。收起面板会清除页面数据，下载的文件需另行删除。

网站仅在当前标签页中读取文件，不会连接本地节点。报告没有签名。链头相同并不能证明交易有效或节点由不同运营者控制。也可读取 `GET /v1/status` 返回的原始紧凑 JSON，采集时间显示为未知，无法参与比较。每个文件上限为 4 KiB，请使用未经修改的原始文件。核心版 0.6 历史和网页版 0.5 钱包文件请分开保存。

## Core wallet · 核心钱包

**English**

The explorer connects to the selected Core node on the same machine. Its **Core wallet** panel watches a public address and prepares unsigned native test payments. The website and its Web 0.5 wallet remain separate. Use only a new test wallet with the matching Core release and network profile. Both machines need the same trusted kit and accurate clocks. The examples below use 0.7 Standard. For 0.6 change every `qbx7.mjs` to `qbx6.mjs`. For another profile set `QBX_PROFILE` on both machines before running any commands.

1. On the offline machine create an encrypted test wallet or use an existing disposable one. Copy only its public `checked` address to the node machine. Never enter private keys or a passphrase in the browser.

   ```sh
   node qbx7.mjs wallet test.wallet
   node qbx7.mjs address test.wallet
   ```

2. On the node machine start the local explorer as shown below. Open **Core wallet**, paste the checked address, then choose **Watch balance**. The account updates every four seconds while visible. You can also open a balance from a block or receipt and choose **Watch in Core wallet**. Check confirmed funds, pending reservations, the next nonce and available funds. Core 0.7 also offers **View confirmed assets**.
3. With some disposable test funds available, enter a different checked address and an amount in QBX. Select **Review payment** and check the recipient, amount, fee and total. **Save unsigned plan** downloads a plain JSON file. The recipient, sender, amount, nonce and checkpoint are visible to anyone with the file. The dashboard clears the review when inputs change, the tab becomes hidden, connectivity fails or the sampled tip changes. Clear downloaded copies separately.
4. On the node machine verify the saved plan. Replace `NODE_DIR` with the same node folder used by the explorer. Move only the plan to the offline signer. Check the recipient independently. An unsigned plan could have been replaced before signing.

   ```sh
   node qbx7.mjs review-payment NODE_DIR payment.json
   ```

5. On the offline machine compare the printed values with your intended transfer. The CLI displays the payment before the hidden passphrase prompt. Cancel with Ctrl+C on any discrepancy. Use a new output file. Record the printed transaction ID and approval code separately.

   ```sh
   node qbx7.mjs sign-payment test.wallet payment.json signed.json
   ```

6. Bring the signed file back to the node. Replace `APPROVAL` with the 64-character code from the signing terminal. Compare the returned ID with the original. Use **Receipt** in the explorer to follow it from the mempool to a block. Check an existing ID before retrying after an interruption.

   ```sh
   node qbx7.mjs relay-payment NODE_DIR signed.json APPROVAL
   ```

The relay verifies the signature, action, approval fingerprint, original checkpoint, current nonce and available funds. The fingerprint covers the exact plan and signed transaction ID. It is a comparison value, not a second signature. The original block must still be on the current chain, which may have advanced. Reads and submission can race. The node rechecks the transaction on admission. The one-hour plan lifetime and checkpoint check are local tool policies. The network signature itself has no expiry or checkpoint restriction. Protect signed files until confirmed. Never sign a replacement for an unresolved payment simply because an hour has passed.

**简体中文**

本地区块浏览器直接连接同一台计算机上的核心节点。**核心钱包**可随时查看公开测试地址并准备未签名的 QBX 测试付款。网页版 0.5 钱包仍然独立。仅使用临时测试钱包。两台计算机使用相同的可信软件包、正确的时间及一致的网络模式。上方命令使用 0.7 标准模式。若使用 0.6，请将所有 `qbx7.mjs` 替换为 `qbx6.mjs`。使用其他模式前，请在两端设置相同的 `QBX_PROFILE`。

1. 参照上方第 1 步，在离线设备创建加密测试钱包或使用已有的临时钱包。仅把输出中带校验码的 `checked` 公开地址带到节点端。切勿在浏览器中输入私钥或口令。
2. 在节点端启动下方的本地区块浏览器。打开**核心钱包**，粘贴地址并点击**查看余额**。也可在区块或回执中点击地址并选择**在核心钱包中查看**。页面可见时每四秒更新一次。核对已确认余额、待处理预留、可用余额及下一序号。核心版 0.7 还可查看已确认资产。
3. 有测试余额时，输入另一个带校验码的收款地址及 QBX 金额。点击**核对付款**，核对地址、金额、手续费与总支出。选择**保存未签名计划**下载明文 JSON 文件，其中含双方公开地址、金额、序号及检查点。修改输入、隐藏标签页、断线或检测到链顶变化时，页面将清空核对结果。已下载的文件需另行清理。
4. 按第 4 步在节点端核对计划。将 `NODE_DIR` 换成本地区块浏览器使用的节点目录。仅把计划文件传到离线机器，独立核对收款地址。未签名文件可能被替换。
5. 按第 5 步在离线签名终端确认网络、收款地址、金额及手续费，再输入隐藏的测试钱包口令。发现差异请按 Ctrl+C 取消。使用新的输出文件名，分别记录签名终端显示的交易标识和确认码。
6. 将签名文件带回节点端，按第 6 步执行提交命令。将 `APPROVAL` 替换为签名终端显示的 64 位确认码。核对交易标识，在**交易回执**中跟踪交易。意外中断时先查询现有交易标识，再决定是否重试。

提交工具检查签名、操作、确认码、原始检查点、当前序号和可用余额。确认码用于比对完整计划和已签名交易标识，不具备第二重签名功能。链顶可以前进，但原始区块仍需在当前链上。读取与提交之间状态可能变化，节点在接收时再次验证交易。一小时期限和检查点仅由本地工具执行，网络签名本身没有期限或检查点约束。确认前请妥善保管签名文件。不要仅因一小时已过就再次签名。

## English

Start a disposable node first using README.md or the Core 0.7 guide. In a separate terminal inside the same kit, run **one** command matching that node. Replace the directory with its local node folder. Match QBX_PROFILE to the cluster's initialization profile.

```sh
node api.mjs 6 cluster/node1
node api.mjs 7 cluster7/node1
QBX_PROFILE=capacity node api.mjs 7 capacity7/node1
QBX_PROFILE=rapid node api.mjs 7 rapid7/node1
QBX_PROFILE=velocity node api.mjs 7 velocity7/node1
```

Open the printed `origin` in a browser on the same machine. The optional final argument sets a fixed port, for example `node api.mjs 6 cluster/node1 48100`. Without it the OS assigns a free port. Ctrl+C stops the explorer and leaves the node running. The v7 command requires a kit containing Core 0.7.

The explorer shows one node's view. It polls every four seconds while visible, clears stale data on a failed overview and retries. Connected means the local node answered. Peer checks on confirmed receipts are optional. Choose a block, pending ID or miner address, or use the lookup selector. Enter only disposable public test addresses or transaction IDs. This UI has no wallet unlock, signing, mining, submission or other write actions.

Only use this on a trusted single-user computer. The bridge reads the node's local transport configuration for its authenticated control connection. The HTTP view on 127.0.0.1 has no user authentication. Other programs on the same host can read it. Keep the port local. No forwarding, reverse proxies, public access or cross-origin browser clients. Never enter private keys or passphrases. The Core 0.5 web portal is separate.

### Check a receipt across nodes

For three running Core 0.6 standard nodes, save this operator file as `roster.json` in the kit directory. Use distinct node names and distinct local **HTTP API** ports from 1024 through 65535. Use 3–16 trusted nodes. The browser cannot supply a roster. Restart the service after changes.

```json
{
  "network": "QBX-devnet-v6",
  "members": [
    {"node": "node1", "port": 48101},
    {"node": "node2", "port": 48102},
    {"node": "node3", "port": 48103}
  ],
  "requireHybrid": false
}
```

Run each line in its own terminal. Open `http://127.0.0.1:48101` and look up a transaction. The first service counts its own node by direct local read. The other services expose their standard local views.

```sh
node api.mjs 6 cluster/node2 48102
node api.mjs 6 cluster/node3 48103
QBX_OBSERVER=./roster.json node api.mjs 6 cluster/node1 48101
```

For Core 0.7 change the version to 7 and use the exact network from `/v1/status`. For capacity, rapid or velocity, set the corresponding QBX_PROFILE on every command and use the matching network suffix. Set `requireHybrid` to true to count only nodes reporting hybrid transport. The local HTTP view stays on loopback. Programmatic usage is `startApi(dir, { port: 48101, observer: roster })`.

Without a roster, responses are unchanged. Only a locally confirmed receipt adds `agreement`. The service reads the tip, block and tip again from each node with a one-second limit per read and retries once on a moving tip. Concurrent lookups at one height may share an active sample. Completed samples expire immediately. The service rechecks local inclusion, head and depth. A strict majority of all configured nodes must agree. Any observed conflict takes precedence. These observations cannot establish finality or independent operator control.

| agreement.state | Meaning · 含义 |
| --- | --- |
| unanimous | All configured nodes agree · 所有配置的节点一致 |
| majority | A strict majority agrees · 超过半数的节点一致 |
| conflict | Inconsistent tips, block data or inclusion · 链顶、区块数据或收录结果冲突 |
| inconclusive | No verified agreement · 尚未验证一致性 |

`matching` counts agreeing nodes out of `configured`. The required minimum is `threshold`. A conflict or inconclusive result has zero matching nodes and null `depth`. The existing receipt state always describes the local node.

### Node.js example

For a fixed port of 48100, run from the kit directory. The client also works inside the built-in page with `createClient()`.

```sh
node --input-type=module <<'JS'
import { createClient } from './client.mjs';
const api = createClient('http://127.0.0.1:48100');
const view = await api.overview();
console.log(view.network, view.head.height, view.head.id);
if (view.head.height) {
  const block = await api.block(view.head.height);
  console.log(await api.balance(block.miner));
  if (block.ids.length) console.log(await api.receipt(block.ids[0]));
}
JS
```

## Routes · 接口

Use GET with no body. Only the Core 0.7 portfolio accepts a query parameter, `cursor`. Keep the colons in checked addresses literal. Some generated clients percent-encode these characters. Use the bundled client or a validated raw address if needed. JSON responses use integer base units. One test QBX equals 100,000,000 units. All balances have zero monetary value.

仅支持无正文 GET 请求。只有核心版 0.7 的资产分页接受查询参数 `cursor`。带校验码的地址中应保留英文冒号。部分生成的客户端会对冒号进行百分号编码，此时请改用内置客户端或已核验的原始地址。JSON 中的金额以整数基础单位表示。1 个测试 QBX 等于 100,000,000 个基础单位，所有测试余额均无货币价值。

| GET | JavaScript | Result · 结果 |
| --- | --- | --- |
| /v1/status | status() | Network, profile, peer count, head, memory and storage · 网络、配置、节点数量、链顶、内存及存储 |
| /v1/tip | tip() | Current head including genesis · 当前链顶，包含创世状态 |
| /v1/overview | overview() | One sample with status, up to 16 recent headers and pending IDs · 同一次采样中的状态、最近最多 16 个区块头和待处理交易标识 |
| /v1/blocks/H | block(H) | Header and ordered IDs by positive integer height · 指定正整数高度的区块头及有序交易标识 |
| /v1/receipts/ID | receipt(ID) | 64 lowercase hex characters, unknown / pending / confirmed · 64 位小写十六进制标识，状态为未知、待处理或已确认 |
| /v1/balances/A | balance(A) | Raw or network-checked address, confirmed balance, spendable amount and nonce · 原始地址或带网络校验的地址、已确认余额、可用余额及序号 |
| /v1/portfolio/A | portfolio(A, cursor) | Core 0.7 only. Up to 24 confirmed asset rows and a next cursor · 仅限核心版 0.7，每页最多 24 条已确认资产记录及下一页游标 |

### Follow a transaction · 跟踪交易

| Receipt state · 回执状态 | Client behavior · 客户端操作 |
| --- | --- |
| unknown | HTTP 200. No record on this node. Check the network and ID before any further action. · HTTP 200 表示本机暂无该记录，请先核对网络与标识。 |
| pending | The node has the ID in its local queue. A dropped payment may become unknown again. · 本机队列中存在该交易，移出队列后可能再次变为未知。 |
| confirmed | Compare `block` with the header hash at `height` and check for the ID in its `ids`. Recheck after a tip change. · 将 `block` 与对应高度的区块哈希比较，在 `ids` 中查找该标识。链顶变化后重新核对。 |

`tip.id` and block hashes have 128 lowercase hex digits. Transaction IDs and raw addresses have 64. `balance.nonce` counts confirmed outgoing transactions. `balance.next` includes the local queue. In a portfolio response `next` instead means the next page cursor. Send it unchanged as `?cursor=VALUE` for the same address. Stop at null. Count the repeated QBX balance only once. Never mix pages from different tips.

`tip.id` 和区块哈希由 128 位小写十六进制字符组成，交易标识和原始地址为 64 位。`balance.nonce` 统计已确认的发出交易，`balance.next` 计入本机队列。资产分页中的 `next` 则是下一页游标，请对同一地址原样使用 `?cursor=VALUE`。读取到 null 即停止。每页重复显示的 QBX 余额仅计算一次，切勿合并不同链顶的分页。

Separate calls can observe different tips. A chain reorganization can change a receipt or replace a block at the same height. Confirmed payments include sender, recipient, amount and fee. Other actions expose the action type, sender, nonce and fee. Raw signatures, public keys, contract arguments, peer addresses and transport keys are omitted.

### Handle errors · 处理错误

The server returns `{"error":"code"}`. The client throws an error with `message` and HTTP `status`. Local validation failures and connection errors can lack a status.

服务器返回 `{"error":"code"}`。客户端抛出的错误包含 `message` 和 HTTP `status`。本地校验失败和连接错误可能没有状态码。

| HTTP | Code · 代码 | Next step · 后续操作 |
| --- | --- | --- |
| 400 | invalid_height, invalid_id, invalid_address, invalid_request, invalid_cursor, unexpected_body | Correct the input. Omit the body. · 修正输入并移除请求正文。 |
| 403 | local_only | Use the exact printed origin on the same host. · 请在同一主机使用输出的完整来源地址。 |
| 404 | unknown_height, not_found | Check the tip and version. Core 0.6 has no portfolio route. · 核对链顶与版本。核心版 0.6 无资产分页接口。 |
| 405 | get_only | Use GET. · 请使用 GET。 |
| 409 | stale_cursor | Discard all pages and restart at page one. · 丢弃所有分页，从第一页重新读取。 |
| 429 | busy | Four reads are active. Reduce concurrency and wait before retrying. · 四个读取槽位均被占用，请降低并发并稍后重试。 |
| 503 | node_unavailable | Check the node process and profile. Show an unavailable state until a fresh read succeeds. · 检查节点进程与模式。下次成功读取前显示不可用。 |

## 简体中文

先按照 README.md 或 Core 0.7 指南启动临时测试节点。在同一软件包目录的另一个终端中，选择上方与节点版本匹配的一条命令，并替换本机节点目录。QBX_PROFILE 必须与集群初始化时使用的配置一致。版本 7 需要包含 Core 0.7 的软件包。

使用本机浏览器打开输出中的 origin。未指定端口时系统会自动分配空闲端口，也可在命令末尾添加固定端口，例如 48100。按 Ctrl+C 只会停止浏览器服务，节点继续运行。上面的 Node.js 示例使用固定端口 48100。

页面可见时，每四秒读取一次单个节点的状态。总览读取失败时会清空旧数据并重试。已连接表示本地节点有响应。可以为本地已收录的交易启用多节点核对。点击区块、待处理交易标识或矿工地址，也可使用查询栏查找记录。仅使用临时公开测试地址和交易标识。此页面不能解锁钱包、签名、挖矿、提交交易或修改状态。

仅在可信的单用户电脑上运行。服务使用本机节点的传输配置建立经过身份验证的控制连接。127.0.0.1 上的 HTTP 接口没有用户认证，本机其他程序也可读取数据。禁止端口转发、反向代理、公开访问或跨源浏览器访问。切勿输入私钥或口令。Core 0.5 网页门户保持独立。

不同请求可能读取到不同的链顶。链重组可能改变交易状态或替换同一高度的区块。已确认支付显示发送方、接收方、金额与费用。其他操作显示类型、发送方、序号与费用。接口不返回原始签名、公钥、合约参数、对等节点地址或传输密钥。

错误处理步骤见上表。未知交易返回 HTTP 200 和 unknown 状态。

### 跨节点核对回执

使用上方的三个 Core 0.6 标准节点示例，将 JSON 保存为软件包目录中的 `roster.json`。指定 3 至 16 个可信节点，节点名和本机 HTTP 接口端口都不能重复，端口范围为 1024 至 65535。浏览器无法设置节点列表。配置更改后重启服务。

在三个终端中分别运行上方命令，打开 `http://127.0.0.1:48101` 查询交易。首个节点通过本机控制接口读取自身状态。使用 Core 0.7 时将版本改为 7。使用 capacity、rapid 或 velocity 时，每条命令都要设置相应的 QBX_PROFILE，网络名称必须与 `/v1/status` 返回的值完全一致。将 `requireHybrid` 设置为 true 时，仅统计报告混合传输的节点。本机 HTTP 服务始终只监听回环地址。程序可调用 `startApi(dir, { port: 48101, observer: roster })`。

未配置列表时，接口响应保持原样。配置后，仅本地已收录的交易回执会增加 `agreement`。服务依次读取各节点的链顶、区块和链顶，每次读取限时一秒。链顶发生变化时重试一次。同一高度的并发查询可以共用正在进行的采样，已完成的采样不会复用。服务再次检查本地交易收录情况、链顶和深度。必须超过全部配置节点的半数一致，发现冲突时以冲突为准。此结果不能证明交易已经最终确定或节点由不同运营者控制。

状态含义见上表。`configured` 表示配置节点总数，`threshold` 表示所需的最少节点数，`matching` 表示一致的节点数。发生冲突或无法判断时，matching 为零，depth 为 null。回执原有的状态始终表示本地节点的结果。

## Local tests · 本地测试

```sh
node --test test/wallet-pay.test.mjs
node --test test/api-spec.test.mjs
node --test test/api.test.mjs
QBX_PROFILE=capacity node --test test/api.test.mjs
QBX_PROFILE=rapid node --test test/api.test.mjs
QBX_PROFILE=velocity node --test test/api.test.mjs
```

See [PORTFOLIO.md](PORTFOLIO.md) for Core 0.7 asset pages and the JavaScript client.

核心版 0.7 资产分页和 JavaScript 客户端用法见 [PORTFOLIO.md](PORTFOLIO.md)。
