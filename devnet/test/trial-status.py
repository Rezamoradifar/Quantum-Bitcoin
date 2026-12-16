"""Read-only local trial inspector. Replays saved test blocks with the bundled Python verifier."""
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
GAP = 120_000
# Saved release 42 used the same independent replay code. Never run a
# verifier from a report directory, or attribute its hours to a later build.
PREVIOUS = {
    'QBX-devnet-v6': '15441b1af0e25eaf11b85f788675d6e5bfe8a66fdbb7cdf7cbe33f4aed738852',
    'QBX-devnet-v7': '74ca2fd64b87debaf8f6f90d83651e6be5b16043a993e39465dd40cd0aea2036',
}
VERIFIERS = {
    'verify.py': '51c175f3767472b78086e3907fa665a80927912c340a0676857e5cd81754a32f',
    'vmverify.py': '79bd48bcaa6c29d6f173f0e016cf1aa52654be00294efbc24dd47a9569d77030',
}
# Expected rounds, minimum total duration, checkpoint name by round, success state.
MODES = {
    'smoke': (4, 24_000, {4:'smoke'}, 'smoke-passed'),
    'cycles': (72, 0, {24:'cycles-24',72:'cycles-72'}, 'cycles-passed'),
    '24h': (24, 86_400_000, {24:'24h'}, 'passed'),
    '72h': (72, 259_200_000, {24:'24h',72:'72h'}, 'passed')
}

def require(ok):
    if not ok:
        raise ValueError('Inconsistent trial record / 测试记录不一致')

def read(path, limit=4096):
    require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= limit)
    return path.read_bytes()

def stamp(text):
    require(text.endswith('Z'))
    return round(datetime.fromisoformat(text[:-1]+'+00:00').timestamp()*1000)

def replay(folder, name, row):
    point = json.loads(read(folder/(name+'.json')))
    for key in ('format','started','sha256','network','mode','requestedMs','round','restarts',
                'confirmed','height','elapsedMs','probes','maxProbeGapMs','passedHours'):
        require(point[key] == row[key])
    require(point['stage']=='checkpoint-passed' and point['checkpoint']==name and point['independent'] is True)
    chain = folder/(name+'.jsonl')
    pin = folder/(name+'.pin.json')
    require(hashlib.sha256(read(chain, 12_000_000)).hexdigest()==point['exportSha256'])
    require(hashlib.sha256(read(pin)).hexdigest()==point['pinSha256'])
    args = [sys.executable,'-B',ROOT/'lab/verify.py']
    if row['network']=='QBX-devnet-v7':
        args.append('--contracts')
    result = json.loads(subprocess.check_output([*args,chain,'--tip',pin],
        env={**os.environ,'QBX_PROFILE':'standard'},timeout=90,stderr=subprocess.DEVNULL))
    require(result['tipPinned'] is True and result['hash']==point['tip'] and
            result['height']==row['height'] and result['transactions']==row['confirmed'])
    return result['hash']

def validate(folder, status, *, partial=False):
    mode=status['mode']
    rounds, duration, marks, success=MODES[mode]
    require(status['format']==2 and status['requestedMs']==duration)
    raw=read(folder/'events.jsonl',12_000_000)
    require(raw.endswith(b'\n'))
    rows=raw.splitlines()
    require(0<len(rows)<=12_000)
    fixed = ('format','started','network','mode','requestedMs','sha256')
    if partial:
        # A writer can append the next row while this snapshot is being read.
        # Only use rows through the snapshot, never a later checkpoint.
        boundary = max((i for i, line in enumerate(rows) if json.loads(line)==status), default=-1)
        require(boundary >= 0)
        mark = max(n for n in marks if n <= status['round'])
        for i in range(boundary, -1, -1):
            item = json.loads(rows[i])
            if item['event']=='rejoined' and item['round']==mark:
                require(stamp(item['updated'])<=stamp(status['updated']) and
                        item['elapsedMs']<=status['elapsedMs'] and item['probes']<=status['probes'])
                rows = rows[:i+1]
                break
        else:
            require(False)
    last=stamp(status['started'])
    elapsed=probes=completed=0
    marks_seen, hours, tips = [], [], []
    for i, line in enumerate(rows):
        r=json.loads(line)
        require(all(r[k]==status[k] for k in fixed))
        now=stamp(r['updated'])
        require(0<=now-last<=GAP and 0<=r['elapsedMs']-elapsed<=GAP)
        require(0<=r['maxProbeGapMs']<=GAP)
        require(all(type(r[k]) is int and r[k]>=0 for k in ('elapsedMs','round','probes','restarts','maxProbeGapMs')))
        # The 30 s heartbeat, start and each recovery are separate events.
        event=r['event']
        if i==0:
            require(event=='start' and r['elapsedMs']==0)
        elif event=='heartbeat':
            require(completed<rounds)
            probes+=1
        elif event=='rejoined':
            require(previous=='heartbeat' and completed<rounds)
            completed+=1
            require(r['elapsedMs']>=completed*(duration//rounds))
            require(now-stamp(status['started'])>=completed*(duration//rounds)-50)
            if completed in marks:
                if mode in ('24h','72h'):
                    hours.append(completed)
                marks_seen.append(marks[completed])
                tips.append(replay(folder, marks[completed], r))
        elif event=='complete':
            require(i==len(rows)-1 and previous=='rejoined' and r==status)
        else:
            require(False)
        require(r['stage']==(success if event=='complete' else 'running'))
        require(r['probes']==probes and r['round']==r['restarts']==completed and r['passedHours']==hours)
        if completed:
            require(r['height']==3+completed and r['confirmed']==3*completed)
        previous, elapsed, last = event, r['elapsedMs'], now
    if partial:
        require(previous=='rejoined' and completed==mark and probes>=mark)
        require(marks_seen==[name for n,name in marks.items() if n<=mark])
    else:
        require(previous=='complete' and completed==rounds and elapsed>=duration and probes>=rounds)
        require(marks_seen==list(marks.values()))
    return dict(verifiedHours=hours, replayed=marks_seen, tip=tips[-1])

def inspect(folder, now=None):
    status=json.loads(read(folder/'status.json'))
    network=status['network']
    require(network in ('QBX-devnet-v6','QBX-devnet-v7') and status['mode'] in MODES)
    result={k:status[k] for k in ('network','mode','updated','elapsedMs','round','probes','sha256')}
    result.update(verifiedHours=[],replayed=[])
    age=(round(time.time()*1000) if now is None else now)-stamp(status['updated'])
    stage=status['stage']
    # Previous releases only wrote a snapshot during long waits. Never certify them.
    stopped = stage in ('interrupted','failed') or (stage=='running' and age>GAP)
    if stopped and status.get('format')!=2:
        return {**result,'state':'failed' if stage=='failed' else 'interrupted'},3
    require(age>=-1000 and status.get('format')==2)
    kit=ROOT/'public'/('QBX-Core-0.'+network[-1]+'.0.zip')
    current = hashlib.sha256(read(kit,16_000_000)).hexdigest()==status['sha256']
    if not current:
        require(status['sha256']==PREVIOUS[network])
        for file, digest in VERIFIERS.items():
            require(hashlib.sha256(read(ROOT/'lab'/file,1_000_000)).hexdigest()==digest)
        result['release']=42
    result['currentKit']=current
    rounds, _, marks, _=MODES[status['mode']]
    require(type(status['round']) is int and 0<=status['round']<=rounds)
    if stopped or stage=='running':
        if status['round']>=min(marks):
            result.update(validate(folder,status,partial=True))
        if stopped:
            return {**result,'state':'failed' if stage=='failed' else 'interrupted'},3
        require(status['event'] in ('start','heartbeat','rejoined') and status['maxProbeGapMs']<=GAP)
        return {**result,'state':'recent-heartbeat','ageMs':max(0,age)},2
    require(stage==MODES[status['mode']][3] and status['event']=='complete')
    return {**result,'state':stage,**validate(folder,status)},0

if __name__=='__main__':
    try:
        require(len(sys.argv)==2)
        result, code=inspect(Path(sys.argv[1]).absolute())
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,subprocess.SubprocessError):
        result, code={'state':'unverified','verifiedHours':[],'reason':'Check files and Core version / 请检查文件和核心版本'},4
    print(json.dumps(result,ensure_ascii=False))
    sys.exit(code)
