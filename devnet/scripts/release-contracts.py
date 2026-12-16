"""Assemble the private Core 0.7 sandbox and generate the exact Studio draft page."""
from pathlib import Path
import tempfile
import hashlib
import re
import sys
import zipfile
import subprocess

root=Path(__file__).resolve().parents[1]
src=root/"lab"
out=root/"public"/"QBX-Core-0.7.0.zip"
files = [
    "rollout.py", "wallet-pay.mjs", "test/wallet-pay.test.mjs",
    "vm-editor.mjs", "VM-EDITOR.md", "test/vm-editor.test.mjs",
    "upgrade.py", "UPGRADE.md", "PERFORMANCE.md", "test/performance.test.mjs",
    "openapi.json", "examples/read-core.mjs", "test/api-spec.test.mjs",
    "NETWORK-RULES.md", "network-rules.mjs", "test/network-rules.test.mjs",
    "asset-kit.mjs", "ASSET-KIT.md", "test/asset-kit.test.mjs",
    "contract-kit.mjs", "CONTRACT-KIT.md", "test/contract-kit.test.mjs",
    "test/portfolio-ui.test.mjs",
    "monitor.mjs", "MONITOR.md", "test/monitor.test.mjs",
    "portfolio.mjs", "PORTFOLIO.md", "test/portfolio.test.mjs",
    "VELOCITY.md", "test/velocity.test.mjs",
    "qbx-observer.mjs", "OBSERVATIONS.md", "test/observer.test.mjs",
    "RAPID.md", "test/rapid.test.mjs",
    "TRANSPORT.md", "test/transport.test.mjs",
    "CAPACITY.md", "test/capacity.test.mjs",
    "api.mjs", "client.mjs", "dashboard.html", "API.md", "test/api.test.mjs",
    "fleet.mjs", "FLEET.md", "test/fleet.test.mjs",
    "release-check.mjs", "RELEASE.md", "test/release-check.test.mjs",
    "readiness.mjs", "test/readiness.test.mjs",
    "qbx6.mjs", "qbx7.mjs", "protocol.mjs", "identity.mjs", "studio.mjs",
    "ledger.mjs","peer.mjs","vm.mjs","snapshot-worker.mjs","verify.py","vmverify.py",
    "test/contracts.test.mjs","test/terminal.py","test/cluster.mjs", "test/moving-fork.mjs",
]
entries={name:(src/name).read_bytes() for name in files}
entries["README.md"]=(src/"CONTRACTS.md").read_bytes()
entries["studio.html"]=subprocess.check_output(
    ["node","--input-type=module","-e",'import {renderStudio} from "./studio.mjs";process.stdout.write(renderStudio())'],
    cwd=src)
for name,data in entries.items():
    text=data.decode()
    if re.search("[\u0600-\u06ff]|-----BEGIN [^\\n]*PRIVATE KEY-----",text):
        raise SystemExit("unexpected content in "+name)
entries["SHA256SUMS"]="".join(
    hashlib.sha256(data).hexdigest()+"  "+name+"\n"
    for name,data in sorted(entries.items())
).encode()
with zipfile.ZipFile(out,"w") as archive:
    for name,data in sorted(entries.items()):
        member=zipfile.ZipInfo(out.stem+"/"+name,(2026,12,14,0,0,0))
        member.external_attr=0o100644 << 16
        archive.writestr(member,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
checksum=hashlib.sha256(out.read_bytes()).hexdigest()+"  "+out.name+"\n"
out.with_suffix(".sha256").write_text(checksum)
(out.parent/"QBX-Studio.html").write_bytes(entries["studio.html"])
print(checksum,flush=True)
if "--test" in sys.argv:
    with tempfile.TemporaryDirectory() as folder:
        with zipfile.ZipFile(out) as archive:
            if archive.testzip() or set(archive.namelist()) != {out.stem+"/"+name for name in entries}:
                raise RuntimeError("archive content mismatch")
            archive.extractall(folder)
        cwd=Path(folder)/out.stem
        subprocess.run(["sha256sum","--check","SHA256SUMS"],cwd=cwd,check=True)
        subprocess.run(["node","qbx7.mjs","doctor"],cwd=cwd,check=True)
        tests=sorted(name for name in entries if name.endswith(".test.mjs"))
        subprocess.run(["node","--test","--test-concurrency=1",*tests],cwd=cwd,check=True,timeout=360)
        print("PASS - Core 0.7 extracted kit")

