"""Check the rendered QBX pages before publishing. Run after building the PDFs."""
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(sys.argv[1] if len(sys.argv) > 1 else 'dist/web7')
primary = 'qbxchain.org'
hosts = {primary, 'qbx.network'} | {
    f'{prefix}.{primary}' for prefix in ('wallet', 'mine', 'docs', 'testnet', 'explorer')
}
pages = set()
titles = set()


def check_page(file, url, lang):
    data = (root / file).read_text(encoding='utf-8')
    assert '<h1' in data and f'<html lang="{lang}"' in data, file
    assert 'name="robots" content="index,follow' in data and 'noindex' not in data, file
    assert re.findall(r'<link rel="canonical" href="([^"]+)"', data) == [url], file
    assert set(re.findall(r'hreflang="([^"]+)"', data)) == {'en', 'zh-CN', 'x-default'}, file
    title, = re.findall(r'<title>(.*?)</title>', data)
    assert title and title not in titles, file
    titles.add(title)
    structured, = re.findall(r'<script type="application/ld\+json">(.+?)</script>', data)
    obj = json.loads(structured)
    entry, = [e for e in obj.get('@graph', [obj]) if e['@type'] in ('WebPage', 'TechArticle')]
    assert entry['url'] == url and entry['inLanguage'] == lang, file
    assert entry['image'] == 'https://qbxchain.org/qbx-preview.jpg', file


for host in sorted(hosts):
    base = f'https://{host}/'
    rules = (root / f'{host}-robots.txt').read_text(encoding='utf-8').splitlines()
    assert f'Sitemap: {base}sitemap.xml' in rules, host
    assert 'Disallow: /owner' in rules and 'Disallow: /api/' in rules, host
    expected = set()
    for lang, suffix, query in [('en', 'en', ''), ('zh-CN', 'zh', '?lang=zh-CN')]:
        check_page(f'{host}-{suffix}.html', base + query, lang)
        expected.add(base + query)
        if host == primary:
            paper = 'whitepaper' + ('-zh' if suffix == 'zh' else '')
            pdf = 'QBX-Whitepaper' + ('-ZH' if suffix == 'zh' else '') + '.pdf'
            check_page(paper + '.html', base + paper, lang)
            with (root / pdf).open('rb') as f:
                assert f.read(5) == b'%PDF-', pdf
            expected.update([base + paper, base + pdf])
    doc = ET.parse(root / f'{host}-sitemap.xml')
    ns = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}
    assert sorted(e.text for e in doc.findall('s:url/s:loc', ns)) == sorted(expected), host
    pages.update(expected)

assert 'noindex,nofollow' in (root / 'index.html').read_text(encoding='utf-8')
assert (root / 'qbx-preview.jpg').read_bytes().startswith(b'\xff\xd8\xff')
assert len(pages) == 18
print(f'Validated {len(pages)} URLs on {len(hosts)} hosts.')
