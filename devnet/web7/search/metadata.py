"""Public views and same-host sitemaps. Do not include owner, API or account data."""
from pathlib import Path
import html,json,re,sys
from xml.etree import ElementTree as ET
dst=Path(sys.argv[1])
root='qbxchain.org'
site='https://qbxchain.org/'
hosts={
root:(
('Quantum Bitcoin (QBX) | Post-quantum signature testnet','Explore the QBX blockchain testnet. Read the whitepaper, follow test blocks, check a balance and see how ML-DSA-87 signatures and Qit units work.'),
('量子比特币 QBX | 后量子签名区块链测试网','阅读 QBX 技术白皮书，查看测试区块与账户余额，了解 ML-DSA-87 后量子签名和 Qit 最小单位。测试币没有货币价值。')),
'docs.qbxchain.org':(
('QBX Core 0.7 documentation and downloads','Download the QBX Core 0.7 test kit and whitepaper. Read the transaction rules, VM1 limits, Qit conversion guide and security assumptions.'),
('QBX 核心 0.7 文档与下载','下载 QBX 核心测试软件与技术白皮书。查看交易规则、VM1 合约限制、Qit 换算说明与安全模型。')),
'qbx.network':(
('QBX network status | Node agreement and endurance trial','Follow the QBX testnet block height, peer agreement, pending transactions and the separate 72-hour endurance trial on three nodes sharing a host.'),
('QBX 网络状态 | 节点一致性与耐久测试','查看同一主机上三个 QBX 测试节点的区块高度、一致性、待处理交易以及单独运行的 72 小时耐久测试。')),
'wallet.qbxchain.org':(
('QBX wallet explorer | Check a testnet balance','Look up a public qbx7 test address and view its confirmed balance in QBX and Qit. The public wallet is read-only. Test units have no monetary value.'),
('QBX 钱包查询 | 测试网地址余额','查询 qbx7 测试地址的已确认余额，查看 QBX 和 Qit 单位。公开页面仅供查询，测试币没有货币价值。')),
'mine.qbxchain.org':(
('QBX mining | Testnet difficulty and block rewards','Track SHA3-512 proof of work difficulty, test block rewards and pending transactions on the private QBX testnet. Only the operator can publish blocks.'),
('QBX 挖矿 | 测试网难度与区块奖励','查看 QBX 私有测试网的 SHA3-512 工作量证明难度、区块奖励和待处理交易。仅管理员可以出块。')),
'explorer.qbxchain.org':(
('QBX block explorer | Recent blocks and transactions','Search recent Quantum Bitcoin testnet blocks by height, hash or transaction ID. Check block timestamps, action types and the tip shared by three peers.'),
('QBX 区块浏览器 | 最新区块与交易','按高度、哈希或交易标识查询 QBX 测试网近期区块，查看区块时间、操作类型以及三个节点的共同链头。')),
'testnet.qbxchain.org':(
('QBX testnet | Core 0.7 status and trial progress','Inspect the QBX-devnet-v7 checkpoint, peer connectivity and progress of the timed test. All three nodes run on one host. No real funds are used.'),
('QBX 测试网 | 核心 0.7 状态与测试进度','查看 QBX-devnet-v7 检查点、节点连接以及定时测试的进度。三个节点运行在同一主机，不使用真实资金。'))}
paper=(('Quantum Bitcoin (QBX) whitepaper | Core 0.7','Read or download the QBX whitepaper. Explore Qit, issuance, transaction fees, post-quantum signatures, AI risks and the current testnet block.'),
('量子比特币 QBX 技术白皮书 | 核心 0.7','阅读或下载中文技术白皮书，了解 Qit、发行规则、手续费、后量子签名、人工智能风险与当前测试网区块。'))
locales=['en','zh-CN']
esc=html.escape
def tagged(source,titles,urls,i,article=False):
    lang=locales[i]
    title,description=titles[i]
    url=urls[i]
    source=re.sub('<title>.*?</title>|<meta name="(?:robots|description)"[^>]*>','',source,flags=re.S)
    source=re.sub('<html lang="[^"]+"','<html lang="'+lang+'"',source)
    image=site+'qbx-preview.jpg'
    data={'@context':'https://schema.org','@type':'TechArticle' if article else 'WebPage','url':url,'name':title,'description':description,'inLanguage':lang,'image':image,'isPartOf':{'@type':'WebSite','url':site,'name':'Quantum Bitcoin','alternateName':'QBX'}}
    if article:
        data.update(headline=title,datePublished='2026-12-16',encoding={'@type':'MediaObject','contentUrl':site+('QBX-Whitepaper-ZH.pdf' if i else 'QBX-Whitepaper.pdf'),'encodingFormat':'application/pdf'})
    head=['<title>'+esc(title)+'</title>','<meta name="description" content="'+esc(description)+'">','<meta name="robots" content="index,follow,max-image-preview:large">','<link rel="canonical" href="'+esc(url)+'">']
    for code,href in zip([*locales,'x-default'],[*urls,urls[0]]):
        head.append('<link rel="alternate" hreflang="'+code+'" href="'+esc(href)+'">')
    for k,v in {'og:title':title,'og:site_name':'Quantum Bitcoin','og:url':url,'og:type':'article' if article else 'website','og:description':description,'og:image':image,'og:image:width':'1200','og:image:height':'630','og:image:alt':'QBX · Quantum Bitcoin Testnet','og:locale':['en_US','zh_CN'][i],'twitter:card':'summary_large_image','twitter:title':title,'twitter:description':description,'twitter:image':image}.items():
        head.append('<meta '+('name' if k.startswith('twitter:') else 'property')+'="'+k+'" content="'+esc(v)+'">')
    if url==site:
        data={'@context':'https://schema.org','@graph':[data.pop('isPartOf'),data]}
    head.append('<script type="application/ld+json">'+json.dumps(data,ensure_ascii=False,separators=(',',':'))+'</script>')
    return source.replace('</head>','\n'.join(head)+'\n</head>')
def portal(body,host,i):
    test=host.startswith('testnet.')
    labels=dict(re.findall(r"(\w+):'([^']*)'",body.split('const zh = {')[1].split('};')[0])) if i else {}
    labels['hero']=(['QBX testnet','QBX 测试网'] if test else ['QBX explorer','QBX 浏览器'])[i]
    labels['intro']=(['Check the private testnet and trial progress. Three nodes share one host. Test units have no monetary value.','查看私有测试网与耐久测试进度。三个节点共用一台主机，测试币没有货币价值。'] if test else ['Search recent test blocks and transaction IDs. Three nodes share one host. Test units have no monetary value.','搜索近期测试区块与交易标识。三个节点共用一台主机，测试币没有货币价值。'])[i]
    def field(m):
        k=m[2];val=labels.get(k)
        a=m[1].replace('data-i=', 'data-static=') if k in ['hero','intro'] else m[1]
        return a+(esc(val) if val else m[3])
    body=re.sub(r'(<[^<>]*data-i="(\w+)"[^<>]*>)([^<]*)',field,body)
    if i:
        body=body.replace('href="https://qbxchain.org/whitepaper"','href="https://qbxchain.org/whitepaper-zh"').replace('href="https://qbxchain.org/QBX-Whitepaper.pdf"','href="https://qbxchain.org/QBX-Whitepaper-ZH.pdf"')
        body=body.replace('<span>简体中文</span>', '<span>English</span>')
    return body
def produce(host,info):
    base='https://'+host+'/'
    urls=[base,base+'?lang=zh-CN']
    for i,tag in enumerate(['en','zh']):
        dest=dst/(host+'-'+tag+'.html')
        page=portal((dst/'portal.html').read_text(),host,i) if host.startswith(('explorer.','testnet.')) else dest.read_text()
        dest.write_text(tagged(page,info,urls,i))
    if host==root:
        papers=[site+'whitepaper',site+'whitepaper-zh']
        for i,k in enumerate(['whitepaper','whitepaper-zh']):
            f=dst/(k+'.html')
            f.write_text(tagged(f.read_text(),paper,papers,i,True))
        urls+=[*papers,site+'QBX-Whitepaper.pdf',site+'QBX-Whitepaper-ZH.pdf']
    xml=ET.Element('urlset',xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
    for u in urls:
        ET.SubElement(ET.SubElement(xml,'url'),'loc').text=u
    ET.ElementTree(xml).write(dst/(host+'-sitemap.xml'),encoding='utf-8',xml_declaration=True)
    (dst/(host+'-robots.txt')).write_text('User-agent: *\nAllow: /\nDisallow: /owner\nDisallow: /api/\n\nSitemap: '+base+'sitemap.xml\n')
for h,info in hosts.items():produce(h,info)
owner=dst/'index.html'
owner.write_text(owner.read_text().replace('</head>','<meta name="robots" content="noindex,nofollow"></head>'))
