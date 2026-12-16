"""Exercise the actual ZIP launcher, shutdown, restart and separate ledgers."""
import contextlib
import hashlib
import json
from pathlib import Path
import random
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

kit = Path("public/QBX-Server.zip").resolve()
assert hashlib.sha256(kit.read_bytes()).hexdigest() == kit.with_suffix(".sha256").read_text().split()[0]


def ports():
    for _ in range(50):
        first = random.randint(15000, 30000)
        with contextlib.ExitStack() as stack:
            try:
                for port in range(first, first+4):
                    sock = stack.enter_context(socket.socket())
                    sock.bind(("127.0.0.1", port))
            except OSError:
                continue
            return first
    raise RuntimeError("no local ports available")


@contextlib.contextmanager
def running(cmd, log, stop_signal):
    with log.open("w") as stream:
        process = subprocess.Popen(cmd, stdout=stream, stderr=stream)
        try:
            deadline = time.monotonic() + 40
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError(log.read_text()[-500:])
                for line in log.read_text().splitlines():
                    if line.startswith("QBX READY"):
                        yield json.loads(line[line.index("{"):])
                        return
                time.sleep(0.1)
            raise RuntimeError(log.read_text()[-500:])
        finally:
            if process.poll() is None:
                process.send_signal(stop_signal)
                assert process.wait(timeout=20) == 0


with tempfile.TemporaryDirectory(prefix="qbx-staging-") as tmp:
    root = Path(tmp)
    data = root / "node data"
    first = ports()
    url = f"http://127.0.0.1:{first+3}"
    cmd = [sys.executable, str(kit), "--dir", str(data), "--first-port", str(first),
           "--web-port", str(first+3)]
    guide = subprocess.check_output([sys.executable, kit, "--guide"], text=True)
    assert "English" in guide and "简体中文" in guide
    assert not any("\u0600" <= c <= "\u06ff" for c in guide)
    with zipfile.ZipFile(kit) as z:
        assert not z.testzip()
        z.extractall(root)
    core = root / "QBX-Core-0.6.0"
    node = data / "cluster" / "node1"

    def rpc(action,*args):
        return json.loads(subprocess.check_output(["node",core / "qbx6.mjs",action,node,*args],timeout=20))

    def web(path):
        with urllib.request.urlopen(url+path,timeout=5) as response:
            return response.read()

    def rejected():
        return subprocess.run(cmd, capture_output=True, timeout=15).returncode != 0

    data.mkdir(mode=0o700)
    sentinel = data / "existing.txt"
    sentinel.write_text("unchanged")
    assert rejected() and sentinel.read_text()=="unchanged"
    sentinel.unlink()
    with running(cmd, root / "start.log", signal.SIGINT) as ready:
        assert ready["peers"]==3 and ready["webHeight"]==ready["height"]==0
        live=json.loads(web("/api/peer-status"))["report"]
        assert live["network"]=="QBX-devnet-v6" and all(n["height"]==0 for n in live["nodes"])
        assert rejected()
        assert b"QBX" in web("/") and b"QBX" in web("/QBX-Protocol.txt")
        assert "工作量证明" in web("/QBX-Protocol-zh-CN.txt").decode()
        subprocess.run(["node","--input-type=module","-e", """
import { generateKeyPairSync } from 'node:crypto';
import { addr,pubkey,payment,build } from './protocol.mjs';
import { call } from './peer.mjs';
const dir=process.argv[1];
const senders=Array.from({length:4},()=>generateKeyPairSync("ml-dsa-87").privateKey);
async function mine(miner){
 const {parent,txs}=await call(dir,{cmd:"template"});
 await call(dir,{cmd:"publish",block:build(parent,miner,txs)});
}
for(const k of senders)await mine(addr(pubkey(k)));
for(let n=0;n<12;n++){
 await Promise.all(senders.map((k,i)=>call(dir,{cmd:"submit",tx:payment(k,"b".repeat(64),i+1,n)})));
}
""",str(node)], cwd=core,check=True,timeout=40)
        deadline=time.monotonic()+32
        while time.monotonic()<deadline:
            view=json.loads(web("/api/core-view"))["view"]
            if view and len(view["pending"])==48 and all(x["seen"]==3 for x in view["pending"]):
                break
            time.sleep(0.35)
        else:
            raise RuntimeError("Missing complete pending snapshot")
        assert view["format"]=="QBX-explorer-1" and len(view["blocks"])==4
        pending={x["id"] for x in view["pending"]}
        assert len(pending)==48 and not any(b["ids"] for b in view["blocks"])
        assert json.loads(web("/api/chain?view=live"))["tip"]["height"]==0
        rpc("mine","c"*64)
        rpc("mine","c"*64)
        state=rpc("audit")
        assert state["transactions"]==48 and state["head"]["height"]==6
        assert json.loads(web("/api/chain"))["tip"]["height"]==0
        assert rpc("balance","b"*64)["balance"]==120
        deadline = time.monotonic()+32
        while time.monotonic()<deadline:
            live=json.loads(web("/api/peer-status"))["report"]
            if live and all(n.get("hash")==state["head"]["id"] for n in live["nodes"]):
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("Missing updated read-only peer snapshot")
        assert json.loads(web("/api/chain"))["tip"]["height"]==0
        view=json.loads(web("/api/core-view"))["view"]
        assert view["pending"]==[] and view["blocks"][0]["hash"]==state["head"]["id"]
        assert [len(b["ids"]) for b in view["blocks"][:2]]==[16,32]
        assert {tx for b in view["blocks"] for tx in b["ids"]}==pending
        print("PASS - 48 pending transfers seen on three peers and confirmed in two blocks, v5 still at zero")

    before=(node / "transport.pem").read_bytes()
    with running(cmd, root / "restart.log", signal.SIGTERM) as ready:
        assert ready["head"]==state["head"]["id"] and ready["height"]==6
        assert ready["webHeight"]==0
        assert (node / "transport.pem").read_bytes()==before
        assert rpc("audit")==state
        assert len(rpc("status")["peers"])==2
        report=root / "report.json"
        make_report=cmd+["--report",str(report)]
        subprocess.run(make_report, check=True, timeout=15)
        original=report.read_bytes()
        sample=json.loads(original)
        assert sample["format"]=="QBX-status-1" and len(sample["nodes"])==3
        assert all(n["online"] and n["height"]==6 and n["hash"]==ready["head"] and n["rss"]>0 for n in sample["nodes"])
        assert subprocess.run(make_report,capture_output=True,timeout=15).returncode!=0
        assert report.read_bytes()==original and str(root).encode() not in original
        print("PASS - read-only peer report in a new file, existing content preserved")
        output=root/"core.json"
        make_view=cmd+["--explorer",str(output)]
        subprocess.run(make_view,check=True,timeout=15)
        first_view=output.read_bytes()
        assert len(first_view)<=131072 and str(root).encode() not in first_view
        assert json.loads(first_view)["blocks"]==view["blocks"]
        assert subprocess.run(make_view,capture_output=True,timeout=15).returncode!=0
        assert output.read_bytes()==first_view
        subprocess.run(["node","--input-type=module","-e",
           'import {readCoreView} from "./core/core-view.mjs";import {readFileSync} from "node:fs";const v=readCoreView(readFileSync(process.argv[1],"utf8"));if(v.confirmed.length!==48||!v.report.matching)process.exit(1)',str(output)],check=True,timeout=15)
        print("PASS - Core explorer export matches the live snapshot and validates in the browser module")

    for p in range(first,first+4):
        with socket.socket() as sock:
            assert sock.connect_ex(("127.0.0.1",p)) != 0
    print("PASS - executable ZIP, three peers, 48 payments, web separation, bilingual assets, duplicate start refusal, preserved state, clean shutdown")

