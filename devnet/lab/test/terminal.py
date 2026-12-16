"""Exercise the actual hidden CLI prompt on a private pseudo-terminal."""
import json
import os
import pty
import secrets
import select
import subprocess
import sys
import time
from pathlib import Path

NODE, CLI, DIR, FILE = sys.argv[1:]
pw = secrets.token_hex(18).encode()


def hidden(args, rounds):
    master, slave = pty.openpty()
    try:
        proc = subprocess.Popen([NODE, CLI] + args, stdin=slave, stderr=slave, stdout=subprocess.PIPE)
        try:
            until = time.monotonic() + 12
            output = b""
            for token in ["测试钱包口令", "请再次输入"][:rounds]:
                while token.encode() not in output:
                    if time.monotonic() >= until or proc.poll() is not None:
                        raise ValueError("interactive prompt unavailable")
                    if select.select([master], [], [], 0.1)[0]:
                        output += os.read(master, 8192)
                os.write(master, pw + b"\n")
            data, _ = proc.communicate(timeout=10)
            while select.select([master], [], [], 0)[0]:
                output += os.read(master, 8192)
            if proc.returncode or pw in output or pw in data:
                raise ValueError("interactive wallet check failed")
            return json.loads(data)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
    finally:
        os.close(master)
        os.close(slave)


def normal(*args):
    return json.loads(subprocess.check_output([NODE, CLI, *args], timeout=20))


address = hidden(["wallet", FILE], 2)["address"]
if normal("address", FILE)["address"] != address or Path(FILE).stat().st_mode & 0o077:
    raise ValueError("local wallet file")
miner = normal("address", FILE)["checked"]
target = normal("check-address", "a" * 64)
if target["checksumVerified"] or not normal("check-address", target["checked"])["checksumVerified"]:
    raise ValueError("address check mismatch")
normal("mine", DIR, miner)
if normal("balance", DIR, miner)["spendable"] <= 0:
    raise ValueError("checked address balance")

if CLI.endswith("qbx7.mjs"):
    request = Path(FILE + ".json")
    request.write_text(json.dumps({"network":"QBX-devnet-v7","action":["token","Orion","ORN",2,123456]}))
    quote = normal("quote",str(request))
    result = hidden(["apply",DIR,FILE,str(request)],1)
    if quote["fee"]!=result["fee"]:
        raise ValueError("fee mismatch")
else:
    result = hidden(["send", DIR, FILE, target["checked"], "1.25000001"], 1)
print(json.dumps({"sender": address, "tx": result["id"]}))
