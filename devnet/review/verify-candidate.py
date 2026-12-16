"""Cross-check the v2 offline model with Python's standard library only."""
import hashlib
import json
from fractions import Fraction
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
EXPECTED = "b20ca113199609d7146ec01bb0e0df592833453c078def61dc57c35d820adc5e"
START, LOW, HIGH = 2**488, 2**256, 2**492
ERA = 12_600_000
FINAL = 33 * ERA
CHECKS = 0


def pack(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode("ascii")


def check(actual, expected, label):
    global CHECKS
    if pack(actual) != pack(expected):
        raise ValueError(f"Mismatch / 不一致 — {label}")
    CHECKS += 1


def unique(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError("Duplicate field / 重复字段")
    return dict(pairs)


def hx(n):
    return format(n, "0128x")


def next_target(t, elapsed):
    factor = min(Fraction(2), max(Fraction(1, 2), Fraction(elapsed, 1200)))
    return min(HIGH, max(LOW, int(t * factor)))


def economics(d):
    # Work in complete legacy subsidy groups plus a final fraction of one.
    rates = [5_000_000_000 // 2**e for e in range(33)]

    def total(height):
        complete, partial = divmod(height, ERA)
        result = sum(rates[:complete]) * 210_000
        if complete < 33:
            groups, slots = divmod(partial, 60)
            result += groups * rates[complete] + int(Fraction(slots, 60) * rates[complete])
        return result

    check(d["boundaries"], [
        dict(era=i, start=str(i*ERA+1), end=str((i+1)*ERA),
             perGroup=str(rate), cumulative=str(total((i+1)*ERA)))
        for i, rate in enumerate(rates)
    ], "subsidy periods")
    check(d["rules"]["scheduledAtoms"], str(total(FINAL)), "supply")
    check(total(FINAL), 2_099_999_997_690_000, "scheduled atoms")
    check(total(365*8640), 262_800_000_000_000, "year at target")
    expected = []
    heights = [0, 1, 2, 3, 59, 60, 61, 3153600, ERA-1, ERA, ERA+1,
               FINAL-1, FINAL, FINAL+1]
    for h, fee in [(h, 0) for h in heights] + [(FINAL+1, 268)]:
        subsidy = total(h) - total(max(0, h-1))
        expected.append(dict(height=str(h), subsidy=str(subsidy), fees=str(fee),
                             producer=str(subsidy+fee), issued=str(total(h)),
                             remaining=str(total(FINAL)-total(h))))
    check(d["vectors"], expected, "payouts")


def timing(d):
    targets = [LOW, START, START+1, HIGH]
    cases = []
    for t in targets:
        for delta in [120, 599, 600, 601, 1199, 1200, 1201, 2399, 2400, 2401, 3600]:
            nxt = next_target(t, delta)
            cases.append(dict(t=hx(t), elapsed=str(delta), next=hx(nxt), work=str(2**512 // nxt)))
    check(d["adjustments"], cases, "retarget")
    check(d["proofs"], [dict(t=hx(t), id=hx(i), **{"pass": i < t})
                        for t in targets for i in [t-1,t,t+1]], "proof limit")
    check(d["times"], [
        dict(parent="1000", time=str(t), now="1000", status=status)
        for t, status in zip([999, 1000, 1001, 1005, 1006, 1010],
                             ["invalid", "invalid", "accept", "accept", "defer", "defer"])
    ], "clock")
    paths = [
        [[119,10],[1,10],[1,10],[119,10],[1,10]],
        [[120,5],[2,10]], [[120,20],[3,10]], [[120,2],[120,30],[120,10]],
    ]
    snapshots = []
    for path in paths:
        times, t, work, points = [1_000_000], START, 0, []
        for n, delta in path:
            for _ in range(n):
                times.append(times[-1] + delta)
                h = len(times) - 1
                work += 2**512 // t
                if h % 120 == 0:
                    t = next_target(t, times[h] - times[h - 120])
            points.append(dict(height=str(h), time=str(times[h]), start=str(times[h//120*120]),
                               work=str(work), next=hx(t)))
        snapshots.append(dict(spacings=path, checkpoints=points))
    check(d["paths"], snapshots, "branch histories")
    x = dict(work=snapshots[1]["checkpoints"][-1]["work"], id=hx(2))
    y = dict(work=snapshots[2]["checkpoints"][-1]["work"], id=hx(1))
    z = dict(work=x["work"], id=hx(1))
    rank = lambda tip: (-int(tip["work"]), tip["id"])
    check(d["forks"], [dict(a=a, b=b, preferA=rank(a)<rank(b))
                       for a,b in [(x,y),(y,x),(z,x),(x,z),(z,z)]], "branch selection")


def charges(d):
    tags = "pay token transfer burn approve spend collection mint move delegate sell list buy cancel deploy call fund"
    check([r["action"][0] for r in d["charges"]], tags.split(), "action set")
    # Controls are synthetic public inputs. Check amounts, not VM execution or signatures.
    for row in d["charges"]:
        action = row["action"]
        size = len(pack(action))
        extra = {"token":1000, "collection":1000, "deploy":1000, "call":640}.get(action[0], 0)
        fee = 100 + 2 * size + extra
        value = action[2] if action[0] in {"pay", "buy", "fund"} else 0
        check(size <= 512 and 0 <= fee+value <= 2_100_000_000_000_000, True, "limits")
        check(row, dict(action=action, bytes=size, fee=str(fee), debit=str(fee+value)), action[0])


def verify(d):
    check(list(d), "rules sha256 boundaries vectors adjustments proofs times paths forks charges".split(), "sections")
    check(d["sha256"], EXPECTED, "pinned proposal")
    check(hashlib.sha256(pack(d["rules"])).hexdigest(), EXPECTED, "rule digest")
    check(d["rules"]["mainnetReady"], False, "private status")
    for field in ("activation", "genesis", "productionTarget", "networkId"):
        check(d["rules"][field], None, field)
    economics(d)
    timing(d)
    charges(d)


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["-"]:
            data = sys.stdin.buffer.read()
        elif not sys.argv[1:]:
            data = (HERE / "consensus-proposal-v2.json").read_bytes()
        else:
            raise ValueError("Usage / 用法 — python3 -B review/verify-candidate.py [-]")
        verify(json.loads(data, object_pairs_hook=unique))
    except (ValueError, KeyError, TypeError, IndexError, OSError) as exc:
        sys.exit(f"Review failed / 核对失败 — {exc}")
    print(f"PASS / 通过 — {CHECKS} checks / 项核对 · review only / 仅供评审")
