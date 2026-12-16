"""Offline release checks. Called only on a fresh unpack of QBX-Lab.zip."""
from contextlib import suppress
import hashlib
import os
import re
import signal
import stat
import subprocess
import sys
import zipfile

CORE = {6: "QBX-Core-0.6.0", 7: "QBX-Core-0.7.0"}
WEB, MINER, SERVER = "QBX-Node-0.5.0", "QBX-Miner-0.5.0", "QBX-Server"
KITS = (*CORE.values(), WEB, MINER, SERVER)


def require(ok, label):
    if not ok:
        raise RuntimeError(f"Verification failed / 验证失败 · {label}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_kit(public, stem):
    archive = public / (stem + ".zip")
    require(archive.with_suffix(".sha256").read_text() ==
            f"{sha(archive.read_bytes())}  {archive.name}\n", archive.name)
    prefix = "" if stem == SERVER else stem + "/"
    entries = {}
    with zipfile.ZipFile(archive) as package:
        members = package.infolist()
        require(0 < len(members) <= 1024 and sum(m.file_size for m in members) <= 64 << 20, stem)
        for item in members:
            name = item.filename.removeprefix(prefix)
            require(item.filename.startswith(prefix) and name not in entries and
                    all(p not in ("", ".", "..") for p in name.split("/")) and
                    "\\" not in name and stat.S_ISREG(item.external_attr >> 16), item.filename)
            entries[name] = package.read(item)  # also checks CRC
    if stem in (*CORE.values(), SERVER):
        manifest = "".join(f"{sha(data)}  {name}\n" for name, data in sorted(entries.items())
                           if name != "SHA256SUMS")
        require(manifest and entries.get("SHA256SUMS") == manifest.encode(), stem + "/SHA256SUMS")
    return entries


def unpack_kits(public, target):
    kits = {name: read_kit(public, name) for name in KITS}
    embedded = {f"{stem}/{n}": b for stem in (CORE[6], WEB) for n, b in kits[stem].items()}
    server = kits[SERVER]
    require(set(server) == set(embedded) | {"README.md", "__main__.py", "SHA256SUMS"}
            and all(server[n] == b for n, b in embedded.items()), SERVER)
    for name in ("qbx.py", "test_qbx.py"):
        require(kits[MINER][name] == kits[WEB][name], MINER + "/" + name)
    for stem in (*CORE.values(), WEB):
        for name, content in kits[stem].items():
            path = target / stem / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as out:
                out.write(content)


def run(cwd, env, *cmd, timeout=90):
    print("Checking / 正在检查 ·", cwd.name, *cmd, flush=True)
    proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            start_new_session=True)
    try:
        log = proc.communicate(timeout=timeout)[0].decode("utf-8", "replace")
    finally:
        # A failed runner may have left its loopback peers open.
        with suppress(ProcessLookupError):
            os.killpg(proc.pid, signal.SIGKILL)
        proc.stdout.close()
        proc.wait()
    print(log, end="", flush=True)
    require(proc.returncode == 0, " ".join(map(str, cmd)))
    return log


def node_count(log, groups, minimum):
    def counts(key):
        return [int(n) for n in re.findall(r"^(?:ℹ|#) " + key + r" (\d+)$", log, re.M)]
    passed = counts("pass")
    require(len(passed) == groups and passed == counts("tests") and min(passed) > 0
            and sum(passed) >= minimum and all(counts(k) == [0] * groups
            for k in ("fail", "skipped", "todo", "cancelled")), "Node.js test totals / 测试总数")
    return sum(passed)


def environment(folder):
    home = folder / "home"
    home.mkdir(mode=0o700)
    return dict(PATH=os.environ["PATH"], HOME=str(home), TMPDIR=str(home),
                LANG="C.UTF-8", PYTHONDONTWRITEBYTECODE="1", NO_COLOR="1")


def common(source, target, env):
    run(source, env, "node", "-e", "if(process.versions.node.split('.')[0] !== '24') process.exit(1)")
    web = run(target / WEB, env, sys.executable, "-B", "-m", "unittest", "-v", "test_qbx.py")
    require(re.search(r"^Ran 6 tests? in ", web, re.M) and web.rstrip().endswith("\nOK"), WEB)
    wallet = run(target / WEB, env, "node", source / "test/kit-wallet.mjs")
    require("4 rejected edits" in wallet, "Web 0.5 ML-DSA-87")
    for test in ("trial-clock", "lab-verify"):
        output = run(source, env, sys.executable, "-B", f"test/{test}.py")
        require(re.search(r"^Ran 6 tests in ", output, re.M) and output.rstrip().endswith("\nOK"), test)
    for check in ("verify-candidate", "verify-rehearsal", "difficulty"):
        run(source, env, sys.executable, "-B", f"review/{check}.py")
    review = run(source, env, "node", "--test", "--test-concurrency=1",
                 "test/candidate.test.mjs", "test/candidate-rehearsal.test.mjs", "test/difficulty.test.mjs")
    return {"webTests": 6, "walletEditsRejected": 4, "launcherTests": 12, "reviewTests": node_count(review, 1, 21)}


def verify(source, versions):
    require(versions in ([6], [7], [6, 7]), "Core")
    target = source.parent / "checked"
    unpack_kits(source / "public", target)
    env = environment(target)
    result = {"archives": len(KITS), "cores": {}}
    def interrupted(*_):
        raise RuntimeError("Interrupted / 验证中断")
    handlers = {sig: signal.signal(sig, interrupted)
                for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
    try:
        result.update(common(source, target, env))
        for version in versions:
            folder = target / CORE[version]
            run(folder, env, "sha256sum", "--check", "--quiet", "SHA256SUMS")
            tests = sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*.test.mjs"))
            if version == 6:
                script = (folder / "check.mjs").read_text()
                require(len(tests) >= 19 and all(f'"{name}"' in script for name in tests), CORE[6])
                log = run(folder, env, "node", "check.mjs", "--full", timeout=600)
                require("QBX local checks passed" in log and '"independentReplay": true' in log
                        and '"recovered": true' in log, CORE[6])
                count = node_count(log, 4, 92)
            else:
                require(len(tests) >= 20, CORE[7])
                doctor = run(folder, env, "node", "qbx7.mjs", "doctor")
                log = run(folder, env, "node", "--test", "--test-concurrency=1", *tests, timeout=600)
                count = node_count(log, 1, 102)
            info = log if version == 6 else doctor
            require(f'"network": "QBX-devnet-v{version}"' in info and '"signVerify": "ML-DSA-87 OK"' in info,
                    CORE[version] + " doctor")
            result["cores"][version] = count
        return result
    finally:
        for sig, previous in handlers.items():
            signal.signal(sig, previous)
