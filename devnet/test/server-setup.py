"""Private ZIP preflight, idempotent hybrid setup and live status, on temporary data only."""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import random
import socket
import subprocess
import sys
import tempfile
import time
import zipfile


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fingerprints(folder):
    return {f.relative_to(folder): (digest(f), f.stat().st_mtime_ns)
            for f in folder.rglob("*") if f.is_file()}


def available():
    for _ in range(50):
        base = random.randint(16000, 30000)
        with contextlib.ExitStack() as stack:
            try:
                for p in range(base, base+4):
                    stack.enter_context(socket.socket()).bind(("127.0.0.1", p))
            except OSError:
                continue
            return base
    raise RuntimeError("no local ports available")


archive = Path("public/QBX-Server.zip").resolve()
assert digest(archive) == archive.with_suffix(".sha256").read_text().split()[0]
env = {k: v for k, v in os.environ.items() if k not in ("QBX_PROFILE", "QBX_TRANSPORT")}

with tempfile.TemporaryDirectory(prefix="qbx-local-test-") as directory:
    work = Path(directory)
    data = work / "fresh" / "node data"
    port = available()
    cmd = [sys.executable, "-B", archive, "--dir", data, "--first-port", str(port),
           "--web-port", str(port+3)]

    def check(*flags, code=0, settings=None, command=cmd):
        result = subprocess.run([*command, *flags], capture_output=True, timeout=20,
                                env={**env, **(settings or {})}, text=True, cwd=work)
        assert result.returncode == code, (result.returncode, result.stderr[-350:], result.stdout[-350:])
        if code == 1:
            return result.stderr
        assert str(work) not in result.stdout and "PRIVATE KEY" not in result.stdout
        return json.loads(result.stdout)

    with zipfile.ZipFile(archive) as source:
        count = len(source.namelist()) - 1
        damaged = work / "incomplete.zip"
        with zipfile.ZipFile(damaged, "w") as out:
            for name in source.namelist():
                out.writestr(name, b"incomplete" if name == "README.md" else source.read(name))
    assert "Checksum mismatch" in check("--setup", command=[*cmd[:2], damaged, *cmd[3:]], code=1)
    assert "standard Core" in check("--setup", code=1, settings={"QBX_PROFILE": "rapid"})
    assert not data.parent.exists()
    with socket.socket() as busy:
        busy.bind(("127.0.0.1", port+1))
        busy.listen()
        assert "port unavailable" in check("--setup", code=1)
    assert not data.parent.exists()
    plan = check("--preflight")
    assert plan["plan"] == "create" and plan["bundle"] == {"files": count, "sha256": digest(archive)}
    assert plan["doctor"]["signVerify"] == "ML-DSA-87 OK" and plan["freeBytes"] > 0
    assert not data.parent.exists()
    print("PASS - damaged release, wrong network and busy port stopped before setup. Dry run created no data.")

    created = check("--setup", settings={"QBX_TRANSPORT": "hybrid"})
    assert created["created"] and created["transport"] == "hybrid"
    assert not (data / "chain-v5.json").exists() and not list(data.rglob("*.sqlite"))
    previous = fingerprints(data)
    for i in range(1, 4):
        cfg = json.loads((data / "cluster" / f"node{i}" / "config.json").read_text())
        assert cfg["transport"] == "hybrid" and cfg["network"] == "QBX-devnet-v6"
        assert all(p["host"] == "127.0.0.1" for p in cfg["peers"].values())
    assert check("--preflight")["plan"] == "reuse"
    assert not check("--setup")["created"]
    assert check("--status", code=2)["online"] == 0
    assert "Transport mismatch" in check("--setup", code=1, settings={"QBX_TRANSPORT": "standard"})
    assert fingerprints(data) == previous
    print("PASS - hybrid identities reused. A transport change was refused. Stopped status returned 2.")

    with (work / "output.log").open("w") as log:
        proc = subprocess.Popen(cmd, cwd=work, stdout=log, stderr=log, env=env)
        try:
            deadline = time.monotonic() + 40
            while "QBX READY" not in (work / "output.log").read_text():
                if proc.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError((work / "output.log").read_text()[-500:])
                time.sleep(0.1)
            live = check("--status")
            assert live == {"state":"ready", "network":"QBX-devnet-v6", "online":3,
                            "matching":True, "webHeight":0, "height":0, "webNetwork":"QBX-testnet-v5"}
            check("--setup", code=1)
        finally:
            if proc.poll() is None:
                proc.terminate()
                assert proc.wait(timeout=20) == 0
    assert check("--status", code=2)["state"] == "unavailable"
    stopped = fingerprints(data)
    assert check("--setup")["created"] is False
    assert stopped == fingerprints(data)
    print("PASS - ready on three peers and separate Web 0.5. Stopped ledgers unchanged after setup.")
