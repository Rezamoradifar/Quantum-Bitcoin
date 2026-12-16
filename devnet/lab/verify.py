"""Replay a QBX private devnet JSONL export without importing the Node implementation."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

# The caller selects the profile. Never trust the export to select its own rules.
PROFILE = os.environ.get("QBX_PROFILE", "standard")
TIMING = {"standard": (600, 120), "capacity": (600, 120), "rapid": (30, 6), "velocity": (10, 2)}
SUFFIX = "" if PROFILE == "standard" else "-" + PROFILE
SPACING, FUTURE = TIMING.get(PROFILE, (0, 0))  # replay rejects unknown profiles before reading any data.
WINDOW = 16
TARGET = SPACING * (WINDOW - 1)
CHAIN = "QBX-devnet-v6" + SUFFIX
CONTRACTS = False
MAX_TX, MAX_BLOCK = (64, 960 * 1024) if SUFFIX else (32, 480 * 1024)
UNIT = 100_000_000
CAP = 21_000_000 * UNIT
SPKI = bytes.fromhex("30820a32300b060960864801650304031303820a2100")


def require(ok, what):
    if not ok:
        raise ValueError(what)


def number(n):
    return type(n) is int and 0 <= n < 2**53


def is_hex(s, length):
    return isinstance(s, str) and len(s) == length and re.fullmatch("[0-9a-f]+", s)


def packed(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def sha(obj):
    return hashlib.sha3_256(packed(obj)).hexdigest()


def long_hash(obj):
    return hashlib.sha3_512(packed(obj)).hexdigest()


def root(ids):
    if not ids:
        return sha([CHAIN, "empty"])
    layer = [sha([CHAIN, "leaf", i]) for i in ids]
    while len(layer) > 1:
        if len(layer) % 2:
            layer.append(layer[-1])
        layer = [sha([CHAIN, "node", a, b]) for a, b in zip(layer[::2], layer[1::2])]
    return layer[0]


def check_payment(t, folder, accounts, state, height):
    if CONTRACTS:
        import vmverify
        require(set(t)=={"chain","pub","action","fee","nonce","sig"}, "action fields")
        pub, n, sig, a, fee = (t[k] for k in ("pub","nonce","sig","action","fee"))
        require(t["chain"]==CHAIN and is_hex(pub,5184) and is_hex(sig,9254) and number(n),"action")
        cost = vmverify.validate(a,fee,len(packed(a)))
        sender=sha([CHAIN,"address",pub])
        require(sender in accounts and accounts[sender]['nonce']==n and cost<=accounts[sender]['balance']<=CAP,"sender")
        body=[CHAIN,"action",pub,a,fee,n]
        verify_sig(folder,pub,body,sig)
        tx=sha(body+[sig])
        accounts[sender]['balance']-=cost
        accounts[sender]['nonce']+=1
        vmverify.apply(a,sender,tx,height,accounts,state)
        return tx
    require(set(t) == {"chain", "pub", "to", "nonce", "amount", "sig"}, "fields")
    pub, to, n, value, sig = (t[k] for k in ("pub", "to", "nonce", "amount", "sig"))
    require(t["chain"] == CHAIN and is_hex(pub, 5184) and is_hex(to, 64), "address")
    require(is_hex(sig, 9254) and number(n) and number(value) and 0 < value <= CAP, "payment")
    sender = sha([CHAIN, "address", pub])
    require(sender != to and sender in accounts, "sender")
    previous = accounts[sender]
    require(n == previous["nonce"] and value <= previous["balance"], "balance or nonce")
    body = [CHAIN, "payment", pub, to, value, n]
    verify_sig(folder,pub,body,sig)
    previous["nonce"] += 1
    previous["balance"] -= value
    accounts.setdefault(to, {"balance": 0, "nonce": 0})["balance"] += value
    return sha(body + [sig])


def verify_sig(folder,pub,body,sig):
    (folder / "pub.der").write_bytes(SPKI + bytes.fromhex(pub))
    (folder / "msg").write_bytes(packed(body))
    (folder / "sig").write_bytes(bytes.fromhex(sig))
    result = subprocess.run(
        ["openssl", "pkeyutl", "-verify", "-rawin", "-pubin", "-keyform", "DER",
         "-inkey", "pub.der", "-in", "msg", "-sigfile", "sig"],
        cwd=folder, capture_output=True, timeout=10,
    )
    require(result.returncode == 0, "ML-DSA-87 verification")


def unique_fields(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate field / 字段重复")
    return result


def read_point(path):
    with open(path, "rb") as f:
        data = f.read(1025)
    require(len(data) <= 1024, "checkpoint too large / 检查点文件过大")
    point = json.loads(data, object_pairs_hook=unique_fields)
    require(isinstance(point, dict) and set(point) == {"format", "network", "height", "hash"}
            and point["format"] == "QBX-checkpoint-1" and point["network"] == CHAIN
            and number(point["height"]) and is_hex(point["hash"], 128),
            "invalid checkpoint / 检查点无效")
    return point["height"], point["hash"]


def replay(source, checkpoints=(), tip=None):
    require(PROFILE in TIMING, "unknown QBX_PROFILE / 未知的 QBX_PROFILE")
    require(len(checkpoints) + int(tip is not None) <= 32, "too many checkpoints / 检查点过多")
    pins = {}
    for path in checkpoints:
        h, digest = read_point(path)
        require(pins.setdefault(h, digest) == digest, "conflicting checkpoints / 检查点冲突")
    if tip is not None:
        tip_height, digest = read_point(tip)
        require(pins.setdefault(tip_height, digest) == digest, "conflicting checkpoints / 检查点冲突")

    def confirm(h, digest):
        if h in pins:
            require(pins[h] == digest, f"checkpoint mismatch / 检查点不匹配 ({h})")

    current = long_hash([CHAIN, "genesis", 1, CAP, 210000, 50 * UNIT, WINDOW, SPACING, FUTURE,
                         12, 10, 16, MAX_TX, MAX_BLOCK, "ML-DSA-87", "SHA3-512"] + (["QBX-VM1","fees-1"] if CONTRACTS else []))
    meta = json.loads(source.readline(8192), object_pairs_hook=unique_fields)
    require(meta["network"] == CHAIN and meta["genesis"] == current and number(meta["height"]), "genesis")
    require(all(h <= meta["height"] for h in pins), "checkpoint beyond export / 检查点超出导出范围")
    if tip is not None:
        require(tip_height == meta["height"], "tip height mismatch / 链顶高度不匹配")
    confirm(0, current)
    accounts, state = {}, {}
    height = transactions = work = supply = timestamp = 0
    bits = 12
    with tempfile.TemporaryDirectory() as tmp:
        while line := source.readline(MAX_BLOCK + 2):
            require(len(line) <= MAX_BLOCK + 1 and line.endswith(b"\n"), "block size")
            b = json.loads(line, object_pairs_hook=unique_fields)
            height += 1
            require(set(b) == {"chain", "prev", "height", "time", "bits", "miner", "txs", "root", "nonce"}, "block fields")
            require(b["chain"] == CHAIN and b["prev"] == current and number(b["height"]) and b["height"] == height, "sequence")
            require(number(b["time"]) and timestamp < b["time"] <= int(time.time()) + FUTURE, "clock")
            require(number(b["bits"]) and b["bits"] == bits and number(b["nonce"]) and is_hex(b["miner"], 64), "header")
            txs = b["txs"]
            require(isinstance(txs, list) and len(txs) <= MAX_TX, "block count")
            timestamp = b["time"]
            ids = [check_payment(t, Path(tmp), accounts,state,height) for t in txs]
            require(root(ids) == b["root"], "transaction tree")
            transactions += len(ids)
            current = long_hash([CHAIN, "block", height, current, timestamp, bits, b["miner"], len(txs), b["root"], b["nonce"]])
            require(int(current, 16) < 1 << (512 - bits), "proof")
            confirm(height, current)
            work += 1 << bits
            if (height - 1) % WINDOW == 0:
                start = timestamp
            if height % WINDOW == 0:
                elapsed = timestamp - start
                bits = max(10, min(16, bits + (2 * elapsed < TARGET) - (elapsed > 2 * TARGET)))
            reward = (50 * UNIT) >> ((height - 1) // 210000)
            fees = sum(t["fee"] for t in txs) if CONTRACTS else 0
            accounts.setdefault(b["miner"], {"balance": 0, "nonce": 0})["balance"] += reward+fees
            supply += reward
    require(meta["height"] == height and meta["hash"] == current, "incomplete chain")
    require(sum(s["balance"] for s in accounts.values()) + sum(s["balance"] for s in state.values()) == supply <= CAP, "supply")
    result = dict(height=height, hash=current, work=work, transactions=transactions, supply=supply, accounts=accounts)
    if CONTRACTS: result["contracts"]=state
    if pins:
        result.update(checkedHeights=sorted(pins), tipPinned=tip is not None)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("export")
    parser.add_argument("--checkpoint", action="append", default=[], metavar="FILE",
                        help="Require a matching ancestor or tip / 核对祖先区块或链顶")
    parser.add_argument("--tip", action="append", default=[], metavar="FILE",
                        help="Require an exact tip match / 精确核对链顶")
    parser.add_argument("--contracts",action="store_true",help="Core 0.7 only / 仅限 0.7 版")
    args = parser.parse_args()
    CONTRACTS = args.contracts
    if CONTRACTS:
        CHAIN = "QBX-devnet-v7" + SUFFIX
    if len(args.tip) > 1:
        parser.error("only one --tip allowed / 只能指定一个链顶")
    try:
        with open(args.export, "rb") as f:
            print(json.dumps(replay(f, args.checkpoint, args.tip[0] if args.tip else None), sort_keys=True))
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"Verification failed / 验证失败 ({error})")
