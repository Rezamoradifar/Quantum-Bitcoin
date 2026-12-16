"""Generate the EN and Simplified Chinese editions from an archived public checkpoint."""
from pathlib import Path
import base64, datetime as dt, json, hashlib, sys, shutil, html
HERE=Path(__file__).resolve().parent
out=Path(sys.argv[1]).resolve()
out.mkdir(parents=True,exist_ok=True)
rec=json.loads((HERE/'checkpoint.json').read_text())
tip=rec['blocks'][0]
assert tip['height']==4 and rec['unit']==10**8 and rec['issued']==200*10**8
assert sum((5000000000 >> n)*210000 for n in range(33))==2099999997690000
def digest(path):
    return 'sha384-'+base64.b64encode(hashlib.sha384(path.read_bytes()).digest()).decode()
def tr(a,b):return b if cn else a
def paragraph(s):return '<p>'+s+'</p>'
def part(a,b):return '<section><h3>'+a+'</h3>'+paragraph(b)+'</section>'
def note(a,b):return '<aside><strong>'+a+'</strong>'+paragraph(b)+'</aside>'
def panel(a,b):return '<div class="band"><small>'+a+'</small><div>'+b+'</div></div>'
def link(url,txt):return '<a href="'+html.escape(url,quote=True)+'">'+txt+'</a>'
def table(headers,rows):
    return '<table><thead><tr>'+''.join('<th>'+v+'</th>' for v in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+str(v)+'</td>' for v in row)+'</tr>' for row in rows)+'</tbody></table>'
def block(a,b):return '<div class="field"><small>'+a+'</small><code>'+b+'</code></div>'
def fingerprint():
    bits=bin(int(tip['hash'],16))[2:].zfill(512)
    paths=['','']
    for i,b in enumerate(bits):
        x=i%32*20
        y=i//32*20
        paths[int(b)]+=f'M{x} {y}h16v16h-16Z'
    return '<svg class="print" viewBox="0 0 636 316" aria-hidden="true"><path fill="#232723" d="'+paths[0]+'"/><path fill="#ff803f" d="'+paths[1]+'"/></svg>'
def edition():
    T=tr
    wp=T('Whitepaper','技术白皮书')
    url=T('/whitepaper','/whitepaper-zh')
    other=T('/whitepaper-zh','/whitepaper')
    pdf=T('QBX-Whitepaper.pdf','QBX-Whitepaper-ZH.pdf')
    lang=T('en','zh-CN')
    pages=[]
    def add(key,tag,title,lead,body):
        pages.append((key,tag,title,lead,body))
    add('overview',T('Network','网络概览'),T('What QBX verifies','QBX 如何验证交易'),
        T('QBX is an experimental ledger for testing signed payments, block production and small programs under post-quantum signature rules. Its unit of account is QBX.','QBX 是一个实验性账本，用于在后量子签名规则下测试支付、出块和小型程序。原生记账单位为 QBX。'),
        part(T('One transaction, three copies','一笔交易，三份账本'),T('The wallet signs an ordered message. A node checks the signature, balance, sequence number and fee. A block producer selects pending actions. Each peer executes them in order and calculates the resulting state. A receipt can change if the selected branch changes.','钱包对有序消息签名。节点检查签名、余额、序号与手续费。出块者选取待处理操作，各节点依次执行并计算新状态。若节点改选其他分支，交易回执也可能改变。'))+
        table(T(['Component','Current responsibility'],['组件','当前职责']),[
         ['Core 0.7.0',T('Enforces ledger rules and tracks forks and balances.','执行账本规则，跟踪分支与余额。')],
         [T('Web gateway','网页网关'),T('Checks agreement across the three peers and restricts writes to the operator.','核对三个节点的状态，仅允许管理员写入。')],
         [T('Explorer','区块浏览器'),T('Publishes a limited snapshot of recent blocks and transaction IDs.','公布近期区块和交易标识符的有限快照。')],
         [T('Wallet and miner','钱包与矿工'),T('Sign locally or compute a single proof after confirmation.','确认后在本机签名或计算单个区块证明。')]])+
        part(T('Who can participate','参与方式'),T('Visitors can inspect blocks and check a public address. The hosted operator alone can submit signed test payments and publish blocks through the website. Running a downloaded Core kit creates a separate local ledger.','访客可查看区块和查询公开地址。托管网站仅允许管理员提交已签名测试付款与发布区块。下载并运行核心软件包会创建独立的本地账本。'))+
        note(T('Scope of this edition','本版范围'),T('QBX-devnet-v7 runs on one host. It is independent of Bitcoin. No mainnet allocation, exchange value or migration of these test balances is established.','QBX-devnet-v7 在一台主机上运行，独立于比特币。尚未确定主网分配、兑换价值或测试余额迁移规则。')))
    add('unit',T('Monetary rules','货币规则'),T('The Qit','最小单位 Qit'),
        T('One Qit is the smallest transferable amount of native QBX. The ledger counts whole Qit. The wallet places the decimal point eight digits from the right.','Qit 是原生 QBX 可转移的最小单位。账本以整数 Qit 记账，钱包从右向左数八位显示小数点。'),
        panel(T('Native denomination','原生单位'),'1 QBX = 100,000,000 Qit')+
        table(['QBX','Qit',T('Example','示例')],[['0.00000001','1',T('Smallest unit','最小单位')],['0.00000268','268',T('Fee in the payment example','付款示例的手续费')],['0.01','1,000,000',T('One hundredth of a coin','百分之一枚')],['50','5,000,000,000',T('Initial subsidy','初始区块补贴')]])+
        part(T('How issuance falls','发行量如何递减'),T('Genesis starts at zero. The first 210,000 blocks each issue 50 QBX. At height 210,001 the subsidy falls to 25 QBX. Each subsequent era halves it again, rounding down to a whole Qit. Fees move existing units to the producer.','创世区块的供应量为零。前 210,000 个区块每块发行 50 QBX。从高度 210,001 开始，补贴降至 25 QBX。此后每个周期减半并向下取整至 Qit。手续费把现有单位转给出块者。'))+
        part(T('Why issuance stops short of the cap','为何发行总量略低于上限'),T('The Standard test schedule has 33 paying eras. The last pays 1 Qit per block through height 6,930,000. Integer rounding leaves 2,310,000 Qit unissued below the 21 million QBX ceiling. The scheduled sum is 20,999,999.9769 QBX.','标准测试计划含 33 个补贴周期。最后一个周期每块补贴 1 Qit，至高度 6,930,000 结束。整数舍入使总量比 2,100 万 QBX 上限少 2,310,000 Qit，计划总发行量为 20,999,999.9769 QBX。'))+
        paragraph(T('Qit names the existing base unit. Older Core files call it an atom. This naming change leaves all historical balances and signatures intact.','Qit 是现有基础单位的新名称。旧版核心文件称其为 atom。这一命名不改变任何历史余额或签名。')))
    add('blocks',T('Consensus','共识'),T('How a block wins','如何选择区块'),
        T('A valid block commits to its parent, an ordered list of actions and a reward address. Proof of work determines which valid history a node prefers.','有效区块承诺其父区块、有序操作列表和奖励地址。节点按工作量证明选择有效历史。'),
        part(T('Build and check','构建与校验'),T('The producer forms a SHA3-256 Merkle tree over the transactions. The header includes its root and a trial nonce. The SHA3-512 block hash must start with the required number of zero bits. Each peer also checks the timestamp, transaction limits and state transitions. [3]','出块者基于交易构建 SHA3-256 默克尔树。区块头包含树根和试算随机数。SHA3-512 区块哈希的前导零位数必须达到要求。各节点还校验时间戳、交易上限和状态转换。[3]'))+
        table(T(['Standard profile','Rule'],['标准模式','规则']),[
        [T('Target interval','目标间隔'),T('600 seconds, with a 120-second future clock allowance','600 秒，允许比校验时钟最多快 120 秒')],
        [T('Block limits','区块限制'),T('32 transactions and 480 KiB of encoded data','最多 32 笔交易，编码数据不超过 480 KiB')],
        [T('Difficulty','难度'),T('12 initial bits, bounded between 10 and 16','初始 12 位，范围为 10 至 16 位')],
        [T('Adjustment','难度调整'),T('Every 16 blocks, using 15 elapsed intervals','每 16 个区块调整一次，计算 15 段时间间隔')]])+
        part(T('Branch selection','分支选择'),T('Each accepted block contributes 2 raised to its difficulty in bits. Nodes prefer the greatest cumulative work. On a tie they choose the lower hexadecimal tip hash. A later branch can displace an earlier payment, so a confirmation is provisional.','每个有效区块的工作量为 2 的难度位数次方。节点优先选择累计工作量最大的分支，若相同则选择末端哈希十六进制值较小者。后续分支可能替代先前付款记录，因此确认并非绝对最终。'))+
        note(T('Timing on the website','网站出块节奏'),T('The operator starts one block at a time. The web gateway enforces a ten-second pause. The 600-second target guides adjustment and does not schedule mining. The test difficulty is unsuitable for an open network.','管理员每次手动发起一个区块。网页网关要求至少间隔十秒。600 秒是调整难度的目标，并不触发自动挖矿。测试难度不适用于开放网络。')))
    add('payment',T('Payments','支付'),T('Following 1 QBX','追踪一笔 1 QBX 付款'),
        T('A payment is a request to change balances. The sender signs the network, action, public key, fee and account sequence number together.','付款是改变余额的请求。发送方将网络标识、操作、公钥、手续费和账户序号一并签名。'),
        part(T('01   Check the destination','01   检查收款地址'),T('Core 0.7 Standard addresses use the qbx7 prefix, a 64-digit hexadecimal identifier and an eight-digit hexadecimal checksum. The checksum catches input errors. Verify the intended recipient separately.','核心 0.7 标准地址由 qbx7 前缀、64 位十六进制标识和 8 位十六进制校验码组成。校验码有助于发现输入错误，收款人身份仍需另外核实。'))+
        part(T('02   Review the debit','02   核对扣款'),T('A payment costs 100 Qit plus 2 Qit for each byte of its compact action. The 1 QBX example has 84 action bytes. A different amount can change the byte count.','支付手续费为 100 Qit 加紧凑操作每字节 2 Qit。示例中 1 QBX 付款操作长 84 字节。金额变化可能改变字节数。'))+
        table(T(['Entry','Qit','QBX'],['项目','Qit','QBX']),[[T('Recipient receives','收款人收到'),'100,000,000','1.00000000'],[T('Producer fee','出块者手续费'),'268','0.00000268'],[T('Sender spends','发送人支出'),'100,000,268','1.00000268']])+
        part(T('03   Sign and follow the receipt','03   签名并跟踪回执'),T('The device signs locally. Core checks that the nonce equals the next number for the account and that the debit is affordable. A pending action needs a block. Inclusion advances the nonce. If a submission times out, check the transaction ID before trying again.','设备本地签名。核心检查序号是否为账户下一序号，并检查余额。待处理操作需要区块收录。收录后序号递增。若提交超时，重试前先查询交易标识。'))+
        paragraph(T('The website login controls submission. The separate wallet passphrase unlocks signing. Neither credential substitutes for the other.','网站登录用于控制提交权限，独立的钱包口令用于解锁签名。两种凭据不可互相替代。')))


    add('contracts',T('Programmability','可编程性'),T('Assets and VM1','资产与 VM1'),
        T('QBX pays the native fee. A token on this ledger can have its own issuer, supply and decimal precision. A token transfer can change who owns an asset without issuing any QBX.','QBX 支付原生手续费。账本中的代币可以有独立的发行人、供应量和小数精度。代币转账可以在不增发 QBX 的情况下改变资产归属。'),
        part(T('Fungible and unique assets','同质化与独特资产'),T('QBX-20 records quantities with up to eight decimal places. QBX-721 records unique serials with an issuer and a mint limit. An identifier distinguishes two assets even when their labels look alike. A seller can lock an asset in an offer until purchase or cancellation.','QBX-20 记录最多八位小数的数量。QBX-721 记录唯一序号、发行人和铸造数量上限。即使名称相似，标识符也可区分不同资产。卖方可在报价中锁定资产，直到成交或取消。'))+
        table(T(['VM1 constraint','Limit in Core 0.7'],['VM1 约束','核心 0.7 限制']),[
         [T('Encoded action','操作编码'),T('512 bytes','512 字节')],
         [T('Program length','程序长度'),T('1 to 64 instructions','1 至 64 条指令')],
         [T('Working memory','工作内存'),T('16 stack values and 8 storage slots','16 个栈值及 8 个存储槽')],
         [T('Control flow','控制流'),T('No jumps, nested calls or host calls','无跳转、嵌套调用或主机调用')]])+
        part(T('Cost and failure','成本与失败处理'),T('Creating a token, creating a collection or deploying a program adds 1,000 Qit to the base fee. A contract call adds 640 Qit. Peers reject an invalid transition. These limits bound execution but cannot establish that a program matches its intended business rules.','创建代币、创建集合或部署程序需在基础手续费上加收 1,000 Qit。合约调用加收 640 Qit。节点拒绝无效的状态转换。执行限制不能确保程序符合预期业务规则。'))+
        note(T('What the hosted interface permits','托管界面的权限范围'),T('The web wallet submits native payments. Studio prepares unsigned actions offline. The hosted gateway does not offer a public contract deployment service.','网页钱包提交原生付款。工作台离线准备未签名操作。托管网关未开放公共合约部署服务。')))
    actions={'pay':T('Payment','付款'),'token':T('Token creation','创建代币'),'deploy':T('Deployment','部署'),'transfer':T('Token transfer','代币转账'),'call':T('Contract call','合约调用')}
    def stamp(b):return dt.datetime.fromtimestamp(b['timestamp']/1000,dt.timezone.utc).strftime('%H:%M:%S')
    rows=[['#'+str(b['height']),stamp(b),len(b['transactions']),', '.join(actions[x['type']] for x in b['transactions']) or T('Empty block','空区块')] for b in reversed(rec['blocks'])]
    add('checkpoint',T('Recorded evidence','记录证据'),T('Block 4 and its history','区块 4 与此前记录'),
        T('At 12:06:56 UTC on 16 December 2026, the public snapshot and the Core summary agreed on height 4. All three peers reported the same tip. The blocks held six actions and cumulative issuance was 200 QBX.','2026 年 12 月 16 日 12:06:56 UTC，公开快照与核心摘要均显示高度为 4，三个节点报告同一末端哈希。四个区块共收录六项操作，累计发行 200 QBX。')+
        '',
        table(T(['Block','UTC','TX','Actions'],['区块','UTC','笔数','操作']),rows)+
        block(T('Block 4  /  SHA3-512','区块 4  /  SHA3-512'),tip['hash'])+
        ''.join(block(actions[x['type']]+'  /  TX ID',x['id']) for x in tip['transactions'])+
        paragraph(T('The first four blocks were initialization exercises. Their timestamps are one second apart. They do not measure throughput or predict the next block time. The separate 72-hour endurance trial was running at capture. No pass is claimed.','前四个区块用于初始化测试，时间戳相隔一秒。这些记录不能衡量吞吐量或预测下次出块时间。独立的 72 小时耐久测试在采集时仍在进行，本版未宣称通过。'))+
        note(T('Check the current tip','查看当前最新区块'),T('This dated record stays fixed. Compare it with the latest height and hash in the ','这份带日期的记录保持不变。最新高度与哈希见')+link('https://qbxchain.org'+url+'#live',T('live web edition','在线版'))+T('. The explorer displays up to 12 recent blocks.','。浏览器最多展示最近 12 个区块。')))
    add('security',T('Security model','安全模型'),T('What each layer protects','各层保护的对象'),
        T('QBX uses post-quantum signatures for transactions and a hybrid key exchange on its private peer links. Each mechanism addresses a different risk.','QBX 采用后量子交易签名，在私有节点连接上使用混合密钥交换。各机制应对的风险不同。'),
        part(T('Transaction authorization','交易授权'),T('ML-DSA-87 verifies that the signed payload corresponds to a particular public key. Binding the chain identifier and account nonce limits replay. A valid signature can still approve a mistaken destination or a malicious request. [1]','ML-DSA-87 验证已签名载荷是否与特定公钥匹配。绑定链标识和账户序号可限制重放。有效签名也可能批准错误地址或恶意请求。[1]'))+
        part(T('Private node links','私有节点连接'),T('The hybrid peer profile requires mutual TLS 1.3, registered certificate fingerprints and the X25519MLKEM768 group. ML-KEM establishes a shared secret. It serves a different purpose from a transaction signature. Browser HTTPS is a separate connection with its own negotiation. [2]','混合节点模式要求双向 TLS 1.3、已登记的证书指纹以及 X25519MLKEM768 组。ML-KEM 用于建立共享密钥，与交易签名用途不同。浏览器 HTTPS 是独立协商的另一条连接。[2]'))+
        part(T('Wallet storage','钱包存储'),T('The browser derives an encryption key with scrypt and encrypts the wallet using AES-GCM. Save the encrypted backup before clearing site data. Losing the file or its passphrase can make a wallet inaccessible. A compromised device can still mislead a signer.','浏览器通过 scrypt 派生加密密钥，并使用 AES-GCM 加密钱包。清除网站数据前应保存加密备份。丢失文件或口令可能导致钱包无法恢复。设备若遭入侵，签名者仍有可能被误导。'))+
        part(T('Shared infrastructure','共享基础设施'),T('The gateway checks three peer reports before permitting a write. One host still controls all three. A host failure can halt the network, and a compromised host can misrepresent the view shown to visitors.','网关在允许写入前核对三个节点的报告。它们仍受同一主机控制。主机故障会使网络停摆，若主机遭入侵，访客看到的状态也可能失真。'))+
        note(T('Assurance boundary','保证范围'),T('The cited standards describe algorithms. They do not certify the QBX software, hosting or wallet. This test release has no independent end-to-end security assurance.','引用标准描述的是算法，不能为 QBX 软件、托管环境或钱包提供认证。本测试版本尚无独立端到端安全保证。')))
    add('quantum',T('Long-term risks','长期风险'),T('Preparing for change','为密码技术变化做准备'),
        T('A system can remain exposed even when its signature algorithm resists known quantum methods. Key exchange, backups, implementations and the economics of block production change on different timelines.','即使签名算法能够抵御已知量子方法，系统仍可能面临风险。密钥交换、备份、实现与出块经济性各自的演变速度不同。'),
        part(T('Recorded traffic','已保存的通信流量'),T('Information sent today may remain sensitive for years. Hybrid peer exchange is intended to limit future exposure if one component weakens. Public ledger entries are deliberately visible. Encrypting links cannot make those entries confidential.','今天发送的信息可能多年后仍然敏感。混合节点密钥交换旨在某一组件变弱时限制未来风险。公开账本条目本来就可以查看，链路加密不能使其保密。'))+
        part(T('Changes in computing power','计算能力变化'),T('Specialized hardware or future quantum capability could shift the cost of producing blocks. Signature strength does not set the price of reorganizing a chain. A public deployment would need measurements of work concentration, network delays and recovery after competing histories.','专用硬件或未来量子能力可能改变出块成本。签名强度并不决定链重组的代价。公开部署前应评估算力集中、网络延迟和分支竞争后的恢复能力。'))+
        part(T('If a primitive loses confidence','当某个密码组件失去信任'),T('A proposed migration begins with a public inventory of affected keys, networks and versions. Independently validate the replacement, test historical replay, rehearse a switch at a stated height and publish rules for users who cannot migrate in time. [4]','建议的迁移首先公开受影响密钥、网络和版本的清单。独立验证替代方案，测试历史重放，在指定高度演练切换，并公布无法及时迁移用户的处理规则。[4]'))+
        note(T('Decision still open','待定事项'),T('No automatic algorithm switch is active. A migration would need a separate specification, independent review, a recovery exercise and an explicit activation decision.','当前没有自动算法切换机制。迁移需要单独规范、独立审查、恢复演练及明确的激活决定。')))
    add('ai',T('Future risk scenarios','未来风险情景'),T('AI and superintelligence','人工智能与超级智能'),
        T('The following scenarios separate observed risks from hypothetical capabilities. They are planning assumptions. No date or probability is assigned to superintelligence. [5, 6]','以下情景区分现有风险与假设能力，用作规划前提。本文件不为超级智能设定出现日期或概率。[5, 6]'),
        part(T('Today   •   Synthetic instructions','当下   •   伪造指令'),T('A convincing voice or video can ask a signer to approve an urgent transfer. Correct cryptography would faithfully authorize a bad decision. Confirm the recipient, amount and network through an independent channel before signing.','逼真的合成语音或视频可能诱导签名者紧急转账。密码机制会如实执行已经授权的错误决定。签名前应通过独立渠道核实收款人、金额和网络。'))+
        part(T('More autonomous systems   •   Shared mistakes','更自主的系统   •   共同错误'),T('Several agents using the same model or data source may agree on an incorrect update. Their agreement adds little independence. A proposed release policy requires separate reviewers, reproducible builds and human authorization before deployment.','使用同一模型或数据源的多个智能体可能共同认可错误更新。这种一致性不代表独立审查。建议发布政策要求独立复核、可复现构建和部署前人工授权。'))+
        part(T('Superintelligence   •   Failure of oversight','超级智能   •   监督失效'),T('Assume a future system can influence operators, suppliers and monitors at the same time. A website and its alerts might agree while both are wrong. Independent offline checkpoints and separately controlled signing devices could reduce dependence on a single source.','假设未来系统能同时影响运营者、供应商和监控服务。网站与告警可能一致却都不正确。独立离线检查点和分开控制的签名设备可降低对单一来源的依赖。'))+
        note(T('Beyond the modeled scenarios','超出模型的情景'),T('If even trusted observers or the underlying mathematics become unreliable, this design gives no guarantee. The proposed response is to suspend new submissions, preserve independent records and resume only after the history and replacement rules can be checked.','若可信观察者或数学基础也不再可靠，本设计无法提供保证。建议暂停新提交、保留多方独立记录，在历史与替代规则可验证后再恢复。')))


    add('roadmap',T('Engineering priorities','工程优先项'),T('A stronger deployment','更强的部署方案'),
        T('The largest current dependency is shared control of a single machine. Improvements should be evaluated by the evidence they produce. These proposals require further implementation and review.','目前最大的依赖是同一台机器上的集中控制。应根据可验证证据评估改进。以下建议仍需实现和审核。'),
        table(T(['Proposed change','Evidence required before adoption'],['改进建议','采用前所需证据']),[
         [T('Independent peers','独立节点'),T('Run nodes on separately administered hosts. Publish agreement records during host loss and recovery.','在独立管理的主机上运行节点。公布主机故障与恢复期间的一致性记录。')],
         [T('Separate approval','独立授权'),T('Require multiple independent approvals for sensitive upgrades. Exercise the loss of one approver and document recovery.','敏感升级需要多个独立批准。演练一名审批人失联并记录恢复流程。')],
         [T('Signing isolation','签名隔离'),T('Prototype a device that displays and signs the exact recipient, amount, fee and chain without trusting the web page.','原型设备应能独立显示并签署准确的收款地址、金额、手续费与链标识。')],
         [T('Release integrity','发布完整性'),T('Compare reproducible builds, sign release manifests, audit dependencies and verify rollback from a clean backup. [7]','比对可复现构建、签署发布清单、审查依赖并验证从干净备份回退的过程。[7]')],
         [T('Independent review','独立审查'),T('Obtain external reviews of consensus, wallet recovery, VM1 and key rotation. Publish findings and repeat tests after fixes.','对共识、钱包恢复、VM1 与密钥轮换开展外部评估。公布结果，修复后复测。')]])+
        part(T('When peers disagree','节点发生分歧时'),T('The web gateway requires agreement to accept a write. Operators should preserve the differing tips, compare them against separately retained checkpoints and replay from a trusted copy before resuming. Never infer consensus from the website alone.','网页网关要求节点一致才接受写入。若有分歧，应保存不同末端记录，与独立保留的检查点比对，从可信副本重放后再恢复。不能仅凭网页判断共识。'))+
        note(T('Public launch remains undecided','公开上线尚未决定'),T('A public network would need its own genesis, chain identifier, economic review, upgrade governance and explicit activation decision. This edition sets no launch date.','公开网络需要独立的创世区块、链标识、经济评估、升级治理和明确激活决定。本版未设定上线日期。')))
    refs=[
     ('FIPS 204','Module-Lattice-Based Digital Signature Standard','https://doi.org/10.6028/NIST.FIPS.204'),
     ('FIPS 203','Module-Lattice-Based Key-Encapsulation Mechanism Standard','https://doi.org/10.6028/NIST.FIPS.203'),
     ('FIPS 202','SHA-3 Standard','https://doi.org/10.6028/NIST.FIPS.202'),
     ('CSWP 39','Considerations for Achieving Crypto Agility, Update 1','https://doi.org/10.6028/NIST.CSWP.39-upd1'),
     ('AI 600-1','Generative Artificial Intelligence Profile','https://doi.org/10.6028/NIST.AI.600-1'),
     ('IASR 2026','International AI Safety Report 2026, §2.2.2','https://internationalaisafetyreport.org/sites/default/files/2026-02/international-ai-safety-report-2026_1.pdf#page=76'),
     ('SP 800-218','Secure Software Development Framework, Version 1.1','https://doi.org/10.6028/NIST.SP.800-218')]
    add('sources',T('Verification','验证'),T('How to check this paper','如何核实本白皮书'),
        T('The source for this edition is the QBX Core 0.7.0 Standard test kit and a dated public snapshot. The external references explain standards and risk models. They do not endorse QBX.','本版依据 QBX 核心 0.7.0 标准测试软件包及带时间戳的公开快照。外部参考资料用于解释标准与风险模型，不构成对 QBX 的认可。'),
        part(T('Inspect the running network','查看运行中的网络'),link('https://explorer.qbxchain.org/',T('Block explorer','区块浏览器'))+'   /   '+link('https://explorer.qbxchain.org/chain.json',T('Public JSON snapshot','公开 JSON 快照'))+'   /   '+link('https://docs.qbxchain.org/',T('Downloads','下载'))+'<br>'+T('Check the capture time, the three node heights and their full hashes. Compare the newest block with the reported tip. A matching snapshot shows internal agreement only.','检查采集时间、三个节点的高度与完整哈希。将最新区块与报告的末端比对。快照匹配只代表内部一致性。'))+
        block('QBX-Core-0.7.0.zip   /   SHA-256','8d1e600dd600139fe2dda704bf05bd5cda339dd8ae382fc5f19723a5bced623a')+
        paragraph(T('Compare the kit digest against a separately trusted copy. Inspect protocol.mjs for issuance and block checks, vm.mjs for fees and program limits, and ledger.mjs for state changes. A full history check requires a complete export and an independent checkpoint.','请与独立可信副本比对软件包摘要。发行与区块校验见 protocol.mjs，手续费与程序限制见 vm.mjs，状态变化见 ledger.mjs。完整历史验证需要完整导出与独立检查点。'))+
        '<h3>'+T('Standards and further reading','标准与延伸阅读')+'</h3><div class="refs">'+''.join('<div><small>['+str(i)+'] '+r[0]+'</small>'+link(r[2],r[1])+'</div>' for i,r in enumerate(refs,1))+'</div>'+
        paragraph(T('Edition 01   /   16 December 2026   /   QBX-devnet-v7','第 01 版   /   2026 年 12 月 16 日   /   QBX-devnet-v7')))
    top='<a class="brand" href="https://qbxchain.org/'+T('','?lang=zh-CN')+'"><img alt="" src="favicon.svg"> QBX</a>'
    toc=''.join('<a href="#'+key+'"><b>%02d</b> '%n+tag+'</a>' for n,(key,tag,*_) in enumerate(pages,2))
    foot=lambda n:'<footer><a href="https://qbxchain.org'+url+'">qbxchain.org'+url+'</a><span>QBX-devnet-v7</span><b>%02d / 12</b></footer>'%n
    cover='<article id="start" class="cover"><header>'+top+'<small>CORE 0.7.0 &nbsp; / &nbsp; '+T('TESTNET','测试网')+'</small></header><main><small>'+T('Technical whitepaper','技术白皮书')+' &nbsp; / &nbsp; 01</small><h1>Quantum<br><em>Bitcoin</em></h1><p>'+T('A private test network for post-quantum signatures, native payments and bounded contracts.','用于验证后量子签名、原生支付与受限合约的私有测试网络。')+'</p>'+fingerprint()+'<div class="legend">'+T('Block 4   /   Each orange square is a 1 in the 512-bit hash.','区块 4   /   每个橙色方格代表 512 位哈希中的一个二进制 1。')+'</div><div class="covergrid"><div><small>'+T('Edition date','发布日期')+'</small><b>2026-12-16</b></div><div><small>'+T('Base unit','最小单位')+'</small><b>1 Qit = 10<sup>−8</sup> QBX</b></div></div></main>'+foot(1)+'</article>'
    live='<div id="live" class="live"><div><small>'+T('Latest block','最新区块')+'</small><a id="latest" href="https://explorer.qbxchain.org/">'+T('Open explorer','打开区块浏览器')+'</a></div><div><code id="livehash"></code><p id="fresh" role="status">'+T('Checking the three peers…','正在核对三个节点…')+'</p></div></div>'
    calc='<div class="calculator"><label>QBX<input id="coins" value="1" autocomplete="off" inputmode="decimal" maxlength="17"></label><label>Qit<input id="qit" inputmode="numeric" autocomplete="off" maxlength="16" value="100000000"></label><span id="convertError" role="status"></span></div>'
    chapters=''.join('<article id="'+key+'"><header>'+top+'<small>%02d &nbsp;/&nbsp; '%n+tag+'</small></header><main><h2>'+title+'</h2><p class="lead">'+lead+'</p>'+body+(calc if key=='unit' else '')+'</main>'+foot(n)+'</article>' for n,(key,tag,title,lead,body) in enumerate(pages,2))
    filename=url.strip('/')+'.html'
    rule=digest(out/'paper.css')
    script=digest(out/'paper.js')
    header='<nav>'+top+'<a id="switch" href="'+other+'">'+T('简体中文','English')+'</a><a class="download" href="/'+pdf+'" download>'+T('Download PDF','下载 PDF')+' ↓</a></nav>'
    document='<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>QBX · '+wp+' · Core 0.7.0</title><link rel="icon" href="favicon.svg"><link rel="stylesheet" href="paper.css" integrity="'+rule+'"><script src="paper.js" integrity="'+script+'" defer></script></head><body>'+header+'<div class="book">'+live+cover+'<details><summary>'+T('Contents','目录')+'</summary><div>'+toc+'</div></details>'+chapters+'</div></body></html>'
    (out/filename).write_text(document,encoding='utf-8')
for name in ['paper.css','paper.js']:shutil.copyfile(HERE/name,out/name)
for cn in [False,True]:edition()
