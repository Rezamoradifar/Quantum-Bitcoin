"""Loopback integration test using only ephemeral test data."""

import json, socket, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.request import urlopen
from contextlib import ExitStack


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def read(url):
    with urlopen(url + "/status", timeout=3) as f:
        return json.load(f)


def wait(url, height):
    for _ in range(100):
        try:
            t = read(url)
            if t["height"] == height:
                return t
        except OSError:
            pass
        time.sleep(0.2)
    raise RuntimeError("sync timeout")


with tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
    p1, p2 = port(), port()
    a, b = [f"http://127.0.0.1:{p}" for p in (p1, p2)]

    def launch(p, *args):
        process = subprocess.Popen(
            [
                sys.executable,
                "node/qbx.py",
                "serve",
                "--port",
                str(p),
                "--data",
                str(Path(tmp) / str(p)),
                *args,
            ],
            stderr=subprocess.DEVNULL,
        )
        stack.callback(process.wait)
        stack.callback(process.terminate)

    launch(p1)
    wait(a, 0)
    launch(p2, "--peer", a)
    wait(b, 0)
    for _ in range(2):
        subprocess.run(
            [sys.executable, "node/qbx.py", "--url", a, "mine", "a" * 64],
            check=True,
            stdout=subprocess.DEVNULL,
        )
    assert wait(b, 2) == read(a)
    print(
        "PASS: two running peer processes converged on height 2 and the same chain tip"
    )
