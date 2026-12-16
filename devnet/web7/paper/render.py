"""Render the dated editions offline. The live indicator is web-only."""
from pathlib import Path
import mimetypes
import os
import sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1] if len(sys.argv) > 1 else 'dist/web7').resolve()
assets = {'whitepaper.html', 'whitepaper-zh.html', 'paper.css', 'favicon.svg',
          'manrope.woff2', 'dm-mono.woff2'}


def local(route):
    url = urlparse(route.request.url)
    name = url.path.removeprefix('/')
    if url.hostname != 'qbxchain.org' or name not in assets:
        return route.abort()
    route.fulfill(path=root / name, content_type=mimetypes.guess_type(name)[0])


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    for lang in ('', '-zh'):
        page = browser.new_page(java_script_enabled=False)
        page.route('**/*', local)
        page.emulate_media(media='print')
        page.goto('https://qbxchain.org/whitepaper' + lang + '.html')
        page.evaluate('document.fonts.ready')
        pages = page.locator('article')
        if pages.count() != 12 or pages.evaluate_all(
            'aa => aa.some(a => a.scrollHeight > a.clientHeight + 1)'
        ):
            raise RuntimeError('Check page count, font installation and print overflow')
        file = root / ('QBX-Whitepaper' + lang.upper() + '.pdf')
        page.pdf(path=file, print_background=True, prefer_css_page_size=True,
                 outline=True, tagged=True)
        page.close()
        print(file.name, file.stat().st_size)
    browser.close()
