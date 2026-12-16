"""Start the actual one-command ZIP in a disposable home and verify both private Core versions."""
from contextlib import contextmanager, ExitStack
from pathlib import Path
import shutil, sqlite3
import tempfile, hashlib, subprocess, socket, time, sys, os, json, zipfile, signal, http.client, random

kit=Path("public/QBX-Lab.zip").resolve()
digest=lambda data:hashlib.sha256(data).hexdigest()
pin=digest(kit.read_bytes())
assert kit.with_suffix(".sha256").read_text().strip()==pin+"  "+kit.name

def ports():
    for _ in range(50):
        port=random.randrange(33000,44000)
        with ExitStack() as stack:
            try:
                for i in range(4):
                    stack.enter_context(socket.socket()).bind(("127.0.0.1",port+i))
                return port
            except OSError:
                continue
    raise RuntimeError("local ports busy")

@contextmanager
def running(cmd,folder):
    log=folder/"run.log"
    with log.open("w") as stream:
        p=subprocess.Popen(cmd,stdout=stream,stderr=stream,env=env,cwd=folder)
        try:
            end=time.monotonic()+45
            while time.monotonic()<end:
                if p.poll() is not None: raise RuntimeError(log.read_text()[-500:])
                for line in log.read_text().splitlines():
                    if line.startswith("QBX LAB READY"):
                        yield json.loads(line[line.index("{"):])
                        return
                time.sleep(.15)
            raise TimeoutError(log.read_text()[-500:])
        finally:
            if p.poll() is None:
                p.send_signal(signal.SIGINT)
                assert p.wait(timeout=20)==0

def read(port,path):
    conn=http.client.HTTPConnection("127.0.0.1",port,timeout=5)
    try:
        conn.request("GET",path)
        res=conn.getresponse()
        assert res.status==200,res.status
        return res.read()
    finally: conn.close()

with tempfile.TemporaryDirectory(prefix="qbx lab ") as temp:
    root=Path(temp)
    env={**os.environ,"HOME":temp,"PYTHONDONTWRITEBYTECODE":"1"}
    with zipfile.ZipFile(kit) as z:
        assert not z.testzip()
        assert all(not n.endswith((".key",".pem",".sqlite",".env",".qwallet")) for n in z.namelist())
        z.extractall(root)
    src=root/"source"
    for path in json.loads((src/"scripts/lab/files.json").read_text()):
        assert (src/path).read_bytes()==Path(path).read_bytes(),path
    subprocess.run(["sha256sum","-c","--quiet","SHA256SUMS"],check=True,cwd=root)
    subprocess.run(["python3","-B","review/verify-candidate.py"],cwd=src,env=env,check=True)
    subprocess.run(["python3","-B","scripts/release-lab.py"],cwd=src,env=env,check=True)
    assert digest((src/"public"/kit.name).read_bytes())==pin
    print("PASS - byte-identical private bundle rebuild from extracted sources",flush=True)
    if "--web" in sys.argv:
        # Use the already-installed development dependencies in a throwaway copy.
        # Neither the deployment manifest nor the private database is needed.
        assert not (src/".openai").exists() and not (src/".wrangler").exists()
        assert (src/"package-lock.json").read_bytes()==Path("package-lock.json").read_bytes()
        shutil.copytree("node_modules",src/"node_modules",symlinks=True,
                        ignore=shutil.ignore_patterns(".vite",".vite-temp",".cache"))
        local=dict(env,npm_config_offline="true",npm_config_update_notifier="false",
                   WRANGLER_SEND_METRICS="false",XDG_CONFIG_HOME=str(root/"config"))
        for command in [
            ["node_modules/.bin/tsc","--noEmit"],
            ["npm","run","build"],
            ["node","--import","./scripts/sites-env.mjs","./node_modules/wrangler/bin/wrangler.js",
             "d1","execute","DB","--local","--config","dist/server/wrangler.json",
             "--persist-to",".wrangler/state","--file","drizzle/0000_huge_stature.sql"]
        ]:
            subprocess.run(command,cwd=src,env=local,check=True,timeout=240)
        assert not (src/".openai").exists() and not (src/"dist/.openai/hosting.json").exists()
        assert (src/"dist/server/index.js").is_file()
        databases=list((src/".wrangler/state/v3/d1").glob("*/*.sqlite"))
        matched=0
        for path in databases:
            db=sqlite3.connect(path.as_uri()+"?mode=ro",uri=True)
            try:
                tables={r[0] for r in db.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
                if {"blocks","accounts"} <= tables:
                    assert db.execute("SELECT count(*) FROM blocks").fetchone()==(0,)
                    assert db.execute("SELECT count(*) FROM accounts").fetchone()==(0,)
                    matched+=1
            finally:
                db.close()
        assert matched==1
        print("PASS - portable TypeScript, web build and empty local database without hosted metadata",flush=True)
    for v in (7,6):
        base=ports()
        service=base+3
        data=root/f"qbx-lab-v{v}"
        cmd=[sys.executable,kit,"--first-port",str(base),"--api-port",str(service)]
        if v==6: cmd+=["--core","6"]
        def run(*extra):
            return subprocess.run(cmd+list(extra),cwd=root,env=env,timeout=20,capture_output=True,check=False)
        assert "简体中文" in run("--guide").stdout.decode()
        assert json.loads(run("--preflight").stdout)["plan"]=="create" and not data.exists()
        assert run("--api-port",str(base)).returncode and not data.exists()
        occupied=root/"occupied"
        occupied.mkdir(mode=0o700,exist_ok=True)
        sentinel=occupied/"keep.txt"
        sentinel.write_text("unchanged")
        assert run("--dir",occupied).returncode and sentinel.read_text()=="unchanged"
        def ids():
            return [digest((data/"cluster"/f"node{i}"/"transport.pem").read_bytes()) for i in (1,2,3)]
        with running(cmd,root) as ready:
            assert ready["peers"]==3 and ready["height"]==0 and ready["createdWallet"] is False
            assert ready["network"]==f"QBX-devnet-v{v}"
            assert ready["origin"]==f"http://127.0.0.1:{service}/"
            assert run("--setup").returncode
            orig=ids()
            page=read(service,"/").decode()
            assert "Core wallet" in page and "核心钱包" in page
            cli=src/f"lab/qbx{v}.mjs"
            node=data/"cluster/node3"
            subprocess.run(["node",cli,"mine",node,"f"*64],env=env,cwd=root,
                stdout=subprocess.DEVNULL,check=True,timeout=30)
            since=time.monotonic()
            while json.loads(read(service,"/v1/status"))["head"]["height"]!=1:
                assert time.monotonic()-since<30
                time.sleep(.12)
            tip=json.loads(read(service,"/v1/status"))["head"]["id"]
            assert json.loads(read(service,"/v1/blocks/1"))["hash"]==tip
        assert run("--core",str(13-v),"--dir",data,"--setup").returncode
        assert not json.loads(run("--setup").stdout)["created"] and ids()==orig
        with running(cmd,root) as ready:
            assert ready["height"]==1 and ids()==orig
            status=json.loads(read(service,"/v1/status"))
            assert status["head"]["id"]==tip and status["peers"]==2 and status["transport"]=="hybrid"
        print(json.dumps(dict(version=v,sha256=pin,peers=3,restarted=True,tipPreserved=True,
                              identitiesPreserved=True,remoteBlockSeen=True)),flush=True)
