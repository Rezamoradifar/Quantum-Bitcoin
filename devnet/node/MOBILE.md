# QBX 0.5 local web app

## English

Use a fresh test directory on a device that can run the packaged Linux node.
Follow [README.md](README.md) to check dependencies. Start the node from the extracted folder.

```sh
python3 qbx.py serve --web
```

1. On the **same device**, open [QBX Local Testnet](http://127.0.0.1:3005/) in a browser that supports web apps. Keep the node running through the first load. Select 中文 to switch to Simplified Chinese.
2. Choose **Install app** or **Add to Home Screen** in the browser menu if available. The wallet and block explorer shortcuts depend on browser support. There is no native app or bundled mobile node.
3. Start the node before opening the shortcut. If the node stops, reopening the app shows a connection guide after the first successful service worker installation. Restart the same node on the same port and choose **Reconnect**. If the browser clears site storage, open the original URL again while the node runs.

The node listens only on this device. A phone cannot reach a laptop through the phone's own loopback address. Keep the server private. Do not expose it on the LAN or internet.

### Prepare a payment without a node

1. Ask the recipient for a public **qbx5** address or a **qbx-testnet-v5** request. Never paste a password, key or backup. Plain hexadecimal input is not accepted here.
2. Open **Prepare a transfer draft** on the offline screen or in Wallet. Enter the test amount to eight decimal places or fewer. If the request already specifies an amount, leave the amount field empty or match it exactly.
3. Choose **Prepare draft**, check the amount and recipient, then **Download draft** before reconnecting. **Clear** removes the screen preview. It does not delete downloaded copies. The JSON file contains the public recipient and amount in plain text, the network, timestamps, format and a SHA-256 checksum. It expires after 24 hours. Keep your device clock accurate.
4. Reconnect and open **Wallet** on the same Web 0.5 test ledger. In **Prepare a transfer draft**, select **Open a QBX draft file**. The wallet verifies the file format, expiry and checksum, then validates the address. Draft preparation checks address syntax. The signing step also checks the qbx5 checksum. A request code has no address checksum. A file checksum can detect damage but cannot prove who created the draft.
5. Confirm the full recipient, amount and correct test ledger independently. With a funded disposable wallet selected, choose **Fill in transfer**. The form stays editable. **Review transfer** needs a live balance. Signing and producing one test block require separate confirmation. Nothing is submitted on reconnect. Check history first if a previous submission was interrupted.

### Check recovery without a personal file

Open the extracted **QBX-Offline-Wallet.html** while disconnected. Choose **Recovery check** and **Run recovery check**. Keep the screen visible. The page creates a disposable Web 0.5 wallet in memory, encrypts and restores a backup, checks the original address and signs a challenge with ML-DSA-87. It then prepares, reviews and signs a test payment of 0.00000001 QBX with nonce 0. A separate message encoder and the ledger verifier both check the signature and reject a changed amount. Both use the same ML-DSA library. No personal file is opened. No payment or backup is saved or sent.

After **Recovery passed**, expand **Local check report** for a summary with no wallet or device details. This local result cannot establish whether a physical device was used, your own backup works or the browser supports file selection, downloads or app installation. If the check fails, use a browser with Web Crypto and the original packaged HTML. Never upload wallet files to a web viewer.

### Signing lock

The offline signing panel locks when the page becomes hidden, freezes or has no signing activity for two minutes. It clears the backup selection and password inputs, discards pending signing results and removes the signed download link. Your public draft stays on the page until you clear it or leave. Locking cannot erase downloaded copies or cancel an existing signed payment. Some phones hide the page when switching apps or opening a file picker. Prepare the draft and note the nonce **before** restoring a disposable backup. After a lock, reopen the backup and repeat the review.

### Recover and sign on a separate offline phone

The ZIP also contains **QBX-Offline-Wallet.html**. It works independently of the node. It needs a browser that runs local HTML, supports Web Crypto, opens JSON files and saves downloads. Some phone file viewers disable scripts or downloads. If the controls do not work, stop. Do not upload a backup or password to an online viewer. Only use fresh, disposable Web 0.5 test wallets. Core 0.6, Core 0.7 and CLI wallets have different signing formats.

1. Check the node ZIP against a trusted digest before extracting. Copy the standalone HTML and your encrypted Web 0.5 browser backup to the offline device through a trusted channel. Keep the password separate. Disconnect the device, check its clock and open the HTML locally. The same controls are available on the installed local app's recovery page after a node outage.
2. Under **Sign offline**, open the encrypted backup and choose **Restore in memory** after entering its password. Compare the entire displayed sender address with your records. This verifies recovery without importing anything into browser storage. The password input is cleared and the temporary signing key is discarded after each operation. Keep the original encrypted backup.
3. On the connected device, open **Wallet → Offline signing & signed transfers**, enter the sender's public address and choose **Look up next nonce** on the intended Web 0.5 ledger. Verify the balance. Do not guess the nonce or authorize two payments with the same one.
4. On the offline device, use **Prepare a transfer draft** to open an unexpired draft or create one as described above. Enter the nonce under **Sign offline** and choose **Review payment**. The signer checks the draft checksum, expiry and any qbx5 address checksum. Compare the full sender, recipient, amount and nonce independently. The offline device has no current balance or account state.
5. Re-enter the backup password and choose **Sign with ML-DSA-87**. Save **QBX-signed-v5.json** and note its transaction ID. The signed file is plain text and can authorize payment on compatible Web 0.5 ledgers. **It does not expire.** Keep it private. Only transfer this signed file to the connected device. Choose **Forget wallet** and **Clear** on the offline device. Neither action removes saved files.
6. In the connected wallet, open the signed file, check both addresses, amount, nonce and transaction ID against the offline screen, then confirm **Submit & mine one block** only for this disposable test. The sender receives a separate block reward. The review lasts two minutes. If a submission is interrupted, check the transaction ID in Explorer before retrying. No payment is submitted automatically.

The service worker stores only the offline recovery page and three fixed scripts. It never saves API results, account data or keys, and never queues a transfer. The existing wallet uses separate browser storage for its encrypted test vault. Back up the encrypted test vault before clearing site data or removing the app. A shortcut is not a backup. Use disposable test keys only. Keep 0.5 separate from Core 0.6 and 0.7.

## 简体中文

请在能运行软件包中 Linux 节点的设备上使用全新的测试目录。按照 [README.md](README.md) 检查依赖项，在解压目录中启动节点。

```sh
python3 qbx.py serve --web
```

1. 在**同一台设备**上使用支持网页应用的浏览器打开 [QBX 本地测试网](http://127.0.0.1:3005/)。首次加载期间请保持节点运行。默认语言为英语，选择“中文”即可切换为简体中文。
2. 如果浏览器菜单中有“安装应用”或“添加到主屏幕”，请选择该选项。钱包和区块浏览器快捷方式取决于浏览器支持情况。此版本为网页应用，不含原生应用或手机节点。
3. 打开快捷方式前请先启动节点。首次成功安装服务工作线程后，如果节点停止，重新打开应用时会显示连接指南。请在同一端口重新启动原节点，然后选择“重新连接”。如果浏览器清除了网站存储，请在节点运行时重新打开原网址。

节点仅监听本机地址。手机上的回环地址无法访问笔记本电脑的节点。请保持服务器私有，切勿将其开放到局域网或互联网。

### 节点离线时准备转账

1. 向收款人索取公开的 **qbx5** 地址或 **qbx-testnet-v5** 收款请求。切勿粘贴密码、密钥或备份。本功能不接受纯十六进制输入。
2. 在离线页面或钱包中打开“准备转账草稿”。测试金额最多保留八位小数。如果收款请求已指定金额，请将金额栏留空或填写相同金额。
3. 选择“生成草稿”，核对金额和收款人，并在重新连接前选择“下载草稿”。“清空”只会清除屏幕预览，不会删除已下载的文件。JSON 文件以明文保存公开收款地址、金额、网络、时间、格式及 SHA-256 校验和。草稿在 24 小时后过期。请确保设备时间准确。
4. 重新连接后，在同一网页端 0.5 版测试账本中打开“钱包”。在“准备转账草稿”内选择“打开 QBX 草稿文件”。钱包会检查文件格式、有效期及校验和，再验证地址。草稿生成步骤检查地址格式，签名步骤还会核对 qbx5 校验码。收款请求本身没有地址校验码。文件校验和可以检测文件损坏，无法证明创建者的身份。
5. 请独立确认完整收款地址、金额及测试账本。选择有余额的临时测试钱包后，点击“填入转账信息”。此时仍可修改表单。“核对转账”需要实时余额。签名并挖出一个测试区块需要单独确认。重新连接不会自动提交。若之前的提交曾中断，请先查看历史记录。

### 无需个人文件的恢复检查

断网后打开解压得到的 **QBX-Offline-Wallet.html**。选择“恢复检查”，点击“运行恢复检查”。请保持页面可见。页面在内存中新建临时网页版 0.5 钱包，加密并恢复备份，核对原地址，再使用 ML-DSA-87 对挑战消息签名。接着，页面会生成、核对并签署一笔金额为 0.00000001 QBX、交易序号为 0 的测试付款。独立的消息编码验证流程和账本验证器都会核验签名并拒绝金额被修改的付款。两者使用同一个 ML-DSA 库。演练不会打开个人文件，也不会保存或发送付款或备份。

看到“恢复检查通过”后，展开“本地检查报告”即可查看不含钱包或设备信息的摘要。该结果仅代表本地演练成功，无法证明使用了真实设备，也无法确认自己的备份、文件选择、下载或应用安装是否正常。若检查失败，请使用支持 Web Crypto 的浏览器和原始软件包中的 HTML 文件。切勿将钱包文件上传到网页查看器。

### 签名锁定

当页面隐藏、冻结或两分钟内未操作签名面板时，系统会自动锁定离线签名。锁定会清除备份选择和密码输入框，丢弃尚未完成的签名结果并移除签名文件下载链接。公开草稿将保留至清空或离开页面。锁定无法删除已下载的文件，也无法撤销已签名的付款。部分手机在切换应用或打开文件选择器时会隐藏页面。请先准备草稿并记下交易序号，再恢复临时测试备份。锁定后请重新打开备份并再次核对。

### 在独立的离线手机上恢复并签名

压缩包中的 **QBX-Offline-Wallet.html** 可以独立运行，无需在手机上安装节点。浏览器必须支持本地 HTML、Web Crypto、打开 JSON 文件和保存下载。部分手机文件查看器禁用脚本或下载。若控件无法使用，请停止操作。切勿将备份或密码上传至在线查看器。仅使用新建的临时网页版 0.5 测试钱包。核心版 0.6、0.7 及命令行钱包使用不同的签名格式。

1. 解压前请通过可信来源核对节点压缩包摘要。通过可信渠道将独立 HTML 和网页版 0.5 的加密备份复制到离线设备。密码请分开保管。断开网络，核对设备时间，在本地打开 HTML。在已安装的本地应用中，节点离线后的恢复页面也提供相同功能。
2. 在“离线签名”中选择加密备份，输入密码后点击“在内存中恢复”。请核对完整的发送地址。恢复验证不会将钱包导入浏览器存储。每次操作后清空密码输入框并丢弃临时签名密钥。请保留原始加密备份。
3. 在联网设备上打开“钱包 → 离线签名与已签名转账”，在目标网页版 0.5 账本中输入发送方的公开地址，选择“查询下一个交易序号”。核对余额。切勿猜测序号，也不要为两笔付款使用同一序号。
4. 在离线设备的“准备转账草稿”中打开未过期的草稿或按上文新建草稿。在“离线签名”中输入序号，选择“核对付款”。签名工具将检查草稿校验和、有效期和 qbx5 地址校验码。请独立核实双方完整地址、金额和序号。离线设备无法获取实时余额或账户状态。
5. 再次输入备份密码，选择“使用 ML-DSA-87 签名”。保存 **QBX-signed-v5.json** 并记录交易标识。这份明文签名文件可在兼容的网页版 0.5 账本上授权付款，**永不过期**。请保密。仅将此签名文件转移到联网设备。在离线设备选择“清除钱包”和“清空”。这些操作不会删除已保存的文件。
6. 在联网钱包中打开签名文件，与离线设备核对双方地址、金额、序号和交易标识。仅在临时测试中确认“提交并挖出一个区块”。区块奖励另付发送方。核对窗口持续两分钟。若提交中断，请先在区块浏览器中查询交易标识，再决定是否重试。系统不会自动提交付款。

服务工作线程仅缓存离线恢复页面和三个固定脚本，不会缓存接口响应、账户信息或密钥，也不会将转账加入队列。现有钱包使用单独的浏览器存储保存加密测试钱包。清除网站数据或移除应用前，请备份加密测试钱包。快捷方式不能代替备份。仅使用临时测试密钥。请将 0.5 版与核心网络 0.6 版及 0.7 版分开使用。
