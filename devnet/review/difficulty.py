"""Recompute the offline comparison from independent 30-block time segments."""
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import sys

PARENT = "b20ca113199609d7146ec01bb0e0df592833453c078def61dc57c35d820adc5e"
POWER = 2**512
RATES = dict(steady=1, fast=4, sixteenth=Fraction(1,16), thirtySecond=Fraction(1,32),
             sixtyFourth=Fraction(1,64), belowLimit=Fraction(1,128))


def packed(obj):
    return json.dumps(obj, separators=(",", ":"), allow_nan=False).encode()


def unique(items):
    result = dict(items)
    if len(result) != len(items):
        raise ValueError("duplicate key")
    return result


def issuance(h):
    if not 0 <= h < 12_600_000:
        raise ValueError("outside first era")
    return str(h * 5_000_000_000 // 60)


def rate(case, start):
    if case in RATES:
        return RATES[case]
    if case == "recovery":
        return Fraction(1,64) if start < 960 else 1
    if case == "pause":
        return 1
    period = int(case[4:])
    return 2 if (start // period) % 2 else Fraction(1,2)


def adjust(t, elapsed, width, cap):
    candidate = t * elapsed // (width * 10)
    limited = max(t // 2, min(t * 2, candidate))
    return max(2**256, min(cap, limited))


def history(case, width, cap):
    target = 2**488
    clock = work = 0
    trace = sha256()
    spans = []
    first = None
    for start in range(0, 1920, width):
        weight = POWER // target
        delay = 3600 if case == "pause" and start == 600 else 0
        duration = sum(30 * max(1, Fraction(10 * weight, 2**24) / rate(case, i))
                       for i in range(start, start + width, 30))
        span = int(duration + Fraction(1, 2)) + delay
        if span == width * 10 and first is None:
            first = dict(blocksBefore=start, secondsBefore=str(clock))
        clock += span
        work += width * weight
        height = start + width
        target = adjust(target, span, width, cap)
        trace.update(f"{height},{clock},{work},{target},{issuance(height)}\n".encode())
        spans.append(span)
    return dict(scenario=case, height=height, seconds=str(clock), work=str(work),
                issued=issuance(height), first=list(map(str, spans[:8])), last=str(span),
                peak=str(max(spans)), firstGoal=first, onTime=spans.count(width*10),
                trace=trace.hexdigest())


def forks(width, cap):
    def branch(count, step, key):
        t = cap
        work = 0
        windows, extra = divmod(count, width)
        for _ in range(windows):
            work += width * (POWER // t)
            t = adjust(t, step * width, width, cap)
        work += extra * (POWER // t)
        return dict(id=f"{key:0128x}", height=960+count, work=str(work), next=str(t),
                    issued=issuance(960+count))
    paths = dict(longer=branch(240,40,1), shorter=branch(200,1,2))
    winner = max(paths, key=lambda p: (int(paths[p]["work"]), -int(paths[p]["id"], 16)))
    return dict(commonHeight=960, **paths, selected=winner)


def option(name, width, exponent):
    cap = 2**exponent
    rules = dict(name=name, parentSHA256=PARENT, blocks=width, maxPower=exponent,
                 targetSeconds=10, spanClamp=["1/2","2"], activation=None, productionTarget=None)
    cases = [*RATES, "recovery", "pause", "flip30", "flip60", "flip120"]
    return dict(rules=rules, sha256=sha256(packed(rules)).hexdigest(), minWork=str(POWER//cap),
                histories=[history(c,width,cap) for c in cases], fork=forks(width,cap))


if __name__ == "__main__":
    raw = sys.stdin.read() if sys.argv[1:] == ["-"] else Path(__file__).with_suffix(".json").read_text()
    actual = json.loads(raw, object_pairs_hook=unique)
    expected = dict(scope="offline-sensitivity", mainnetReady=False,
                    options=[option("v2",120,492), option("wide120",120,494),
                             option("wide60",60,494), option("wide30",30,494)])
    if packed(actual) != packed(expected):
        sys.exit("Difficulty comparison mismatch")
    print("Verified 4 difficulty profiles, 44 synthetic histories and 4 branch comparisons")
