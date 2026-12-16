"""Render the existing website branding to a 1200 x 630 link preview."""
import os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
dst=Path(sys.argv[1]).resolve()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    p=browser.new_page(viewport={'width':1200,'height':630})
    p.goto((dst/'index.html').as_uri())
    p.set_content('''<!doctype html><meta charset="utf-8"><style>
    @font-face{font-family:Signal;src:url(qbx-signal.woff)}
    @font-face{font-family:DM;src:url(dm-mono.woff2)}
    *{box-sizing:border-box}
    body{margin:0;background:#090a09;color:#f7f6f3;padding:56px 66px;font:25px DM,monospace}
    div{display:flex;align-items:center;gap:14px}
    div img{width:63px}b{font:40px Signal,sans-serif}
    main{position:relative;z-index:1}
    .coin{position:absolute;right:-99px;top:69px;width:782px;mask-image:radial-gradient(ellipse 66% 64%,#000 55%,transparent 93%)}
    h1{font:102px/1.05 Signal,sans-serif;letter-spacing:-.04em;margin:93px 0 25px}
    span{color:#ff782f}section{font-size:22px;letter-spacing:.04em;color:#95e4bf}
    footer{position:absolute;bottom:40px;left:67px;right:67px;border-top:1px solid #444a42;padding:19px 0 0;display:flex;justify-content:space-between;font-size:19px;color:#c3c4c0}
    </style><img class="coin" src="qbx-medallion.webp"><main><div><img src="favicon.svg"><b>QBX</b></div>
    <h1>QUANTUM<br><span>BITCOIN</span></h1><section>POST-QUANTUM SIGNATURES</section></main>
    <footer><span>qbxchain.org</span>CORE 0.7 &nbsp; / &nbsp; PRIVATE TESTNET</footer>''')
    p.evaluate('document.fonts.ready')
    assert p.evaluate('[...document.images].every(x=>x.naturalWidth>0)')
    p.screenshot(path=dst/'qbx-preview.jpg',type='jpeg',quality=91)
    browser.close()
