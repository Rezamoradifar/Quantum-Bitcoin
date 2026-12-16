"""Create a directly executable private ZIP from both tested packages."""
from pathlib import Path
import hashlib
import zipfile

src = Path(__file__).resolve().parent
public = src.parent / "public"
target = public / "QBX-Server.zip"
files = {name:(src / "server" / name).read_bytes() for name in ("__main__.py", "README.md")}
for stem in ("QBX-Core-0.6.0", "QBX-Node-0.5.0"):
    artifact = public / (stem + ".zip")
    if hashlib.sha256(artifact.read_bytes()).hexdigest() != artifact.with_suffix(".sha256").read_text().split()[0]:
        raise RuntimeError("Unexpected checksum for " + stem)
    with zipfile.ZipFile(artifact) as package:
        for name in package.namelist():
            if (not name.startswith(stem + "/") or ".." in name.split("/") or name in files
                    or name.endswith((".key", ".sqlite", ".pem", ".qwallet", ".env"))):
                raise ValueError(name)
            files[name] = package.read(name)
files["SHA256SUMS"] = "".join(hashlib.sha256(data).hexdigest()+"  "+name+"\n"
    for name,data in sorted(files.items())).encode()
with zipfile.ZipFile(target,"w") as archive:
    for name,data in sorted(files.items()):
        member=zipfile.ZipInfo(name,(2026,12,14,0,0,0))
        member.external_attr=0o100644 << 16
        archive.writestr(member,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
checksum=hashlib.sha256(target.read_bytes()).hexdigest()+"  "+target.name+"\n"
target.with_suffix(".sha256").write_text(checksum)
print(checksum)
