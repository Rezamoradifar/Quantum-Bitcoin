"""Generate read-only developer downloads from both validated Core kits."""
from pathlib import Path
import hashlib
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
folder = root / 'public'
sources = {'openapi.json': 'QBX-OpenAPI.json', 'NETWORK-RULES.md': 'QBX-Network-Rules.txt'}
for version in ('6','7'):
    path = folder / ('QBX-Core-0.' + version + '.0.zip')
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest + '  ' + path.name != path.with_suffix('.sha256').read_text().strip():
        raise ValueError('Rebuild Core ' + version)
    with ZipFile(path) as kit:
        for name in sources:
            if kit.read(path.stem + '/' + name) != (root / 'lab' / name).read_bytes():
                raise ValueError('Stale Core guide in ' + path.name)
for name, target in sources.items():
    data = (root / 'lab' / name).read_bytes()
    if target.endswith('.txt'):
        model = (root / "review/LAUNCH-CANDIDATE.md").read_text()
        report = model + "\n---\n\n" + data.decode("utf-8-sig")
        data = report.encode("utf-8-sig")
    (folder / target).write_bytes(data)
    print(target)
