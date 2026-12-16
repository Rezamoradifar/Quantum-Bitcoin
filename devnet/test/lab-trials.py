"""Exercise the actual foreground trial launcher and its replay checks in an empty home."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import zipfile

kit=Path("public/QBX-Lab.zip").absolute()
with tempfile.TemporaryDirectory(prefix="qbx trial checks ") as tmp:
    root=Path(tmp)
    env={**os.environ,"HOME":tmp,"PYTHONDONTWRITEBYTECODE":"1"}
    cmd=[sys.executable,"-B",kit]
    def invoke(*args):
        return subprocess.run(cmd+list(args),cwd=root,env=env,capture_output=True,timeout=100)
    def inspect(folder,code,state):
        p=invoke("--trial-status",folder)
        assert p.returncode==code,(p.stdout,p.stderr)
        report=json.loads(p.stdout)
        assert report["state"]==state and not report["verifiedHours"]
        return report
    for invalid in [("--verify","--dir",root),("--verify","--core","5"),
                    ("--verify","--trial","smoke"),("--verify","--setup")]:
        result=invoke(*invalid)
        assert result.returncode==2 and b'"status": "passed"' not in result.stdout
    # Change one guide in a disposable copy, leaving the outer manifest intact.
    damaged=root/"edited.zip"
    with zipfile.ZipFile(kit) as original, zipfile.ZipFile(damaged,"w") as clone:
        for name in original.namelist():
            content=original.read(name)
            clone.writestr(name, content + b"!" if name=="README.md" else content)
    result=subprocess.run([sys.executable,"-B",damaged,"--verify"],env=env,cwd=root,
                          capture_output=True,timeout=10)
    assert result.returncode and b"Checksum mismatch" in result.stderr and not result.stdout
    print("PASS - invalid verification options and inconsistent outer archive rejected",flush=True)
    folder=root/"short"
    assert invoke("--trial","smoke").returncode
    assert invoke("--trial","24h","--dir",root).returncode
    p=invoke("--trial","smoke","--dir",folder)
    assert p.returncode==0,(p.stdout[-500:],p.stderr)
    good=inspect(folder,0,"smoke-passed")
    assert good["round"]==4 and good["replayed"]==["smoke"]
    print("PASS - portable ZIP, four restarts and independent replay",flush=True)
    for name in ("smoke.pin.json","smoke.jsonl","smoke.json","events.jsonl","status.json"):
        path=folder/name
        original=path.read_bytes()
        path.write_bytes(original[:len(original)//2])
        inspect(folder,4,"unverified")
        path.write_bytes(original)
    log=folder/"events.jsonl"
    original=log.read_bytes()
    lines=original.splitlines(keepends=True)
    # Stop at a real saved checkpoint before the completion event.
    status=folder/"status.json"
    saved=status.read_bytes()
    log.write_bytes(b"".join(lines[:-1]))
    status.write_bytes(lines[-2])
    active=inspect(folder,2,"recent-heartbeat")
    assert active["currentKit"] and active["tip"]==good["tip"] and active["replayed"]==["smoke"]
    stopped=json.loads(lines[-2])
    stopped.update(stage="interrupted", event="stop")
    status.write_text(json.dumps(stopped)+"\n")
    log.write_bytes(log.read_bytes()+status.read_bytes())
    assert inspect(folder,3,"interrupted")["tip"]==good["tip"]
    log.write_bytes(b"".join(lines[1:-1])+status.read_bytes())
    inspect(folder,4,"unverified")
    status.write_bytes(saved)
    print("PASS - checkpoint replay during a run and after interruption, no hour credit",flush=True)
    del lines[1]
    log.write_bytes(b"".join(lines))
    inspect(folder,4,"unverified")
    log.write_bytes(original)
    assert inspect(folder,0,"smoke-passed")==good
    print("PASS - incomplete artifacts and missing heartbeat rejected",flush=True)
    target=root/"stop"
    child=subprocess.Popen(cmd+["--core","6","--trial","24h","--dir",target],cwd=root,env=env,
                           stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    try:
        until=time.monotonic()+50
        while not (target/"status.json").exists():
            assert time.monotonic()<until and child.poll() is None
            time.sleep(.1)
        inspect(target,2,"recent-heartbeat")
    finally:
        child.terminate()
        assert child.wait(timeout=45)==3
    inspect(target,3,"interrupted")
    assert not (target/"24h.json").exists()
    assert not (root/"qbx-lab-v7").exists() and not (root/"qbx-lab-v6").exists()
    print("PASS - deliberate stop, no credit, foreground cleanup, data roots untouched")
