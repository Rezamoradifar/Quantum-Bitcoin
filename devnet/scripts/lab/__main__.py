"""One-command local Core laboratory. No package manager, service or public listener."""
import argparse
import http.client
import json
import os
from pathlib import Path
import runpy
import signal
import subprocess
import sys
import tempfile
import time
import zipfile
import qbx_bundle as bundle

def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description="QBX private lab / QBX 私有实验室")
    parser.add_argument("--core", type=int, choices=[6, 7], help="Local Core version / 本机核心版本")
    parser.add_argument("--dir", type=Path, help="New or matching private data folder / 新建或匹配的私有目录")
    parser.add_argument("--first-port", type=int, default=47100, help="First of three peer ports / 三个节点的首个端口")
    parser.add_argument("--api-port", type=int, default=48100, help="Wallet and explorer / 钱包与浏览器")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--verify", action="store_true", help="Run offline checks on both cores or select one with --core / 离线验证两个核心版本或用 --core 指定版本")
    mode.add_argument("--guide", action="store_true", help="Read the guide / 阅读指南")
    mode.add_argument("--preflight", action="store_true", help="Check environment and exit / 检查环境并退出")
    mode.add_argument("--setup", action="store_true", help="Prepare identities only / 仅创建节点身份")
    mode.add_argument("--trial",choices=["smoke","cycles","24h","72h"],help="Isolated P2P test, requires a new --dir / 独立网络测试，需指定新目录")
    mode.add_argument("--trial-status",type=Path,metavar="REPORT",help="Check heartbeat or replay a completed test / 检查心跳或重放已完成的测试")
    args = parser.parse_args()
    if args.verify:
        if args.dir:
            parser.error("--verify uses temporary storage only / 验证仅使用临时目录")
        with tempfile.TemporaryDirectory(prefix="qbx-v-") as tmp:
            folder = Path(tmp)
            info = bundle.unpack(folder)
            source = folder / "source"
            verify = runpy.run_path(str(source / "scripts/lab/verify_lab.py"))["verify"]
            result = verify(source, [args.core] if args.core else [6, 7])
        print(json.dumps(dict(status="passed", bundle=info, **result)), flush=True)
        return
    args.core = args.core or 7
    if args.trial and not args.dir:
        parser.error("--trial needs --dir NEW_FOLDER / 必须指定新目录")
    if args.trial_status and args.dir:
        parser.error("Use --trial-status REPORT alone / 请单独指定报告目录")
    args.web_port = args.api_port
    name = f"QBX-Core-0.{args.core}.0"
    bundle.NETWORK = "QBX-devnet-v"+str(args.core)
    bundle.CLI = f"{name}/qbx{args.core}.mjs"
    data = args.dir or Path.home()/f"qbx-lab-v{args.core}"
    root = data.expanduser().absolute()
    bundle.require(os.getenv("QBX_PROFILE","standard")=="standard" and os.getenv("QBX_TRANSPORT","hybrid")=="hybrid",
                   "Use standard profile and hybrid transport / 请使用标准模式与混合通信")
    os.environ.update(QBX_PROFILE="standard",QBX_TRANSPORT="hybrid")
    os.environ.pop("QBX_OBSERVER",None)
    with tempfile.TemporaryDirectory(prefix="qbx-lab-") as tmp:
        folder=Path(tmp)
        info=bundle.unpack(folder)
        if args.guide:
            print((folder/"README.md").read_text())
            return
        if args.trial_status:
            status=folder/"source/test/trial-status.py"
            sys.exit(subprocess.run([sys.executable,"-B",status,args.trial_status.expanduser()]).returncode)
        with zipfile.ZipFile(folder/"source/public"/(name+".zip")) as package:
            for item in package.namelist():
                bundle.require(item.startswith(name+"/") and all(p not in ("",".","..") for p in item.split("/")),
                               "Unexpected Core path / 核心文件路径无效")
            package.extractall(folder)
        doctor=bundle.dependencies(folder)
        if args.trial:
            bundle.require(not root.exists() and not root.is_symlink() and root.parent.is_dir(),
                           "Use a new report directory / 请使用新的报告目录")
            tests=folder/"source/test"
            # Forward termination, keeping the extracted kit alive until its loopback peers stop.
            proc=subprocess.Popen(["node",tests/"long-soak.mjs",str(args.core),args.trial,root],
                                  start_new_session=True)
            def terminate(*_):
                if proc.poll() is None:
                    proc.terminate()
            for sig in (signal.SIGTERM,signal.SIGINT,signal.SIGHUP):
                signal.signal(sig,terminate)
            try:
                code=proc.wait()
            finally:
                for sig in (signal.SIGTERM,signal.SIGINT,signal.SIGHUP):
                    signal.signal(sig,signal.SIG_DFL)
            if code:
                sys.exit(3)
            sys.exit(subprocess.run([sys.executable,"-B",tests/"trial-status.py",root]).returncode)
        bundle.verify_target(root)
        bundle.check_ports(args)
        if not args.preflight:
            root.mkdir(mode=0o700,parents=True,exist_ok=True)
        if args.preflight and not root.exists():
            print(json.dumps(dict(plan="create",doctor=doctor,bundle=info)))
            return
        with bundle.lock(root,True):
            current=bundle.validate(root,args,doctor)
            if args.preflight:
                print(json.dumps(dict(plan="reuse" if current else "create",doctor=doctor,bundle=info)))
                return
            if not current:
                bundle.prepare(root,folder,args,doctor)
            if args.setup:
                print(json.dumps(dict(created=not current,network=bundle.NETWORK)))
                return
            supervise(root,folder,args)

def supervise(root,folder,args):
    children=[]
    def launch(*cmd):
        children.append(subprocess.Popen(["node",*cmd],cwd=root,stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,start_new_session=True))
    def alive():
        bundle.require(all(p.poll() is None for p in children),"A local process stopped / 本机进程已停止")
    signal.signal(signal.SIGTERM,bundle.stop)
    signal.signal(signal.SIGINT,bundle.stop)
    cli=folder/bundle.CLI
    group=root/"cluster"
    try:
        for name in bundle.NAMES:
            launch(cli,"serve",group/name)
        deadline=time.monotonic()+90
        while not bundle.STOP:
            alive()
            bundle.require(time.monotonic()<deadline,"Startup timed out / 启动超时")
            time.sleep(.3)
            if not all((group/n/"control.json").is_file() for n in bundle.NAMES):
                continue
            if len(children)==3:
                try:
                    nodes=json.loads(bundle.run("node",cli,"report",group,timeout=10))["nodes"]
                except subprocess.SubprocessError:
                    continue
                if (len(nodes)!=3 or not all(n["online"] and len(n["peers"])==2 for n in nodes)
                        or len({n["hash"] for n in nodes})!=1):
                    continue
                launch(cli.parent/"api.mjs",str(args.core),group/"node1",str(args.api_port))
                continue
            conn=http.client.HTTPConnection(bundle.LOCAL,args.api_port,timeout=2)
            try:
                conn.request("GET","/v1/status")
                response=conn.getresponse()
                if response.status!=200:
                    continue
                data=json.loads(response.read(65536))
            except (OSError,http.client.HTTPException):
                continue
            finally:
                conn.close()
            alive()
            bundle.require(data["network"]==bundle.NETWORK and data["transport"]=="hybrid" and data["node"]=="node1",
                           "Wrong local network / 本机网络不匹配")
            if data["peers"]!=2:
                continue
            print("QBX LAB READY / 启动完成",json.dumps(dict(origin=f"http://127.0.0.1:{args.api_port}/",
                network=bundle.NETWORK,peers=3,height=data["head"]["height"],createdWallet=False)),flush=True)
            print("Data / 数据",root,"· Ctrl+C to stop / 按 Ctrl+C 停止",flush=True)
            break
        while not bundle.STOP:
            alive()
            time.sleep(.4)
    finally:
        for p in reversed(children):
            if p.poll() is None:
                p.terminate()
        for p in children:
            try: p.wait(timeout=6)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()

if __name__=="__main__":
    try: main()
    except (OSError,ValueError,TypeError,KeyError,subprocess.SubprocessError,zipfile.BadZipFile,RuntimeError) as e:
        sys.exit("QBX · "+str(e))
