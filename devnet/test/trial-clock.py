"""Simulated clock unit tests. No network, trial outputs or real hour claims."""
import hashlib
import importlib.util
import json
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('trial_status', Path(__file__).with_name('trial-status.py'))
trial = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trial)


class Boundaries(unittest.TestCase):
    def setUp(self):
        # Entirely in memory. The replay stub never sees a key, block or pin.
        origin = datetime(2000, 1, 1, tzinfo=timezone.utc)
        self.records = []
        self.root = Path('mock-clock-only')
        clock = lambda ms: (origin + timedelta(milliseconds=ms)).isoformat().replace('+00:00', 'Z')
        def event(kind, seconds, rounds, probes):
            self.records.append(dict(format=2, mode='72h', requestedMs=259200000, event=kind,
                stage='running', network='QBX-devnet-v7', sha256=hashlib.sha256(b'mock').hexdigest(),
                started=clock(0), updated=clock(seconds*1000), elapsedMs=seconds*1000,
                maxProbeGapMs=60000, probes=probes, round=rounds, restarts=rounds,
                confirmed=3*rounds, height=3+rounds, passedHours=[24] if rounds>=24 else []))
        event('start',0,0,0)
        for i in range(1,1441):
            event('heartbeat',60*i,(i-1)//60,i)
            if not i%60:
                event('rejoined',60*i,i//60,i)
        event('heartbeat',86460,24,1441)
        self.now=trial.stamp(clock(86460000))
        def fake_read(path,*_):
            if path.name=='status.json':
                return json.dumps(self.records[-1]).encode()
            if path.name=='events.jsonl':
                return b''.join(json.dumps(r).encode()+b'\n' for r in self.records)
            if path.name=='QBX-Core-0.7.0.zip':
                return b'mock'
            raise AssertionError(path)
        for name, val in [('read',fake_read),('replay',lambda _,name,row: 'mock-'+name)]:
            guard=patch.object(trial,name,val)
            guard.start()
            self.addCleanup(guard.stop)

    def test_running_then_stale(self):
        for delta, state, code in [(0,'recent-heartbeat',2),(120001,'interrupted',3)]:
            info,exitcode=trial.inspect(self.root,self.now+delta)
            self.assertEqual((exitcode,info['state'],info['verifiedHours'],info['tip']),
                             (code,state,[24],'mock-24h'))

    def test_no_credit_before_rejoin(self):
        del self.records[-2:]
        self.records[-1]['passedHours']=[24,72]
        info,code=trial.inspect(self.root,self.now)
        self.assertEqual((code,info['verifiedHours']),(2,[]))

    def test_journal_gap(self):
        del self.records[7:10]
        with self.assertRaises(ValueError):
            trial.inspect(self.root,self.now)

    def test_complete_label_is_insufficient(self):
        self.records[-1].update(stage='passed',event='complete',passedHours=[24,72])
        with self.assertRaises(ValueError):
            trial.inspect(self.root,self.now)

    def test_wall_clock_alone_cannot_pass(self):
        self.records[-2]['elapsedMs']-=1
        with self.assertRaises(ValueError):
            trial.inspect(self.root,self.now)

    def test_monotonic_clock_alone_cannot_pass(self):
        self.records[-2]['updated']='2000-01-01T23:59:59Z'
        with self.assertRaises(ValueError):
            trial.inspect(self.root,self.now)


if __name__=='__main__':
    unittest.main()
