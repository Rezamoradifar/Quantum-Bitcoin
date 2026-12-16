# QBX Studio · VM1 editor · VM1 编辑器

## English

Use a disposable Core 0.7 network. Open the kit's `studio.html` in a recent browser and choose **Contracts → Deploy contract**. The private website offers the same editor in draft mode. The compiler and test calls run on the device. Never enter private keys or passwords here.

### First contract

The default counter accepts calls from its creator. A is the increment. B must match the current value in slot 0. The value stops at 1,000. Slot 1 records the block height.

```text
require owner
require slot0 == b
slot0 = min(slot0 + a, 1000)
slot1 = height
```

1. Check the instruction count, peak stack and byte size. Open **Compiled instructions** to inspect the exact code. The name affects the fee.
2. In **Test calls**, keep the first height at 125, starting funds at zero and the creator as caller. Use two lines, `25 0` and `10 25`. Select **Run locally**. Slot 0 reaches 35, slot 1 reaches 126, and the two successful calls cost 1,802 atoms. The deployment fee for the name Counter is a separate 1,330 atoms.
3. Replace line two with `10 0`. Run again. The second call fails and restores the previous state. Choosing another account instead fails the first call. A simulation failure does not invalidate an otherwise valid deployment request. Review the intended conditions before proceeding.
4. **Save source** writes `program.vm1`. Copy its contents back into the editor to resume. **Save test JSON** writes `vm1-scenario.json` for the offline simulator. **Save request** in draft mode or **Save JSON** locally writes an unsigned deployment only. There is no automatic signing, funding, calling or submission.

Run these commands from the kit directory with the matching network profile. The simulator returns exit code 2 for a reverted call.

```sh
node contract-kit.mjs simulate vm1-scenario.json
node qbx7.mjs quote request.json
node --test test/vm-editor.test.mjs
```

In a local sandbox, select **Load request**, compare the network, name, instructions, nonce and fee with the terminal, then use a disposable test wallet to review and sign. Follow the [sandbox instructions](README.md) to confirm the deployment and copy its transaction ID. Use that confirmed ID for subsequent calls. Never use the all-zero simulation ID. The hosted editor targets Standard. Local Studio uses its node's profile.

### Repeatable checks

In **Test calls**, add a vertical bar and the expected fields after a pair. This example uses the default counter, the creator and height 125.

```text
25 0 | slot0=25 slot1=125 fee=900
10 25 | slot0=35 slot1=126 fee=902
5 0 | revert=assertion slot0=35 slot1=126 balance=98198 fee=0
```

The last call deliberately supplies stale input. The VM reverts and the test passes because it expected that exact reason and the restored values. Change `slot0=35` on line two to `slot0=36` to see the mismatch. The report compares values after each call. Checks never change the transaction or fee.

- A call must succeed unless the last line sets `revert=assertion`, `revert=funds` or `revert=arithmetic`. Unexpected reverts fail the test and skip later rows. An ordinary value mismatch leaves the VM free to run the next call.
- Use each field once per line. Use `slot0` to `slot7` for storage, `funds` for the contract, `balance` for the caller, `refund` for cumulative credits to a separate creator, and `fee` for the fee actually charged on this call. For a reverted call, `fee=0`. The whole test input can contain up to 8,192 characters.
- To create a baseline, run unannotated calls and select **Record results**. This inserts the observed values and reruns the test. Review each value independently. Recording is unavailable if an earlier failure skipped rows or you already entered expectations.
- **Save checks** includes the program source, name, profile, synthetic inputs and expectations in plain text. Review the file before sharing. **Save test JSON** remains compatible with the plain simulator, which ignores the editor's expectations. Neither file includes a wallet.

Replay the checks offline in the matching Core 0.7 profile. This recompiles the source in the checks file. To test a revision, replace its `source` value and keep the original expected values. Exit 0 means the checks passed, 2 means a mismatch, and 1 means invalid input or a different profile.

```sh
node vm-editor.mjs check vm1-checks.json
```

### Language and execution

- One statement per line. A `#` starts a comment. Names and opcodes are case insensitive. The compiler also accepts native VM1 instruction lists. Use a single syntax in each file.
- Expressions read `a`, `b`, `height`, `owner` (1 for creator, 0 otherwise), `funds` and `slot0` through `slot7`. Use decimal integers from 0 to 9007199254740991 without leading zeros. Parentheses and `min(x,y)` group values. Multiplication binds before addition or subtraction, then `<` and `==`. Comparisons produce 0 or 1. Group multiple comparisons explicitly.
- `require EXPR` reverts on zero. `slot0 = EXPR` writes one slot. `release EXPR` pays the caller. `refund EXPR` pays the creator. Invalid arithmetic, unmet conditions or insufficient contract funds revert that call. The test stops at the first rejection. Later lines do not execute.
- A source may have up to 4,096 characters. The network enforces 64 instructions, stack depth 16, eight slots, an empty final stack, at least one write or payout instruction and a maximum encoded action size of 512 bytes. Programs are immutable and cannot make nested calls.
- Each test starts with eight zero slots, a synthetic vault, a caller with 100,000 atoms and a zero call nonce. Enter 1–16 pairs of A and B. Each pair uses a successive hypothetical block. Starting funds are assumed, so only successful call fees count. Compare the test fixture with the actual chain before signing. It contains no real wallet state.

## 简体中文

仅使用一次性核心版 0.7 私有网络。用新版浏览器打开软件包的 `studio.html`，选择**智能合约 → 部署合约**。私有网站提供相同的草稿编辑器。编译和测试调用均在设备上进行。请勿在此输入私钥或密码。

### 第一个合约

上方默认计数器仅允许创建者调用。A 是增加量，B 必须与存储槽 0 的当前值一致。累计值最多为 1,000。存储槽 1 记录区块高度。

1. 查看指令数量、栈峰值和字节数。展开**编译后的指令**核对实际代码。名称会影响手续费。
2. 在**测试调用**中保留起始高度 125、初始资金 0 和创建者身份。输入两行 `25 0` 和 `10 25`。点击**本地运行**。存储槽 0 为 35，存储槽 1 为 126。两次调用累计收取 1,802 个最小单位。名称为 Counter 时，部署另需 1,330 个最小单位。
3. 把第二行改为 `10 0` 再次运行。第二次调用会失败并保留上次状态。选择其他账户会导致首次调用失败。模拟失败不影响格式有效的部署草稿，请先确认预期条件。
4. **保存源码**生成 `program.vm1`，重新粘贴文件内容即可继续编辑。**保存测试 JSON** 生成可供离线重放的 `vm1-scenario.json`。草稿模式的**保存请求**和本地模式的**保存 JSON** 只生成未签名部署请求。不会自动签名、注资、调用或提交。

在匹配的网络模式下，从软件包目录执行上方三条命令。模拟调用回退时退出码为 2。请在本地沙盒选择**载入请求**，在终端核对网络、名称、指令、序号和手续费，再用一次性测试钱包签名。按[沙盒说明](README.md)确认部署，复制已确认交易的标识用于后续调用。不要使用全零模拟标识。网站草稿使用标准模式，本地工作台使用节点的网络模式。

### 可重复的检查

在**测试调用**中，每组参数后加竖线和预期字段。以下示例使用默认计数器、创建者身份和起始高度 125。

```text
25 0 | slot0=25 slot1=125 fee=900
10 25 | slot0=35 slot1=126 fee=902
5 0 | revert=assertion slot0=35 slot1=126 balance=98198 fee=0
```

最后一次调用故意传入过期值。虚拟机按预期回退，原因和恢复后的值均符合预期，因此检查通过。把第二行的 `slot0=35` 改为 `slot0=36` 即可查看差异。每次调用后核对结果，检查不会改变交易或手续费。

- 默认要求每次调用成功。仅最后一行可设置 `revert=assertion`、`revert=funds` 或 `revert=arithmetic`。意外回退会使检查失败并跳过后续调用。普通数值不符时，虚拟机仍可继续执行下一行。
- 每个字段每行只可使用一次。用 `slot0` 至 `slot7` 核对存储槽，`funds` 核对合约资金，`balance` 核对调用方余额，`refund` 核对与调用方不同的创建者收到的累计退款，`fee` 核对本次实际收取的手续费。回退时 `fee=0`。调用输入最多 8,192 个字符。
- 运行未填写预期值的调用后，点击**记录结果**。工作台会填入观测值并重新运行。请独立核对每个值。若因失败跳过调用或已填写预期值，则不能重新记录。
- **保存检查文件**将源码、名称、网络模式、模拟输入和预期值保存为明文，分享前请复核。**保存测试 JSON** 仍生成供普通模拟器使用的文件，不含编辑器的预期值。两种文件均不含钱包。

在相同的核心版 0.7 网络模式下执行 `node vm-editor.mjs check vm1-checks.json`，即可离线重新编译文件中的源码并检查。测试新版本时，替换 `source` 字段并保留原预期值。退出码 0 表示通过，2 表示结果不符，1 表示输入无效或网络模式不符。

### 语法与执行

- 每行一条语句。用 `#` 添加注释。关键字和指令不区分大小写。也可输入原生 VM1 指令列表，每份程序只可选一种语法。
- 表达式可读取 `a`、`b`、`height`、`owner`（创建者为 1，其他账户为 0）、`funds` 和 `slot0` 至 `slot7`。十进制整数范围为 0 至 9007199254740991，不能有多余的前导零。可用括号和 `min(x,y)`。先乘，后加减，最后比较 `<` 或 `==`。比较结果为 0 或 1。多次比较请用括号分组。
- `require EXPR` 在值为零时回退。`slot0 = EXPR` 写入存储槽。`release EXPR` 向调用方付款。`refund EXPR` 向创建者退款。运算越界、条件不满足或资金不足会撤销当次调用。测试在首次失败时停止。
- 源码最多 4,096 个字符。网络限制为 64 条指令、栈深度 16、八个存储槽。结束时栈必须为空，且至少有一条写入或付款指令。操作编码后最多 512 字节。程序不可修改，不支持嵌套调用。
- 每次测试从八个零值存储槽和模拟资金开始，调用方有 100,000 个最小单位，初始调用序号为零。输入 1 至 16 对 A 和 B，每对模拟下一个区块。初始资金为假设值，只累计成功调用的手续费。签名前请与实际链上状态核对。模拟文件不含真实钱包状态。
