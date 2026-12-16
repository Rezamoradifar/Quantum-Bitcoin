# Private node transport · 私有节点通信

## English

Choose a transport when provisioning a new disposable roster. Standard clusters keep their existing P-256 certificates. Hybrid clusters use a new temporary ML-DSA-87 CA and a separate ML-DSA-87 certificate for each peer. Both the peer link and local control connection require mutual TLS 1.3, the registered certificate fingerprint and the single hybrid key exchange group `X25519MLKEM768`. The client checks the negotiated group. A setup failure stops the attempt. The temporary CA key is deleted after provisioning.

Tested on Linux with Node.js 24.24.0 and OpenSSL 3.5.10. Use a fresh directory, local loopback and no real wallet. Run the tests from the extracted kit. The commands below use the 0.6 executable. For Core 0.7 substitute `qbx7.mjs`, a new directory and free ports.

```sh
node --test test/transport.test.mjs
QBX_TRANSPORT=hybrid node qbx6.mjs init trial 3 46300 discovery
```

Open three terminals in the kit directory and run one command per terminal.

```sh
node qbx6.mjs serve trial/node1
node qbx6.mjs serve trial/node2
node qbx6.mjs serve trial/node3
```

In a fourth terminal check `node qbx6.mjs status trial/node2`. Look for `transport` set to `hybrid`, `auth` set to `ml-dsa-87` and `tls` set to `TLSv1.3`. On outgoing links `group` reports the negotiated group. On incoming links Node does not expose the group's name, so it is null. Check the outgoing end of each link. Stop each process with Ctrl+C.

The mode is stored in each node configuration. An explicit, conflicting QBX_TRANSPORT is rejected. Never edit the mode to convert a roster or share the private key files. Create a fresh roster before the 30-day certificates expire. This mode does not change the chain, activate automatic mining or sign a payment. For a separate capacity chain, follow [CAPACITY.md](CAPACITY.md) and supply QBX_PROFILE in **every** terminal. Do not mix existing directories or wallets. Live independent operation, key renewal and external security review remain open.

## 简体中文

仅在创建新的临时节点名单时选择通信模式。标准模式保留已有的 P-256 证书。混合模式会创建临时 ML-DSA-87 根证书和每个节点独立的 ML-DSA-87 证书。节点及本机控制连接都要求双向 TLS 1.3、已登记的证书指纹和唯一的混合密钥交换组 X25519MLKEM768。客户端核对实际协商的组。若配置失败，操作将停止。签发完成后删除临时根私钥。

在 Linux、Node.js 24.24.0 和 OpenSSL 3.5.10 上测试。请在新目录使用本机回环网络和一次性测试数据，禁止使用真实钱包。先执行上方测试和初始化命令。使用 0.7 版本时改用 qbx7.mjs、新目录和空闲端口。在三个终端分别执行一条 serve 命令。第四个终端运行 `node qbx6.mjs status trial/node2`。确认 transport 为 hybrid、auth 为 ml-dsa-87、tls 为 TLSv1.3。外连端的 group 显示实际协商的组名。入站连接无法获取该名称，显示 null，请在对端核对。按 Ctrl+C 逐个停止进程。

模式会保存在每个节点的配置中。若 QBX_TRANSPORT 与已保存的模式冲突，程序将拒绝加载。请勿修改配置来转换名单或共享私钥。证书有效期为 30 天，请在到期前另建测试集群。此设置不会更改链、自动挖矿或签署转账。容量测试请参阅 [CAPACITY.md](CAPACITY.md)，在每个终端设置 QBX_PROFILE。请勿混用目录和钱包。独立运营、密钥更新流程和外部安全审计仍待验证。
