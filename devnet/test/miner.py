"""Verify the downloadable miner using only disposable files and a local node."""
import hashlib
import json
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import zipfile

root = Path(__file__).resolve().parents[1]
bundle = root / "public/QBX-Miner-0.5.0.zip"
sha = hashlib.sha256(bundle.read_bytes()).hexdigest()
assert bundle.with_suffix(".sha256").read_text() == f"{sha}  {bundle.name}\n"
with tempfile.TemporaryDirectory(prefix="qbx-miner-") as tmp:
    cwd = Path(tmp) / bundle.stem
    sources = {"qbx.py": "qbx.py", "test_qbx.py": "test_qbx.py", "README.md": "MINING.md"}
    with zipfile.ZipFile(bundle) as archive:
        assert sorted(archive.namelist()) == sorted(bundle.stem + "/" + key for key in sources)
        archive.extractall(tmp)
    for name, src in sources.items():
        assert (cwd / name).read_bytes() == (root / "node" / src).read_bytes()
    subprocess.run([sys.executable, "-m", "unittest", "-v"], cwd=cwd,
                   check=True, timeout=60)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = str(sock.getsockname()[1])

    def invoke(*args, stdin=None):
        proc = subprocess.run([sys.executable, "qbx.py", "--url", "http://127.0.0.1:" + port, *args],
                              cwd=cwd, input=stdin, capture_output=True, text=True,
                              start_new_session=True, check=True, timeout=20)
        return proc.stdout.strip()

    server = subprocess.Popen([sys.executable, "qbx.py", "serve", "--port", port],
                              cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for i in range(50):
            assert server.poll() is None
            try:
                assert json.loads(invoke("status"))["height"] == 0
                break
            except subprocess.CalledProcessError:
                time.sleep(0.1)
        else:
            raise TimeoutError("node startup")
        pin = secrets.token_urlsafe(24)
        invoke("wallet", "miner", stdin=(pin + "\n") * 2)
        address = invoke("address", "miner")
        assert len(address) == 64
        invoke("mine", address)
        assert json.loads(invoke("balance", address))["balance"] == 5_000_000_000
        tip = json.loads(invoke("status"))
        assert tip["height"] == 1
        assert json.loads(invoke("export", "sample.json")) == tip
        assert json.loads(invoke("verify", "sample.json")) == tip
        time.sleep(0.35)
        assert json.loads(invoke("status")) == tip
        print("PASS - extracted CLI, fresh wallet, one block, 50 test QBX, export, replay, unchanged tip")
    finally:
        server.terminate()
        server.wait(timeout=10)
