"""Recompute the entire synthetic proposal rehearsal in Python, using no node or JS input."""
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
PIN = "b20ca113199609d7146ec01bb0e0df592833453c078def61dc57c35d820adc5e"
START = 1 << 488
SPACE = 1 << 512
ERA = 12_600_000
COIN = 100_000_000


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate field / 重复字段")
    return result


def pack(x):
    return json.dumps(x, separators=(",", ":"), allow_nan=False).encode("ascii")


def total(height):
    # Independent group decomposition handles the final two fork snapshots.
    periods, partial = divmod(height, ERA)
    paid = sum((50*COIN >> i) * 210_000 for i in range(min(periods, 33)))
    rate = 50*COIN >> periods
    groups, rem = divmod(partial, 60)
    return paid + groups * rate + rem * rate // 60


def calculate(name, phases):
    sha = hashlib.sha256()
    t, height, work, elapsed = START, 0, 0, 0
    segments = []
    for count, a, b in phases:
        times, limit = [], 0
        for _ in range(count):
            if t == 2**492:
                limit += 1
            weight = 120 * (SPACE // t)
            exact, rem = divmod(10 * weight * b, a * 2**24)
            span = max(120, exact + int(2 * rem >= a * 2**24))
            times.append(span)
            elapsed += span
            work += weight
            height += 120
            trial = min(2*t, max(t//2, (t * span) // 1200))
            t = max(2**256, min(2**492, trial))
            # All simulated windows end at a whole reward group within era zero.
            issued = height//60 * 50 * COIN
            sha.update(f"{height},{elapsed},{work},{t},{issued}\n".encode("ascii"))
        segments.append(dict(windows=count, rate=[a,b], first=list(map(str,times[:8])),
                             last=str(times[-1]), atLimit=limit,
                             onTime=sum(abs(n-1200) <= 12 for n in times), next=f"{t:0128x}"))
    return dict(name=name, height=str(height), seconds=str(elapsed), chainWork=str(work),
                issued=str(total(height)), segments=segments, sha256=sha.hexdigest())


def fork(boundary):
    start = boundary - 60
    initial = total(start)

    def branch(tag, length, before, frequency):
        height = start + length
        # The window includes 60 reference intervals from the common history.
        target = START * (600 + before * 60) // 1200
        work = (boundary << 24) + (length - 60) * (SPACE // target)
        count = length // frequency
        fees = (100 + 2 * len(pack(["pay",tag * 64,COIN]))) * count
        paid = count * COIN
        issued = total(height)
        return dict(id=f"{2*height + (tag=='b'):0128x}", height=str(height), work=str(work),
                    next=f"{target:0128x}", applied=str(count), fees=str(fees),
                    producer=str(issued-initial+fees), sender=str(initial-paid-fees),
                    receiver=str(paid), issued=str(issued), postBoundarySubsidy=str(issued-total(boundary)))

    left, right = branch("a",150,20,2), branch("b",140,5,5)
    rank = lambda branch: (-int(branch["work"]), branch["id"])
    return dict(boundary=str(boundary), fork=str(start), pool=str(initial), old=left, replacement=right,
                selected="replacement" if rank(right) < rank(left) else "old")


def verify(report):
    expected = dict(scope="synthetic-review", mainnetReady=False, rulesSHA256=PIN, histories=[
        calculate("reference", [(26_280,1,1)]),
        calculate("steps", [(4380,a,b) for a,b in [(1,1),(3,2),(1,3),(8,1),(1,8),(1,1)]]),
        calculate("slow", [(8760,1,n) for n in (1,64,1)]),
    ], forks=[fork(ERA),fork(ERA*33)])
    if pack(report) != pack(expected):
        raise ValueError("Mismatch / 结果不一致")


if __name__ == "__main__":
    try:
        if sys.argv[1:] not in ([], ["-"]):
            raise ValueError("Usage / 用法 — python3 -B review/verify-rehearsal.py [-]")
        data = sys.stdin.buffer.read() if len(sys.argv)>1 else (HERE/"rehearsal.json").read_bytes()
        verify(json.loads(data,object_pairs_hook=unique))
    except (ValueError,TypeError,OSError) as exc:
        sys.exit(f"Review failed / 核对失败 — {exc}")
    print("PASS / 通过 — 78,840 synthetic windows, two forks / 78,840 个模拟窗口，两次分叉")
