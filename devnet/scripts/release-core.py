"""Build the private QBX devnet ZIP and verify the unpacked contents."""
from pathlib import Path
import tempfile
import hashlib
import re
import sys
import zipfile
import subprocess

root = Path(__file__).resolve().parents[1]
src = root / "lab"
out = root / "public" / "QBX-Core-0.6.0.zip"
files = [
    "rollout.py", "wallet-pay.mjs", "test/wallet-pay.test.mjs",
    "upgrade.py", "UPGRADE.md", "PERFORMANCE.md", "test/performance.test.mjs",
    "openapi.json", "examples/read-core.mjs", "test/api-spec.test.mjs",
    "NETWORK-RULES.md", "network-rules.mjs", "test/network-rules.test.mjs",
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
    "README.md", "OPERATIONS.md", "vm.mjs", "vmverify.py", "qbx6.mjs", "protocol.mjs", "identity.mjs",
    "ledger.mjs", "peer.mjs", "snapshot-worker.mjs", "verify.py", "bench.mjs", "check.mjs",
    "qbx-devnet@.service", "test/core.test.mjs", "test/peers.test.mjs",
    "test/terminal.py", "test/cluster.mjs", "test/moving-fork.mjs", "test/recovery.test.mjs", "test/snapshot.test.mjs",
]
entries = {name: (src / name).read_bytes() for name in files}
entries["TESTS.txt"] = (out.parent / (out.stem + "-tests.txt")).read_text(encoding="utf-8-sig").encode("utf-8")
for name, data in entries.items():
    text = data.decode("utf-8")
    if re.search("[\u0600-\u06ff]|-----BEGIN [^\\n]*PRIVATE KEY-----", text):
        raise SystemExit("unexpected content in " + name)
entries["SHA256SUMS"] = "".join(
    hashlib.sha256(data).hexdigest() + "  " + name + "\n"
    for name, data in sorted(entries.items())
).encode()
with zipfile.ZipFile(out, "w") as archive:
    for name, data in sorted(entries.items()):
        member = zipfile.ZipInfo(out.stem + "/" + name, (2026, 12, 14, 0, 0, 0))
        member.external_attr = 0o100644 << 16
        archive.writestr(member, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
checksum = hashlib.sha256(out.read_bytes()).hexdigest() + "  " + out.name + "\n"
out.with_suffix(".sha256").write_text(checksum)
print(checksum, flush=True)
if "--test" in sys.argv:
    with tempfile.TemporaryDirectory() as folder:
        with zipfile.ZipFile(out) as archive:
            if archive.testzip() or set(archive.namelist()) != {out.stem + "/" + name for name in entries}:
                raise RuntimeError("archive content mismatch")
            archive.extractall(folder)
        cwd = Path(folder) / out.stem
        subprocess.run(["sha256sum", "--check", "SHA256SUMS"], cwd=cwd, check=True)
        subprocess.run(["node", "check.mjs", "--full"], check=True, cwd=cwd, timeout=600)
        print("PASS - extracted package checks")
