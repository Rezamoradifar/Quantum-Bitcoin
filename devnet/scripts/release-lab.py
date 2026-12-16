"""Assemble runnable private source. Only include selected project files, never local runtime state."""
from pathlib import Path
import hashlib, json, zipfile

root=Path(__file__).resolve().parents[1]
def sha(b):
    return hashlib.sha256(b).hexdigest()
dest=root/"public/QBX-Lab.zip"
files={"__main__.py":(root/"scripts/lab/__main__.py").read_bytes(),
       "qbx_bundle.py":(root/"scripts/server/__main__.py").read_bytes(),
       "README.md":(root/"scripts/lab/README.md").read_bytes()}
allowed=json.loads((root/"scripts/lab/files.json").read_text())
for name in allowed:
    path=root/name
    if (path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(root) or
        any(p.startswith(".") for p in name.split("/")) or
        path.suffix in (".key",".pem",".env",".qwallet",".der",".sqlite",".sock") or
        name in ("public/QBX-Lab.zip","public/QBX-Lab.sha256")):
        raise ValueError(name)
    files["source/"+name]=path.read_bytes()
for stem in ["QBX-Core-0.6.0","QBX-Core-0.7.0","QBX-Node-0.5.0","QBX-Miner-0.5.0","QBX-Server"]:
    base="source/public/"+stem
    if files[base+".sha256"].decode().strip()!=sha(files[base+".zip"])+"  "+stem+".zip":
        raise RuntimeError("Rebuild "+stem)
files["SHA256SUMS"]="".join(sha(b)+"  "+name+"\n" for name,b in sorted(files.items())).encode()
with zipfile.ZipFile(dest,"w") as archive:
    for name,b in sorted(files.items()):
        member=zipfile.ZipInfo(name,(2026,12,16,0,0,0))
        member.external_attr=0o100644<<16
        archive.writestr(member,b,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
checksum=sha(dest.read_bytes())+"  "+dest.name+"\n"
dest.with_suffix(".sha256").write_text(checksum)
print(len(files),"files",dest.stat().st_size,"bytes",checksum)
