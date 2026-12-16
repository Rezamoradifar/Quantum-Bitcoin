# Offline node updates and recovery · 离线节点升级与恢复

## English

Use a **disposable local test roster** on Linux. All peers must be on 127.0.0.1. Use Python 3.10+ and the kit's Node.js runtime. The offline selector can run once without prompts. It never fetches code, starts a peer, mines, changes service settings or opens a wallet. Web 0.5 and the combined server launcher use separate installation paths.

Run a trusted copy of `upgrade.py` from outside the node directory. Verify the update ZIP through an independent trusted source and pin its exact SHA-256. A digest from an unverified download cannot establish trust. The updater runs code from the pinned kit to check a **copy** of the stopped ledger. Use only a reviewed test kit. See [RELEASE.md](RELEASE.md) for detached signature verification. Keep the node and staging directories private and unchanged during each pass.

### Automatic rolling update

Use `rollout.py` from the trusted extracted kit on Linux. Start with **3–16 cleanly stopped disposable nodes** in a discovery cluster. Pause block creation and new submissions. Each member needs the same tip and the same pending IDs in the same order. Keep the roster directory private. Disable other launchers for the entire pass.

Set `OLD_ZIP` and `NEW_ZIP` to different, compatible, local Core archives of the same version. Set `OLD_PIN` and `NEW_PIN` to their independently verified SHA-256 values. Set `ROOT` to the cluster folder containing node1, node2 and the other peers. Run the command from outside the roster.

```sh
python3 -B rollout.py "$ROOT" "$OLD_ZIP" "$NEW_ZIP" --from-sha256 "$OLD_PIN" --sha256 "$NEW_PIN" --observe 30
```

The supervisor checks both kits and all node identities. It starts the existing versions in the foreground. A previously unmanaged node starts on the old kit. It stops one child at a time, verifies the remaining mesh, selects the new kit with `upgrade.py`, restarts that member and audits every ledger and queue before moving on. Already upgraded members are checked and skipped. No background service remains after the command exits.

- Exit 0 reports `updated` or `unchanged`. The observation window accepts 0–3,600 seconds and defaults to five seconds. During this window, one unexpected process exit triggers one restart from the checked installation and another group audit. The peer recovers its own SQLite journal.
- Exit 2 reports `rolled-back`. The rollout failed but the supervisor restored the previous software on the members attempted during this pass in reverse order and rechecked the group. Previously upgraded members are left on their existing kit.
- Exit 1 indicates an unsuccessful check or interruption. Stop and compare the selected generation, checkpoint, backup and logs for every member before retrying. An incompatible ledger or unavailable group can prevent rollback. The tool does not overwrite existing history or delete journal files. Use the separate recovery procedure below only if the ledger is absent.

After a successful run the supervisor leaves the roster stopped. Start each selected kit using the foreground command below. The private roster and individual ZIPs stay local. Keep a separate backup before beginning.

### Select the kit

1. Stop one local test peer cleanly. Disable its automatic restart during this operation. Let remaining peers keep running. Use the same Core version and network profile. Keep the original kit available.
2. In the example, `NODE` names the existing node folder, `ZIP` is the proposed local release and `PIN` is its independently verified 64-character lowercase digest. In the first command, set the path variables as needed. Set `PIN` before running the second command.
3. Save the returned `zipSha256`, `backupSha256`, block height and hash separately. When changing a previously managed release, also pass `--from-sha256 "$PREVIOUS_PIN"` with the last selected ZIP digest. Do not mix 0.6 and 0.7.

```sh
NODE=cluster/node2
ZIP=../QBX-Core-0.6.0.zip
python3 -B upgrade.py apply "$NODE" "$ZIP" --sha256 "$PIN"
```

A successful pass selects `$NODE/.qbx-update/current/kit` for the next start. Use the entry point below to run it in the foreground. For 0.7 use the corresponding ZIP, folder and `qbx7.mjs`. For a nonstandard network, set its original `QBX_PROFILE` when starting the peer and running commands. From a separate terminal compare status, pending IDs, audit and receipts with another peer before moving on.

```sh
node "$NODE/.qbx-update/current/kit/qbx6.mjs" serve "$NODE"
```

### What a pass does

- A nonzero exit means stop and investigate. A busy ledger, WAL side files, a mismatched release pin or a failed replay blocks activation. Do not remove SQLite side files. Resolve an unclean shutdown with the existing compatible kit and a clean stop first.
- The updater verifies the complete ZIP and file inventory, locks the stopped ledger, then tests a writable migration on a private clone. It checks the replay result and ordered pending IDs and verifies a standalone backup. It leaves the original ledger and identity files in place. The selected kit applies its own compatible schema changes on normal startup.
- An atomic rename switches the code and backup together. Prior generations remain in `.qbx-update/run-*`. An interrupted staging pass leaves the prior selection usable. A failed final directory sync triggers a pointer rollback. Check the current record after a system crash. Repeating the same command checks the kit and backup and returns `unchanged` if the ledger bytes are unchanged. A changed ledger creates a fresh backup (`refreshed`). Keep enough space for retained generations, a working clone and backups.
- If the new peer later fails after startup, stop it. To switch back, apply a separately pinned compatible earlier ZIP using the current pin as `--from-sha256`. The same replay checks apply. No automatic rewind of confirmed history or replacement of a damaged database is allowed.

### Recover a missing ledger

The current backup is `$NODE/.qbx-update/current/backup.sqlite`. It covers the last successful pass only. Use separate periodic backups for later blocks. Recovery requires the same stopped node, its intact identity, a matching kit, both previously recorded digests and an **absent** ledger with no side files. Never delete or rename a live ledger to force recovery. For an existing damaged database, preserve the directory for review and use the standard restore workflow in a separate empty test node.

```sh
python3 -B upgrade.py recover "$NODE" "$ZIP" --sha256 "$PIN" --backup-sha256 "$BACKUP_PIN"
```

Compare the returned height and hash with the recorded checkpoint. Start the selected kit and compare missing history and pending transactions with the rest of the roster. Recovery uses the kit's verified restore operation and refuses to overwrite an existing ledger. A local backup on the same disk cannot cover disk loss. No test result authorizes a public network.

## 简体中文

仅在 Linux 上使用临时本机测试节点。所有节点地址必须是 127.0.0.1。需要 Python 3.10 或更高版本和软件包指定的 Node.js。升级工具可无交互执行一次，不联网下载代码，不启动节点，不挖矿，不修改系统服务，也不打开钱包。网页版 0.5 与完整服务器包使用独立的安装目录。

请在节点目录之外运行可信的 `upgrade.py`。通过独立可信渠道验证本地 ZIP 的 SHA-256。未经核实的下载页所附摘要不能证明来源。程序会执行经过固定摘要核对的软件包代码，在账本副本上检查升级。请只使用已审查的测试包。分离式签名验证见 [RELEASE.md](RELEASE.md)。操作时应独占使用私有节点和暂存目录。

### 自动滚动升级

在 Linux 上从可信的解压目录运行 `rollout.py`。准备一个启用了节点发现功能的本机临时集群，含 **3 至 16 个正常停止的节点**。暂停出块和提交交易。所有节点须有相同链头和顺序一致的待处理交易标识。保护节点目录，整个过程中停用其他启动程序。

将 `OLD_ZIP` 和 `NEW_ZIP` 设为同一核心版本的两个不同且兼容的本地压缩包，将 `OLD_PIN` 和 `NEW_PIN` 设为经过独立核验的 SHA-256 摘要。将 `ROOT` 设为包含 node1、node2 等节点目录的集群目录。事先另外保存备份。请在集群目录外运行英文部分的 `rollout.py` 命令。

程序核验两个软件包和全部节点身份，在前台启动现有版本。未管理过的节点使用旧包。每次只停止一个子进程，检查其余节点的完整连接，调用 `upgrade.py` 切换软件包，重启该节点并复核所有账本和交易队列。已升级的节点只做检查。命令退出后不会留下后台服务。

- 退出码 0 表示已升级（`updated`）或无需切换（`unchanged`）。观察时间为 0 至 3,600 秒，默认五秒。观察期间若有一个节点意外退出，程序会核验其安装目录，自动重启一次并重新核对整个集群。节点自行恢复 SQLite 日志。
- 退出码 2 表示本次升级失败，但已倒序回退本次尝试切换的节点并重新核对集群（`rolled-back`）。本次操作开始前已有的新版节点保持原版本。
- 退出码 1 表示检查失败或流程中断。请先核对各节点的版本、检查点、备份和日志，再决定是否重试。账本不兼容或集群不可用可能导致回退失败。程序不会覆盖历史或删除数据库日志。只有账本确实缺失时才使用下方单独的恢复流程。

正常结束后节点均处于停止状态。请用下方说明中的前台启动命令运行各节点选定的版本。节点名册和软件包始终保留在本机。

### 选择版本

1. 正常停止一个本机测试节点，升级时暂停该节点的自动重启。其他节点可以继续运行。保留原软件包和原网络配置。
2. 在上方示例中，`NODE` 指向原节点目录，`ZIP` 指向本地候选包，`PIN` 是经独立核对的 64 位小写十六进制摘要。设置好变量后运行 `apply` 命令。已由此工具管理的节点要切换版本时，还需使用 `--from-sha256 "$PREVIOUS_PIN"` 传入当前版本的摘要。
3. 单独保存返回的 `zipSha256`、`backupSha256`、区块高度和哈希值。成功后使用上面的 `serve` 命令在前台启动所选版本。0.7 使用对应压缩包、目录和 `qbx7.mjs`。请勿混用 0.6 和 0.7。非标准网络启动时仍需指定原来的 `QBX_PROFILE`。在另一终端与其他节点比对状态、待处理交易、账本核验结果和回执，再处理下一个节点。

### 升级与回退

- 非零退出码表示需要暂停检查。账本被占用、存在 SQLite 辅助文件、版本摘要不匹配或验证失败时不会切换。请勿删除辅助文件。异常关机后请先使用兼容的旧版本正常启动并停止节点。
- 工具核对整个压缩包和文件清单，锁定已停止的账本，在私有副本上模拟可写迁移，核对完整重放结果、待处理交易顺序和独立备份。原账本和身份文件保持原位。新版本下次启动时才应用兼容的数据库结构更改。
- 单次原子重命名同时切换程序和备份。历史版本保留在 `.qbx-update/run-*`。暂存中断时仍可使用旧版本。最后的目录同步失败时工具自动回退版本指针。系统崩溃后请核对当前记录。重复操作会检查已安装的程序和备份。账本字节相同返回 `unchanged`，变化后生成新备份并返回 `refreshed`。请为历史版本、工作副本和备份预留空间。
- 如果启动后才发现故障，请停止该节点，核对兼容旧版 ZIP 摘要并用当前摘要作为 `--from-sha256` 再次执行升级命令。回退也需通过重放检查。不会自动回滚已确认历史或覆盖损坏的账本。

### 恢复缺失的账本

当前备份位于 `$NODE/.qbx-update/current/backup.sqlite`，只覆盖最近一次成功操作时的状态。请另外定期备份新数据。恢复需要原节点已停止、身份文件完好、软件包和两项独立记录的摘要均匹配，并且账本及辅助文件均不存在。请勿为了恢复而删除或移动正在使用的账本。若已有损坏的账本，请保留目录供检查，在另一个空测试节点使用标准恢复流程。

运行上方 `recover` 命令，核对返回的高度和哈希值。恢复流程使用核心软件包的验证机制，拒绝覆盖现有账本。启动所选节点后，对照其他节点检查补齐的历史与待处理交易。同盘备份无法应对磁盘损坏。测试结果不代表允许启动公网。
