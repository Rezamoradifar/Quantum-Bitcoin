"""One offline, pin-authorized Core switch or recovery for a stopped test node."""
import argparse
import contextlib
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile


class Refused(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Refused(message)


def regular(file):
    return stat.S_ISREG(file.lstat().st_mode)


def flush(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def sha(path):
    digest = hashlib.sha256()
    require(regular(path), "Expected a file / 需要普通文件")
    with path.open("rb") as stream:
        for buf in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(buf)
    return digest.hexdigest()


def read_kit(archive, pin, version):
    require(regular(archive) and archive.stat().st_size <= 16 * 1024**2,
            "Expected a local Core ZIP / 需要本地核心压缩包")
    raw = archive.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == pin, "Wrong ZIP digest / 压缩包摘要不符")
    prefix = f"QBX-Core-0.{version}.0/"
    files = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries = z.infolist()
        require(len(entries) <= 256 and sum(x.file_size for x in entries) <= 32 * 1024**2,
                "Kit too large / 软件包过大")
        for item in entries:
            name = item.filename[len(prefix):]
            require(item.filename.startswith(prefix) and stat.S_ISREG(item.external_attr >> 16)
                    and re.fullmatch(r"(?:(?:test|examples)/)?[A-Za-z0-9_@-][A-Za-z0-9_@.-]{0,127}", name)
                    and name not in files and item.file_size > 0,
                    "Unexpected Core version or file / 核心版本或文件不符")
            files[name] = z.read(item)
    manifest = "".join(hashlib.sha256(data).hexdigest() + "  " + name + "\n"
                       for name, data in sorted(files.items()) if name != "SHA256SUMS")
    require(files.get("SHA256SUMS") == manifest.encode() and f"qbx{version}.mjs" in files
            and ("qbx7.mjs" in files) == (version == "7"),
            "Invalid kit inventory / 软件包清单无效")
    return files


def verify_kit(kit, files):
    require(stat.S_ISDIR(kit.lstat().st_mode), "Invalid kit directory / 软件包目录无效")
    seen = set()
    for path in kit.rglob("*"):
        if path in (kit / "test", kit / "examples") and stat.S_ISDIR(path.lstat().st_mode):
            continue
        name = path.relative_to(kit).as_posix()
        require(regular(path) and name in files and path.stat().st_size == len(files[name])
                and path.read_bytes() == files[name], "Installed kit changed / 已安装的软件包发生变化")
        seen.add(name)
    require(seen == set(files), "Incomplete kit / 软件包不完整")


def current(store):
    path = store / "current"
    if not os.path.lexists(path):
        return None
    target = os.readlink(path)
    require(re.fullmatch(r"run-[a-zA-Z0-9_-]+", target)
            and stat.S_ISDIR((store / target).lstat().st_mode),
            "Invalid release pointer / 版本指针无效")
    return store / target


def switch(store, previous, stage):
    # Preflight and replay have already succeeded. One rename selects both the
    # executable tree and its backup. A failed directory sync restores the link.
    link = store / "current"
    (stage / "next").symlink_to(stage.name)
    if previous:
        (stage / "prior").symlink_to(previous.name)
    flush(stage)
    flush(store)
    require(current(store) == previous, "Active release changed / 当前版本已变化")
    os.replace(stage / "next", link)
    try:
        flush(store)
    except OSError:
        if previous:
            os.replace(stage / "prior", link)
        else:
            link.unlink()
        flush(store)
        raise
    if previous:
        # The prior directory remains available. Its temporary rollback link
        # was prepared before switching to avoid needing space on failure.
        with contextlib.suppress(OSError):
            (stage / "prior").unlink()


def stopped(node):
    require(not any(os.path.lexists(node / ("ledger.sqlite" + suffix))
                    for suffix in ("-wal", "-shm", "-journal")),
            "Stop the peer cleanly first / 请先正常停止节点")


@contextlib.contextmanager
def locked_ledger(node):
    stopped(node)
    path = node / "ledger.sqlite"
    require(regular(path) and path.stat().st_nlink == 1,
            "Expected a stopped ledger / 需要已停止的账本")
    with path.open("r+b") as db:
        # Keep the entire SQLite pending/reserved/shared byte range until the
        # switch finishes. Do not separately open/close this inode while locked.
        fcntl.lockf(db, fcntl.LOCK_EX | fcntl.LOCK_NB, 512, 0x40000000)
        stopped(node)
        yield db


# Rehearse a writable open only on a private clone. The pinned kit must replay
# both the pre-upgrade data and the migrated clone and verify its own snapshot.
PREFLIGHT = """
import {setEnvironmentData} from "node:worker_threads";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createSecureContext} from "node:tls";
const [v, node, clone, backup] = process.argv.slice(1);
setEnvironmentData("qbx-devnet", Number(v));
const {loadConfig} = await import("./identity.mjs");
const {Ledger} = await import("./ledger.mjs");
const {Peer} = await import("./peer.mjs");
assert.equal(typeof Peer, "function");
const cfg = loadConfig(node);
createSecureContext(cfg.tls);
const before = new Ledger(clone, true);
let report, ids;
try {
  report = before.verifiedAtOpen;
  ids = before.inventory();
} finally { before.close(); }
const after = new Ledger(clone);
try {
  assert.deepEqual(after.audit(), report);
  assert.deepEqual(after.inventory(), ids);
  const snapshot = after.backup(backup);
  console.log(JSON.stringify({chain:report.chain, height:report.head.height,
    hash:report.head.id, transactions:report.transactions, pending:report.pending,
    queueSha256:createHash("sha256").update(JSON.stringify(ids)).digest("hex"),
    backupSha256:snapshot.sha256}));
} finally { after.close(); }
"""


def run(kit, profile, *args):
    env = {"PATH": os.environ["PATH"], "QBX_PROFILE": profile}
    result = subprocess.run(["node", *args], cwd=kit, stdin=subprocess.DEVNULL,
                            capture_output=True, timeout=300, env=env)
    require(result.returncode == 0, "Core validation failed / 核心验证失败")
    return json.loads(result.stdout)


def apply(node, store, old, prior, files, args, version, profile, config_sha):
    same = prior and prior["zipSha256"] == args.sha256
    require(same or (prior["zipSha256"] if prior else None) == args.from_sha256,
            "Check the previous ZIP pin / 请核对上一版压缩包摘要")
    with locked_ledger(node) as db:
        source = hashlib.sha256()
        for buf in iter(lambda: db.read(1024 * 1024), b""):
            source.update(buf)
        if same:
            verify_kit(old / "kit", files)
            require(sha(old / "backup.sqlite") == prior["backupSha256"],
                    "Backup changed / 备份已变化")
            if prior["sourceSha256"] == source.hexdigest():
                return dict(prior, status="unchanged")
        require(shutil.disk_usage(store).free >= 16 * 1024**2 + sum(map(len, files.values()))
                + 3 * os.fstat(db.fileno()).st_size, "Insufficient space / 磁盘空间不足")
        stage = Path(tempfile.mkdtemp(prefix="run-", dir=store))
        try:
            kit = stage / "kit"
            kit.mkdir()
            for name, data in files.items():
                target = kit / name
                target.parent.mkdir(exist_ok=True)
                with target.open("xb") as out:
                    out.write(data)
                flush(target)
            for subdir in sorted({(kit / name).parent for name in files} - {kit}):
                flush(subdir)
            flush(kit)
            backup = stage / "backup.sqlite"
            with tempfile.TemporaryDirectory(dir=stage) as tmp:
                clone = Path(tmp) / "ledger.sqlite"
                db.seek(0)
                with clone.open("xb") as out:
                    shutil.copyfileobj(db, out)
                require(sha(clone) == source.hexdigest(), "Copy mismatch / 副本不符")
                audit = run(kit, profile, "--input-type=module", "-e", PREFLIGHT,
                            version, str(node), str(clone), str(backup))
            verify_kit(kit, files)
            require(sha(backup) == audit["backupSha256"], "Backup mismatch / 备份不符")
            flush(backup)
            record = dict(audit, zipSha256=args.sha256, configSha256=config_sha,
                          sourceSha256=source.hexdigest(), mainnetReady=False)
            (stage / "record.json").write_text(json.dumps(record) + "\n")
            flush(stage / "record.json")
            stopped(node)
            require(sha(node / "config.json") == config_sha
                    and os.path.samestat(os.fstat(db.fileno()), (node / "ledger.sqlite").lstat()),
                    "Node changed / 节点已变化")
            switch(store, old, stage)
            return dict(record, status="refreshed" if same else "activated")
        finally:
            # Never discard a generation that the current pointer could name.
            if current(store) != stage:
                shutil.rmtree(stage)


def main(args):
    os.umask(0o077)
    require(stat.S_ISDIR(args.node.lstat().st_mode), "Expected node folder / 需要节点目录")
    node = args.node.resolve()
    for name in ("config.json", "transport.pem", "transport.key", "ca.pem"):
        require(regular(node / name), "Check the node identity / 请核对节点身份")
    config_sha = sha(node / "config.json")
    config = json.loads((node / "config.json").read_bytes())
    match = re.fullmatch(r"QBX-devnet-v([67])(?:-(capacity|rapid|velocity))?", config["network"])
    require(match and all(p["host"] == "127.0.0.1" for p in config["peers"].values()),
            "Local test peers only / 仅支持本机测试节点")
    version, profile = match[1], match[2] or "standard"
    files = read_kit(args.zip, args.sha256, version)
    store = node / ".qbx-update"
    store.mkdir(mode=0o700, exist_ok=True)
    require(stat.S_ISDIR(store.lstat().st_mode), "Invalid storage / 存储目录无效")
    with contextlib.ExitStack() as stack:
        lock = os.open(store, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        stack.callback(os.close, lock)
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        old = current(store)
        prior = json.loads((old / "record.json").read_bytes()) if old else None
        require(not old or (prior and prior["configSha256"] == config_sha),
                "Node configuration changed / 节点配置已变化")
        if args.action == "apply":
            return apply(node, store, old, prior, files, args, version, profile, config_sha)
        require(old and prior["zipSha256"] == args.sha256
                and prior["backupSha256"] == args.backup_sha256,
                "Check both recovery pins / 请核对两项恢复摘要")
        verify_kit(old / "kit", files)
        stopped(node)
        require(not os.path.lexists(node / "ledger.sqlite"),
                "Recovery needs an empty ledger path / 恢复位置必须为空")
        backup = old / "backup.sqlite"
        require(sha(backup) == args.backup_sha256, "Backup changed / 备份已变化")
        audit = run(old / "kit", profile, f"qbx{version}.mjs", "restore",
                    str(node), str(backup), args.backup_sha256)
        return dict(status="recovered", chain=audit["chain"], height=audit["head"]["height"],
                    hash=audit["head"]["id"], transactions=audit["transactions"],
                    pending=audit["pending"], backupSha256=args.backup_sha256,
                    zipSha256=args.sha256, mainnetReady=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    for action in ("apply", "recover"):
        op = sub.add_parser(action)
        op.add_argument("node", type=Path)
        op.add_argument("zip", type=Path)
        op.add_argument("--sha256", required=True)
        if action == "apply":
            op.add_argument("--from-sha256")
        else:
            op.add_argument("--backup-sha256", required=True)
    try:
        print(json.dumps(main(parser.parse_args())))
    except (Refused, OSError, subprocess.SubprocessError, KeyError, TypeError, ValueError,
            AttributeError, RuntimeError, zipfile.BadZipFile) as error:
        print(str(error) if isinstance(error, Refused) else
              "Update stopped. Check local files and locks / 操作已停止，请检查本地文件和锁",
              file=sys.stderr)
        sys.exit(1)
