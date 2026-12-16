"""Reproducible CLI-only source bundle. No runtime files are collected."""
from pathlib import Path
import hashlib
import zipfile

root = Path(__file__).resolve().parents[1]
release = root / "public/QBX-Miner-0.5.0.zip"
with zipfile.ZipFile(release, "w") as archive:
    for source, name in [
        ("qbx.py", "qbx.py"),
        ("test_qbx.py", "test_qbx.py"),
        ("MINING.md", "README.md"),
    ]:
        entry = zipfile.ZipInfo(release.stem + "/" + name)
        entry.external_attr = 0o100644 << 16
        entry.create_system = 3
        archive.writestr(entry, (root / "node" / source).read_bytes(),
                         compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
digest = hashlib.sha256(release.read_bytes()).hexdigest()
release.with_suffix(".sha256").write_text(f"{digest}  {release.name}\n")
print(release.name, digest)
