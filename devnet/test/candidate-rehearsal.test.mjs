import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { advance, anchor, consensus, prefer, supply } from "../review/candidate.mjs";
import { rehearse } from "../review/rehearsal.mjs";

const data = rehearse();
const hex = n => n.toString(16).padStart(128, "0");

test("same height pays the same supply in three long synthetic histories", () => {
  assert.deepEqual(data, JSON.parse(readFileSync("review/rehearsal.json")));
  assert.equal(data.rulesSHA256,consensus().sha256);
  assert.equal(data.mainnetReady,false);
  assert.equal(data.scope,"synthetic-review");
  assert.deepEqual(data.histories.map(h=>h.seconds),["31536000","31678540","63193170"]);
  for(const entry of data.histories) {
    assert.equal(entry.segments.reduce((n,s)=>n+s.windows,0),26280);
    assert.equal(entry.height,"3153600");
    assert.equal(entry.issued,"262800000000000");
  }
  assert.equal(new Set(data.histories.map(h=>h.sha256)).size,3);
});

test("window aggregation agrees with full headers through every rate transition", () => {
  for(const {segments} of data.histories) {
    // Each phase in these fixtures reaches a fixed target by its eighth window.
    // Reproduce all eight windows individually with unequal block spacing.
    let p=anchor(0n);
    for(const segment of segments) {
      for(const seconds of segment.first) {
        const start=p.time;
        for(let i=1n;i<=120n;i++) {
          const time=start+BigInt(seconds)*i/120n;
          const header={height:p.height+1n, time, t:p.next, id:hex(p.height+1n)};
          p=advance(p,header,time);
        }
        assert.equal(p.time-start,BigInt(seconds));
      }
      assert.equal(hex(p.next),segment.next);
      assert.equal(segment.first.at(-1),segment.last);
    }
  }
});

test("the easing limit delays a slow branch and recovers after the rate returns", () => {
  const [,low,restored]=data.histories[2].segments;
  assert.equal(low.atLimit,8756);
  assert.equal(low.onTime,0);
  assert.equal(low.next,hex(2n**492n));
  assert.equal(BigInt(low.last)/120n,40n);
  assert.equal(restored.onTime,8756);
  assert.equal(restored.first.indexOf("1200"),4);
  assert.equal(restored.last,"1200");
});

test("heavier branches replace payments, producer revenue and issuance at both boundaries", () => {
  for(const {boundary,pool,selected,old,replacement} of data.forks) {
    assert.equal(selected,"replacement");
    assert.equal(BigInt(old.height)-BigInt(replacement.height),10n);
    assert.equal(prefer({...replacement,work:BigInt(replacement.work)}, {...old,work:BigInt(old.work)}),true);
    for (const b of [old,replacement]) {
      const issued=supply(BigInt(b.height));
      assert.equal(issued,BigInt(b.issued));
      assert.ok(issued<=21000000n*100000000n);
      assert.equal(BigInt(b.fees),268n*BigInt(b.applied));
      assert.equal(BigInt(b.receiver)+BigInt(b.sender)+BigInt(b.producer),issued);
      assert.equal(BigInt(b.sender),BigInt(pool)-BigInt(b.receiver)-BigInt(b.fees));
      assert.equal(BigInt(b.producer),issued-BigInt(pool)+BigInt(b.fees));
      assert.equal(BigInt(b.postBoundarySubsidy),issued-supply(BigInt(boundary)));
    }
    assert.equal(old.applied,"75");
    assert.equal(replacement.applied,"28");
  }
  const [first,final]=data.forks;
  assert.equal(BigInt(first.old.issued)-BigInt(first.replacement.issued),416666667n);
  assert.equal(final.replacement.postBoundarySubsidy,"0");
  assert.equal(final.replacement.issued,final.old.issued);
  assert.equal(final.replacement.producer,"7505"); // final subsidy atom plus fees
});

test("independent Python replay detects altered difficulty, fork rewards or approval", () => {
  const run = report => spawnSync("python3",["-B","review/verify-rehearsal.py","-"],
    {input:JSON.stringify(report),encoding:"utf8",timeout:10000});
  const valid=run(data);
  assert.equal(valid.status,0,valid.stderr);
  assert.match(valid.stdout,/PASS/);
  for (const change of [
    d=>d.histories[2].segments[1].last="1200",
    d=>d.forks[1].replacement.producer="7506",
    d=>d.mainnetReady=true,
  ]) {
    const changed=structuredClone(data);
    change(changed);
    const invalid=run(changed);
    assert.equal(invalid.status,1);
    assert.match(invalid.stderr,/Mismatch/);
  }
});
