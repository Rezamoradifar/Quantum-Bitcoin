# QBX private release checks

## English

Use a trusted checkout on an offline machine with Node.js 24.24.0. Keep it separate from the kit under review. Never execute a verifier from an unauthenticated download. Extract to a new private directory and leave the directory unchanged during review. Run these commands from the trusted lab directory.

```sh
node --test test/release-check.test.mjs
node release-check.mjs spec 6
node release-check.mjs spec 7
QBX_PROFILE=capacity node release-check.mjs spec 7
```

The tests generate disposable keys and synthetic kits. They require no wallet, network or registry. The default profile is standard. Both 6 and 7 also support separate capacity, rapid and velocity profiles. Each combination has a different genesis ID. The dry run compares genesis, block limits, timing and every paying height against a separate integer schedule. With 100,000,000 atoms per QBX, 33 paying eras of 210,000 blocks issue 20,999,999.9769 QBX. Rounding leaves 0.0231 QBX below the 21,000,000 cap. Height 6,930,001 starts zero subsidy. Fees do not create new coins. This calculation does not replay a live ledger.

### Detached signatures

For a private rehearsal, set KIT to the extracted directory containing SHA256SUMS. Set SIG to a new file outside KIT. The test signer pipes a disposable ML-DSA-87 PKCS#8 PEM from an isolated test fixture. Do not use real credentials, wallet keys or node keys. The tool creates no persistent signing keys and will not replace a signature. The reviewer must obtain the matching SPKI PEM public key independently, check its fingerprint through a trusted channel and set PUB to that file outside KIT.

```sh
node release-check.mjs sign "$KIT" "$SIG" < "$TEST_PKCS8"
node release-check.mjs verify "$KIT" "$PUB" "$SIG"
node release-check.mjs gate 7 "$KIT" "$PUB" "$SIG"
```

Choose gate 6 for the 0.6 kit or gate 7 for the 0.7 kit. Use QBX_PROFILE=capacity for capacity or QBX_PROFILE=rapid for the 30-second trial or QBX_PROFILE=velocity for the 10-second trial. Signing and verification check every listed SHA-256 digest and reject missing files, unlisted entries, duplicate paths and links. Keep the extraction pristine, including no generated caches. Only regular, nonempty files up to 16 MiB and a manifest up to 256 KiB are accepted. Paths use at most 512 ASCII characters. The detached 4,627-byte ML-DSA-87 signature covers the exact SHA256SUMS bytes including final LF with context `QBX-private-release/SHA256SUMS/v1`. The output fingerprints the DER public key and manifest with SHA-256. A signature authenticates the extracted contents to the supplied key. It does not authenticate ZIP metadata, establish the owner's identity or prevent rollback. Pin the expected release digest independently.

### Review record

The gate also checks the signed protocol, VM, ledger, peer, identity and entry modules against the trusted checkout. It runs the policy check from the trusted checkout. A nonzero exit indicates failure. On success, privateChecksPassed covers these local checks only. The optional last argument EVIDENCE names a separate directory. Place review files under `EVIDENCE/<genesis>/<manifestSha256>/` using the exact output from the gate.

- `independent-audit.md` records the review scope, findings and resolutions.
- `key-custody.md` records the custody and rotation process without secrets.
- `operator-diversity.md` records independent operator participation.
- `load-and-recovery.md` records workload, failures, recovery and resource usage.
- `upgrade-governance.md` records the protocol change and rollback process.

The inventory marks absent evidence as missing and hashes present evidence as unreviewed. A human must establish authenticity and sufficiency. No result authorizes a public launch. mainnetReady always remains false. These commands start no nodes and distribute no keys or signatures.

## 简体中文

在离线设备上使用可信代码和 Node.js 24.24.0。将待检查的软件包解压到独立的新目录，检查期间保持目录内容不变。不要执行未经认证的软件包中的验证程序。请在可信代码的 lab 目录中运行上面的命令。

测试使用临时生成的密钥和模拟软件包，无需钱包、网络或软件仓库。默认配置为 standard。第 6 版和第 7 版也可使用独立的 capacity、rapid 或 velocity 配置。八种组合的创世区块标识均不同。spec 命令按独立的整数规则核对创世参数、区块限制、时间参数和每个有奖励的区块高度。每个 QBX 包含 100,000,000 个最小单位。共 33 个奖励周期，每周期 210,000 个区块，计划发行 20,999,999.9769 QBX。取整后比 21,000,000 的上限少 0.0231 QBX。从高度 6,930,001 开始，区块补贴为零。手续费不增加发行量。此计算不重放实际账本。

### 分离式签名

KIT 指向包含 SHA256SUMS 的解压目录，SIG 指向该目录外尚不存在的签名文件。演练签名时，用 TEST_PKCS8 指定隔离测试环境中生成的一次性 ML-DSA-87 PKCS#8 PEM 文件，通过标准输入传入。禁止使用真实凭据、钱包密钥或节点密钥。程序不会保存签名私钥，也不会覆盖已有签名。验证方应通过独立可信渠道获取 SPKI PEM 公钥并核对指纹，使用 PUB 指定目录外的公钥文件。

0.6 软件包使用 gate 6，0.7 软件包使用 gate 7。容量演练设置 QBX_PROFILE=capacity，30 秒测试设置 QBX_PROFILE=rapid，10 秒测试设置 QBX_PROFILE=velocity。签名和验证都会核对所有 SHA-256 摘要，拒绝缺失文件、清单外条目、重复路径和链接。解压目录不能含有缓存。文件必须是非空的普通文件，最大 16 MiB，清单最大 256 KiB。路径最多包含 512 个 ASCII 字符。4,627 字节的 ML-DSA-87 分离式签名覆盖包含末尾换行符的原始 SHA256SUMS 字节，上下文为 `QBX-private-release/SHA256SUMS/v1`。输出包含 DER 公钥和清单的 SHA-256 指纹。签名只能确认解压内容与指定公钥的关系，无法验证 ZIP 元数据、确认持有人身份或防止回退。请通过独立渠道确认预期版本摘要。

### 审核记录

gate 还会把已签名的协议、虚拟机、账本、节点通信、身份和入口模块与可信代码进行比较，并使用可信代码核对参数。非零退出码表示失败。privateChecksPassed 仅表示本地检查通过。可选的最后一个参数 EVIDENCE 表示独立的证据目录。按照 gate 输出的值在 `EVIDENCE/<genesis>/<manifestSha256>/` 下存放以下文件。

- `independent-audit.md` 记录独立审计范围、发现和处理结果。
- `key-custody.md` 记录密钥保管与轮换流程，不包含任何密钥。
- `operator-diversity.md` 记录独立运营方的参与情况。
- `load-and-recovery.md` 记录负载、故障、恢复和资源使用情况。
- `upgrade-governance.md` 记录协议变更和回退流程。

缺失的材料标记为 missing。已提交的材料仅计算摘要，并标记为 unreviewed。真实性和充分性必须由人工审核。任何结果都不会授权公网发布，mainnetReady 始终为 false。这些命令不会启动节点，也不会分发密钥或签名。
