"""Private, foreground QBX Linux launcher. All runtime state is outside the ZIP."""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import zipfile

NAMES = ["node1", "node2", "node3"]
LOCAL = "127.0.0.1"
CLI = "QBX-Core-0.6.0/qbx6.mjs"
WEB = "QBX-Node-0.5.0/qbx.py"
STOP = False
NETWORK = "QBX-devnet-v6"
WEB_NETWORK = "QBX-testnet-v5"


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def stop(*_):
    global STOP
    STOP = True


def run(*args, cwd=None, timeout=30):
    return subprocess.check_output(args, cwd=cwd, timeout=timeout, text=True)


def unpack(folder):
    archive = Path(sys.argv[0]).resolve()
    with zipfile.ZipFile(archive) as z:
        records = z.read("SHA256SUMS").decode().splitlines()
        names = set()
        for record in records:
            digest, name = record.split("  ", 1)
            parts = name.split("/")
            require(name not in names and all(p not in ("", ".", "..") for p in parts), "Invalid release path / 软件包路径无效")
            names.add(name)
            content = z.read(name)
            require(hashlib.sha256(content).hexdigest() == digest, "Checksum mismatch / 校验失败")
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        require(len(names) + 1 == len(z.namelist()) and names == set(z.namelist()) - {"SHA256SUMS"}, "Manifest mismatch / 软件包清单不一致")
    return {"files": len(names), "sha256": hashlib.sha256(archive.read_bytes()).hexdigest()}


def dependencies(folder):
    require(sys.version_info >= (3, 10), "Use Python 3.10+ / 需要 Python 3.10 或更高版本")
    require(shutil.which("node") and shutil.which("openssl"), "Install Node.js 24 and OpenSSL 3.5 / 请安装 Node.js 24 和 OpenSSL 3.5")
    version = run("openssl", "version").split()[1]
    require(tuple(map(int,version.split(".")[:2])) >= (3, 5), "Use OpenSSL 3.5+ / 需要 OpenSSL 3.5 或更高版本")
    doctor = json.loads(run("node", folder / CLI, "doctor"))
    require(doctor["network"] == NETWORK and doctor["signVerify"] == "ML-DSA-87 OK",
            "Check the Core network and signature engine / 请检查核心网络和签名引擎")
    return doctor


def check_ports(args, *, bind=True):
    ports = [args.first_port+i for i in range(3)] + [args.web_port]
    require(len(set(ports)) == 4 and all(1024 <= p <= 65535 for p in ports), "Check the four local ports / 请检查四个本地端口")
    if not bind:
        return
    for p in ports:
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            try:
                sock.bind((LOCAL,p))
            except OSError as exc:
                raise RuntimeError(f"Local port unavailable / 本地端口不可用 {p}") from exc


def settings(args):
    return {"format": 1, "first": args.first_port, "network": NETWORK}


def validate(root, args, doctor):
    marker = root / "install.json"
    if not marker.is_symlink() and not marker.exists():
        require(not any(root.iterdir()), "Choose an empty directory / 请选择空目录")
        return None
    require(not marker.is_symlink() and marker.is_file() and
            json.loads(marker.read_text()) == settings(args),
            "Reuse the original peer ports / 请使用原节点端口")
    cluster = root / "cluster"
    require(not cluster.is_symlink() and cluster.is_dir() and
            not (root / "chain-v5.json").is_symlink(), "Invalid data layout / 数据目录结构无效")
    roster = authority = transport = None
    for i, name in enumerate(NAMES):
        peer = cluster / name
        require(not peer.is_symlink() and peer.is_dir(), "Invalid peer folder / 节点目录无效")
        for filename in ("config.json", "transport.pem", "transport.key", "ca.pem"):
            path = peer / filename
            require(not path.is_symlink() and path.is_file(), "Incomplete peer identity / 节点身份文件不完整")
        cfg = json.loads((peer / "config.json").read_text())
        if i == 0:
            roster = cfg["peers"]
            authority = (peer / "ca.pem").read_bytes()
            transport = cfg.get("transport", "standard")
            require(transport in ("standard", "hybrid") and os.getenv("QBX_TRANSPORT", transport) == transport,
                    "Transport mismatch / 通信模式不匹配")
        require(cfg["id"] == name and cfg["network"] == NETWORK and cfg["genesis"] == doctor["genesis"]
                and cfg["peers"] == roster and set(roster) == set(NAMES)
                and cfg.get("transport", "standard") == transport and cfg["discover"] is True
                and cfg["seeds"] == NAMES[max(i-1, 0):i],
                "Cluster mismatch / 集群配置不一致")
        item = roster[name]
        require(item["host"] == LOCAL and item["port"] == args.first_port + i,
                "Local nodes only / 仅支持本机节点")
        cert = peer / "transport.pem"
        fingerprint = run("openssl", "x509", "-in", cert, "-noout", "-fingerprint", "-sha256").strip().split("=")[-1]
        require(fingerprint == item["pin"] and (peer / "ca.pem").read_bytes() == authority,
                "Certificate mismatch / 证书不匹配")
        run("openssl", "verify", "-CAfile", peer / "ca.pem", cert)
    return transport


@contextmanager
def lock(root, exclusive):
    require(not root.is_symlink() and root.is_dir() and root.stat().st_uid == os.getuid()
            and root.stat().st_mode & 0o077 == 0,
            "Use your own private directory with mode 0700 / 请使用自己拥有的 0700 私有目录")
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        if exclusive:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise RuntimeError("Directory already in use / 目录正在使用中") from exc
        yield
    finally:
        os.close(fd)


def prepare(root, folder, args, doctor):
    # Publish only a fully validated roster. Never re-key an existing installation.
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        staged = Path(tmp)
        run("node", folder / CLI, "init", staged / "cluster", "3", str(args.first_port), "discovery")
        (staged / "install.json").write_text(json.dumps(settings(args)))
        transport = validate(staged, args, doctor)
        require(list(root.iterdir()) == [staged], "Directory changed / 目录已更改")
        (staged / "cluster").rename(root / "cluster")
        os.link(staged / "install.json", root / "install.json")
        return transport


def verify_target(root):
    parent = root
    while not parent.exists() and not parent.is_symlink():
        parent = parent.parent
    require(not any(path.is_symlink() for path in (root, *root.parents)) and parent.is_dir()
            and os.access(parent, os.W_OK | os.X_OK), "Select a writable folder / 请选择可写目录")
    return shutil.disk_usage(parent).free


def status(root, folder, args):
    report = json.loads(run("node", folder / CLI, "report", root / "cluster", timeout=12))
    require(report["network"] == NETWORK and [n["name"] for n in report["nodes"]] == NAMES,
            "Invalid report / 报告无效")
    online = [n for n in report["nodes"] if n["online"]]
    synced = len(online) == 3 and len({(n["height"], n["hash"]) for n in online}) == 1
    mesh = all(set(n["peers"]) == set(NAMES) - {n["name"]} for n in online)
    web = None
    if online:
        try:
            web = web_height(args.web_port)
        except (OSError, KeyError, TypeError, ValueError, RuntimeError, http.client.HTTPException):
            pass
    ready = synced and mesh and web is not None
    print(json.dumps({"state": "ready" if ready else "unavailable", "network": NETWORK,
                      "online": len(online), "matching": synced, "webHeight": web,
                      "height": online[0]["height"] if synced else None, "webNetwork": WEB_NETWORK}))
    return 0 if ready else 2


def web_height(port):
    conn = http.client.HTTPConnection(LOCAL,port,timeout=2)
    try:
        conn.request("GET","/api/chain")
        result = conn.getresponse()
        require(result.status == 200,"Web node unavailable / 网页节点不可用")
        view = json.loads(result.read(131073))
        require(isinstance(view, dict) and view.get("network") == WEB_NETWORK, "Wrong web network / 网页网络不匹配")
        height = view["tip"]["height"]
        require(type(height) is int and height >= 0, "Invalid web height / 网页区块高度无效")
        return height
    finally:
        conn.close()


def supervise(root, folder, args):
    children = []
    def launch(*cmd):
        children.append(subprocess.Popen(cmd, cwd=root, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, start_new_session=True))

    def publish_snapshot():
        # Write only the filtered report in the launcher's temporary code folder.
        # The web node can read it but has no Core commands or management route.
        destination = (folder / WEB).parent / "web" / "peer-status.json"
        temporary = destination.with_suffix(".tmp")
        try:
            snapshot = run("node", folder / CLI, "inspect", root / "cluster", timeout=10)
            view = json.loads(snapshot)
            require(view.get("format") == "QBX-explorer-1" and
                    view["report"].get("network") == "QBX-devnet-v6", "Invalid report / 报告无效")
            temporary.write_text(json.dumps(view, separators=(",", ":")), encoding="utf-8")
            temporary.replace(destination)
        except (OSError, KeyError, ValueError, RuntimeError, subprocess.SubprocessError):
            destination.unlink(missing_ok=True)
            print("Peer snapshot unavailable / 节点快照不可用",flush=True)

    def alive():
        require(all(p.poll() is None for p in children),"A process stopped / 有进程已停止")

    try:
        for name in NAMES:
            launch("node",folder / CLI,"serve",root / "cluster" / name)
        launch(sys.executable,"-B",folder / WEB,"serve","--web","--data",root / "chain-v5.json","--port",str(args.web_port))
        deadline = time.monotonic()+120
        while not STOP:
            alive()
            require(time.monotonic() < deadline,"Peers did not converge / 节点未同步")
            time.sleep(0.35)
            if not all((root / "cluster" / name / "control.json").is_file() for name in NAMES):
                continue
            try:
                states = [json.loads(run("node",folder / CLI,"status",root / "cluster" / name,timeout=8)) for name in NAMES]
                height = web_height(args.web_port)
            except (OSError,subprocess.SubprocessError):
                continue
            if (all(s["node"] == n and len(s["peers"]) == 2 for s,n in zip(states,NAMES))
                    and len({s["head"]["id"] for s in states}) == 1):
                alive()
                publish_snapshot()
                print("QBX READY / 启动完成",json.dumps({"peers":3,"height":states[0]["head"]["height"],
                    "head":states[0]["head"]["id"],"webHeight":height}),flush=True)
                print("Separate v0.5 web ledger / 独立的 0.5 版网页账本",f"http://{LOCAL}:{args.web_port}/",flush=True)
                print("Data / 数据",root,"\nCtrl+C to stop / 按 Ctrl+C 停止",flush=True)
                break
        next_snapshot = time.monotonic() + 5
        while not STOP:
            time.sleep(0.4)
            alive()
            if time.monotonic() >= next_snapshot and not STOP:
                publish_snapshot()
                next_snapshot = time.monotonic() + 5
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
        for child in children:
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description="QBX local Linux test network / QBX 本地 Linux 测试网络")
    parser.add_argument("--dir",type=Path,default=Path.home() / "qbx-devnet",help="Private data folder / 私有数据目录")
    parser.add_argument("--first-port",type=int,default=46100,help="First of three local peer ports / 三个本地节点的起始端口")
    parser.add_argument("--web-port",type=int,default=3005,help="Local v0.5 web port / 本地网页端口")
    parser.add_argument("--report",type=Path,help="Save a local peer snapshot to a new JSON file / 保存本机节点快照至新 JSON 文件")
    parser.add_argument("--explorer",type=Path,help="Save an offline Core explorer view / 保存核心浏览器离线快照")
    parser.add_argument("--check",action="store_true",help="Run isolated tests and exit / 运行独立测试后退出")
    parser.add_argument("--guide",action="store_true",help="Show instructions / 显示使用说明")
    parser.add_argument("--preflight", action="store_true", help="Inspect a stopped installation or new folder / 检查已停止的安装或新目录")
    parser.add_argument("--setup", action="store_true", help="Prepare three local nodes and exit / 准备三个本地节点后退出")
    parser.add_argument("--status", action="store_true", help="Check all four local processes / 检查四个本地进程")
    args = parser.parse_args()
    if sum((args.report is not None, args.explorer is not None, args.guide, args.check, args.preflight, args.setup, args.status)) > 1:
        parser.error("Choose one action / 请选择一个操作")
    with tempfile.TemporaryDirectory(prefix="qbx-release-") as tmp:
        folder = Path(tmp)
        release = unpack(folder)
        if args.guide:
            print((folder / "README.md").read_text())
            return
        require(os.getenv("QBX_PROFILE", "standard") == "standard",
                "The combined kit requires standard Core / 整合包需要标准核心网络")
        require(os.getenv("QBX_TRANSPORT", "standard") in ("standard", "hybrid"),
                "Invalid transport / 通信模式无效")
        if args.report is not None or args.explorer is not None:
            root = args.dir.expanduser().absolute()
            require((root / "install.json").is_file(), "Start the cluster first / 请先启动集群")
            target = args.explorer or args.report
            cmd = "inspect" if args.explorer else "report"
            snapshot = run("node", folder / CLI, cmd, root / "cluster", timeout=12)
            sample = json.loads(snapshot)
            report = sample["report"] if args.explorer else sample
            require(report.get("network") == "QBX-devnet-v6", "Invalid report / 报告无效")
            with target.open("x", encoding="utf-8") as file:
                file.write(snapshot)
            print("Report saved / 报告已保存", target)
            return
        doctor = dependencies(folder)
        if args.check:
            subprocess.run([sys.executable,"-B","-m","unittest","-q"],cwd=(folder / WEB).parent,check=True)
            subprocess.run(["node",(folder / CLI).parent / "check.mjs","--full"],check=True)
            return
        root = args.dir.expanduser().absolute()
        if args.status:
            check_ports(args, bind=False)
            with lock(root, False):
                require(validate(root, args, doctor) is not None, "Run --setup first / 请先运行 --setup")
                return status(root, folder, args)
        free = verify_target(root)
        check_ports(args)
        result = {"network": NETWORK, "webNetwork": WEB_NETWORK, "bundle": release,
                  "firstPort": args.first_port, "webPort": args.web_port, "freeBytes": free,
                  "doctor": doctor, "transport": os.getenv("QBX_TRANSPORT", "standard")}
        if args.preflight and not root.exists():
            print(json.dumps(dict(result, action="preflight", plan="create")))
            return
        if not args.preflight:
            root.mkdir(mode=0o700, parents=True, exist_ok=True)
        with lock(root, True):
            current = validate(root, args, doctor)
            if args.preflight:
                print(json.dumps(dict(result, action="preflight", plan="reuse" if current else "create",
                                      transport=current or result["transport"])))
                return
            transport = current or prepare(root, folder, args, doctor)
            if args.setup:
                print(json.dumps(dict(result, action="setup", created=current is None, transport=transport)))
                return
            print(doctor["network"], doctor["node"], doctor["signVerify"], flush=True)
            signal.signal(signal.SIGTERM,stop)
            signal.signal(signal.SIGINT,stop)
            supervise(root, folder, args)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError, zipfile.BadZipFile) as exc:
        sys.exit("QBX · "+str(exc))
