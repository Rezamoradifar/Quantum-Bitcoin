"""Test the public files and API from an extracted release, using a fresh temporary node."""

from pathlib import Path
import json, tempfile, subprocess, sys, time, socket, zipfile, hashlib, urllib.request as web
from contextlib import ExitStack

file = Path("public/QBX-Node-0.5.0.zip")
assert (
    hashlib.sha256(file.read_bytes()).hexdigest()
    == file.with_suffix(".sha256").read_text().split()[0]
)
with tempfile.TemporaryDirectory() as temp, ExitStack() as stack:
    with zipfile.ZipFile(file) as z:
        assert not z.testzip()
        assert all(
            not x.endswith((".pem", ".der", ".env", ".sqlite")) for x in z.namelist()
        )
        z.extractall(temp)
    root = Path(temp) / file.stem
    source = root / "source"
    for rel in ("app/Domains.jsx", "app/domains.css", "core/domains.mjs"):
        assert (source / rel).read_bytes() == Path(rel).read_bytes()
    modules = Path("node_modules").resolve()
    for package, version in json.loads((source / "package.json").read_text())["dependencies"].items():
        assert json.loads((modules / package / "package.json").read_text())["version"] == version
    # Keep the integration server on the exact downloaded bytes. Rebuild only
    # into the isolated temp folder, then compare both assets byte for byte.
    expected = {name: (root / "web" / name).read_bytes() for name in ("app.js", "app.css", "signer.js")}
    mobile_html = (root / "QBX-Offline-Wallet.html").read_bytes()
    deps = source / "node_modules"
    deps.symlink_to(modules, target_is_directory=True)
    try:
        subprocess.run(["npm", "run", "--offline", "build"], cwd=source, check=True, timeout=60)
    finally:
        deps.unlink()
    for name, body in expected.items():
        assert (root / "web" / name).read_bytes() == body, name
    assert (root / "QBX-Offline-Wallet.html").read_bytes() == mobile_html
    print("PASS - extracted source builds identical JavaScript and CSS with the pinned dependencies")
    subprocess.run([sys.executable, "-m", "unittest", "-q"], check=True, cwd=root)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen(
        [sys.executable, "qbx.py", "serve", "--web", "--port", str(port)],
        cwd=root,
        stderr=subprocess.DEVNULL,
    )
    stack.callback(server.wait)
    stack.callback(server.terminate)
    origin = f"http://127.0.0.1:{port}"

    def get(path):
        with web.urlopen(origin + path, timeout=4) as response:
            return response.read()

    for _ in range(60):
        try:
            if b"QBX" in get("/"):
                break
        except OSError:
            time.sleep(0.1)
    else:
        raise RuntimeError("local node did not start")
    with web.urlopen(origin + "/", timeout=4) as page:
        assert "camera=()" in page.headers["Permissions-Policy"]
        assert "form-action 'self'" in page.headers["Content-Security-Policy"]
    for host in ("qbxchain.org", "explorer.qbxchain.org", "wallet.qbxchain.org",
                 "mine.qbxchain.org", "docs.qbxchain.org", "testnet.qbxchain.org", "qbx.network"):
        assert host.encode() in expected["app.js"]
        assert ("https://" + host).encode() not in expected["app.js"]
    assert b".qd-list" in expected["app.css"]
    assert get("/qbx-medallion.webp") == Path("public/qbx-medallion.webp").read_bytes()
    for asset in [
        "app.js",
        "app.css",
        "favicon.svg",
        "QBX-Protocol.txt",
        "QBX-Protocol-zh-CN.txt",
    ]:
        assert get("/" + asset)

    def data(q=""):
        return json.loads(get("/api/chain?" + q))

    initial = data("view=live")
    assert initial["rows"] == [] and initial["tip"]["height"] == 0
    poll = "view=live&known=" + initial["tip"]["hash"]
    assert data(poll)["unchanged"] is True
    assert data()["tip"]["height"] == 0
    assert json.loads(get("/api/peer-status")) == {"report":None}
    assert json.loads(get("/api/core-view"))=={"view":None}
    assert get("/QBX-Core-Example.jsonl")==Path("public/QBX-Core-Example.jsonl").read_bytes()
    snapshot=root/"web/peer-status.json"
    fixture=json.loads(Path("core/core-record.json").read_text())
    fixture["report"]["at"]=int(time.time())-55
    snapshot.write_text(json.dumps(fixture))
    assert json.loads(get("/api/core-view"))=={"view":None}
    fixture["report"]["at"]=int(time.time())
    snapshot.write_text(json.dumps(fixture))
    assert json.loads(get("/api/core-view"))=={"view":fixture}
    assert json.loads(get("/api/peer-status"))=={"report":fixture["report"]}
    snapshot.unlink()
    assert data("view=live")["tip"]["height"]==0
    (root / "snapshot.json").write_text("[]")
    address = "a" * 64
    def check_address(value):
        return json.loads(subprocess.check_output(
            [sys.executable, "qbx.py", "check-address", value], cwd=root))
    info = check_address(address)
    assert not info["checksumVerified"] and info["address"] == address
    assert check_address(info["checked"])["checksumVerified"]

    subprocess.run(
        [sys.executable, "qbx.py", "extend", "snapshot.json", info["checked"], "next.json"],
        check=True,
        cwd=root,
        stdout=subprocess.DEVNULL,
    )
    block = json.loads((root / "next.json").read_text())[0]
    req = web.Request(
        origin + "/api/chain?",
        data=json.dumps(block).encode(),
        headers={
            "Content-Type": "application/json",
            "Origin": origin,
            "X-QBX-Network": "QBX-testnet-v5",
        },
    )
    with web.urlopen(req, timeout=5) as response:
        receipt = json.load(response)
    assert receipt["height"] == 1 and receipt["hash"] == data()["tip"]["hash"]
    snapshot = data(poll)
    assert snapshot["tip"]["height"] == 1
    assert snapshot["rows"][0]["hash"] == receipt["hash"]
    assert data("view=live&known=" + receipt["hash"])["unchanged"]
    assert data("account=" + address)["account"]["balance"] == 5000000000
    assert data("q=" + address)["lookup"]["balance"] == 5000000000
    assert data("q=1")["block"] == block
    assert data("after=0")["blocks"] == [block]
    assert data("view=transfers")["rows"] == []
    assert data("view=metrics")["samples"] == [{"height":1,"time":block["time"],"bits":block["bits"],"amount":None}]
    assert len(data("q="+address+"&role=mined")["rows"])==1
    assert data("q="+address+"&role=sent")["rows"]==[]
    assert data("q="+address+"&role=received")["rows"]==[]
    for name in ("app/Station.jsx","core/station.mjs"):
        assert (root / "source" / name).read_bytes() == Path(name).read_bytes()
    print(
        "PASS: extracted node, checksum, web assets, API block acceptance, account, lookup and export"
    )
    subprocess.run(["node", "test/package-payment.mjs", origin],check=True,timeout=45)
