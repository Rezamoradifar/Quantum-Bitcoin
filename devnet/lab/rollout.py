"""One rolling update for a paused test roster / 本机测试节点滚动升级。"""
import argparse
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import time
import zipfile

import upgrade
from upgrade import Refused, require

HERE = Path(__file__).resolve().parent
ERRORS = (Refused, OSError, subprocess.SubprocessError, KeyError, TypeError, ValueError,
          AttributeError, RuntimeError, zipfile.BadZipFile)
CONTROL = "Fleet check failed / 集群核验失败"
IDENTITY = "Roster changed / 节点名册发生变化"
INSTALL = "Check pinned installations / 请检查已核验的安装包"

# Probe from this trusted supervisor, never from a candidate's own health script.
# Each authenticated local control socket must correspond to its roster name.
PROBE = """
import { setEnvironmentData } from "node:worker_threads";
import { createHash } from "node:crypto";
import { basename } from "node:path";
const [v, ...nodes] = process.argv.slice(1);
setEnvironmentData("qbx-devnet", Number(v));
const { call } = await import("./peer.mjs");
const { CHAIN } = await import("./protocol.mjs");
const digest = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
async function sample(dir) {
  const name = basename(dir);
  const a = await call(dir, {cmd:"inspect",history:false}, 3000);
  if (a.node !== name || a.network !== CHAIN || a.stats.errors || a.lastError ||
      a.pending !== a.ids.length || a.peers.some(p=>p.tls !== "TLSv1.3")) return null;
  const peers = a.peers.map(p=>p.id);
  if (nodes.some(n => dir !== n && !peers.includes(basename(n)))) return null;
  const b = await call(dir,{cmd:"audit"},120000);
  if (b.chain !== CHAIN || b.head.id !== a.head.id || b.pending !== a.pending) return null;
  return {chain:b.chain,hash:b.head.id,height:b.head.height,pending:b.pending,
    transactions:b.transactions,queueSha256:digest(a.ids),pool:digest([...a.ids].sort()),
    accounts:b.accounts,supply:b.head.supply};
}
console.log(JSON.stringify(await Promise.all(nodes.map(n=>sample(n).catch(()=>null)))));
"""


def fingerprint(node):
    return tuple(upgrade.sha(node / file)
                 for file in ("config.json", "transport.pem", "transport.key", "ca.pem"))


def roster(root):
    def config(node):
        require(stat.S_ISDIR(node.lstat().st_mode) and upgrade.regular(node / "config.json"), IDENTITY)
        return json.loads((node / "config.json").read_bytes())

    first = config(root / "node1")
    peers = first["peers"]
    names = [f"node{i+1}" for i in range(len(peers))]
    require(3 <= len(names) <= 16 and set(peers) == set(names)
            and all(p["host"] == "127.0.0.1" for p in peers.values())
            and len({p["port"] for p in peers.values()}) == len(names),
            "Use 3–16 loopback peers / 请使用 3 至 16 个本机节点")
    nodes = [root / name for name in names]
    for node in nodes:
        c = config(node)
        require(c["id"] == node.name and c["discover"] is True and
                all(first.get(k) == c.get(k) for k in ("genesis", "network", "transport", "peers")),
                IDENTITY)
        control = node / "control.json"
        if os.path.lexists(control):
            require(upgrade.regular(control) and control.stat().st_nlink == 1, IDENTITY)
    match = re.fullmatch(r"QBX-devnet-v([67])(?:-(capacity|rapid|velocity))?", first["network"])
    require(match, IDENTITY)
    return nodes, match[1], match[2] or "standard"


class Fleet:
    def __init__(self, root, args):
        self.nodes, self.version, self.profile = roster(root)
        self.old, self.new = args.from_sha256, args.sha256
        require(self.old != self.new, "Choose distinct kits / 请选择不同的版本")
        self.paths = {self.old: args.previous, self.new: args.candidate}
        self.kits = {pin: upgrade.read_kit(path, pin, self.version)
                     for pin, path in self.paths.items()}
        self.identities = {node: fingerprint(node) for node in self.nodes}
        self.processes, self.pins, self.baseline = {}, {}, {}
        self.restarts, self.changed, self.reverted = [], [], []
        self.probes = 0

    def select(self, node, pin):
        require(self.identities[node] == fingerprint(node), IDENTITY)
        report = upgrade.main(argparse.Namespace(node=node, action="apply",
                              zip=self.paths[pin], sha256=pin, from_sha256=self.pins.get(node)))
        self.pins[node] = pin
        fields = ("chain", "height", "hash", "transactions", "pending", "queueSha256")
        state = {k: report[k] for k in fields}
        require(state == self.baseline.setdefault(node, state), CONTROL)

    def start(self, node):
        require(node not in self.processes and self.identities[node] == fingerprint(node), IDENTITY)
        require(upgrade.regular(node / "ledger.sqlite"), INSTALL)
        active = upgrade.current(node / ".qbx-update")
        require(active, INSTALL)
        kit = active / "kit"
        upgrade.verify_kit(kit, self.kits[self.pins[node]])
        self.processes[node] = subprocess.Popen(
            ["node", f"qbx{self.version}.mjs", "serve", str(node)],
            cwd=kit, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            env={"PATH": os.environ["PATH"], "QBX_PROFILE": self.profile},
            start_new_session=True)

    def stop(self, node):
        p = self.processes.get(node)
        if p is None:
            return
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(timeout=15)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
                raise Refused("Unclean exit / 节点异常退出")
        del self.processes[node]

    def check(self, nodes):
        # Wait for the mesh. Reject an unexpected checkpoint or queue immediately.
        end = time.monotonic() + 30
        while True:
            require(all(self.processes[n].poll() is None for n in nodes), CONTROL)
            self.probes += 1
            samples = upgrade.run(HERE, self.profile, "--input-type=module", "-e", PROBE,
                                  self.version, *map(str, nodes))
            if len(samples) == len(nodes) and all(samples):
                for node, s in zip(nodes, samples):
                    require(all(s[k] == v for k, v in self.baseline[node].items()), CONTROL)
                    require(all(s[k] == samples[0][k] for k in ("pool", "supply", "accounts")), CONTROL)
                    require(self.processes[node].poll() is None, CONTROL)
                return
            require(time.monotonic() < end, CONTROL)
            time.sleep(.2)

    def bootstrap(self):
        # Validate all existing selections and stopped ledgers before any process starts.
        for n in self.nodes:
            with upgrade.locked_ledger(n):
                pass
            store = n / ".qbx-update"
            if os.path.lexists(store):
                require(stat.S_ISDIR(store.lstat().st_mode), INSTALL)
            path = upgrade.current(store)
            if path:
                pin = json.loads((path / "record.json").read_bytes())["zipSha256"]
                require(pin in self.kits, INSTALL)
                self.pins[n] = pin
        for n in self.nodes:
            self.select(n, self.pins.get(n, self.old))
        require(len({(s["height"], s["hash"], s["transactions"], s["pending"], s["queueSha256"])
                     for s in self.baseline.values()}) == 1, CONTROL)
        for n in self.nodes:
            self.start(n)
        self.check(self.nodes)

    def change(self, node, pin):
        self.stop(node)
        self.check([n for n in self.nodes if n != node])
        self.select(node, pin)
        self.start(node)
        self.check(self.nodes)

    def observe(self, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            down = [n for n, p in self.processes.items() if p.poll() is not None]
            if down:
                require(len(down) == 1 and not self.restarts, CONTROL)
                node = down[0]
                self.stop(node)
                self.check([n for n in self.nodes if n != node])
                # The pinned peer handles its own SQLite WAL recovery. Never
                # remove side files or substitute a backup for live history.
                self.start(node)
                self.check(self.nodes)
                self.restarts.append(node.name)
            time.sleep(.2)
        self.check(self.nodes)

    def execute(self, seconds):
        try:
            self.bootstrap()
            attempted = []
            try:
                for n in self.nodes:
                    if self.pins[n] == self.new:
                        continue
                    attempted.append(n)
                    self.change(n, self.new)
                    self.changed.append(n.name)
                self.observe(seconds)
            except ERRORS:
                # Restore software only. Checkpoint or schema incompatibility
                # stops the operation instead of automatically replacing data.
                for n in reversed(attempted):
                    self.change(n, self.old)
                    self.reverted.append(n.name)
                self.check(self.nodes)
                return self.report("rolled-back")
            return self.report("updated" if self.changed else "unchanged")
        finally:
            failed = False
            for n in list(self.processes):
                try:
                    self.stop(n)
                except ERRORS:
                    failed = True
            require(not failed, "Check shutdown / 请检查关闭状态")

    def report(self, status):
        require(all(fingerprint(n) == self.identities[n] for n in self.nodes), IDENTITY)
        return dict(status=status, nodes=len(self.nodes), mainnetReady=False,
                    updated=self.changed, reverted=self.reverted, recovered=self.restarts,
                    probes=self.probes, pins={n.name:pin for n, pin in self.pins.items()},
                    **self.baseline[self.nodes[0]])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("previous", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--from-sha256", required=True)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--observe", type=int, default=5)
    args = parser.parse_args()
    require(0 <= args.observe <= 3600, "Invalid observation time / 观察时间无效")
    os.umask(0o077)
    with contextlib.ExitStack() as stack:
        lock = os.open(args.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        stack.callback(os.close, lock)
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        result = Fleet(args.root.resolve(), args).execute(args.observe)
    print(json.dumps(result))
    return 2 if result["status"] == "rolled-back" else 0


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        sys.exit(main())
    except (KeyboardInterrupt, *ERRORS) as error:
        print(str(error) if isinstance(error, Refused) else
              "Rollout stopped. Review local state / 滚动升级已停止，请检查本机状态", file=sys.stderr)
        sys.exit(1)
