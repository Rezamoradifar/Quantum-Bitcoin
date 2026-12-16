/** Deterministic offline arithmetic for proposal 2. No live chain, PoW search or clock. */
import { createHash } from "node:crypto";
import { advance, anchor, consensus, prefer, retarget, settlement, supply, work } from "./candidate.mjs";

const hex = n => n.toString(16).padStart(128, "0");
const encode = data => JSON.stringify(data, (_, v) => typeof v === "bigint" ? String(v) : v);
const BLOCKS = 120n;
const BASE = work(anchor(0n).next);
const profiles = [
  ["reference", [[26280,1,1]]],
  ["steps", [[4380,1,1],[4380,3,2],[4380,1,3],[4380,8,1],[4380,1,8],[4380,1,1]]],
  ["slow", [[8760,1,1],[8760,1,64],[8760,1,1]]],
];

// Constant target inside each window. Model a given rate as expected work per
// second relative to the reference, with nearest-second rounding (half up).
// Synthetic time has no relationship to the duration of a real P2P trial.
function simulate([name, phases]) {
  const trace = createHash("sha256");
  let next = anchor(0n).next, height = 0n, seconds = 0n, chainWork = 0n;
  const segments = phases.map(([windows, num, den]) => {
    const divisor = BASE * BigInt(num);
    let atLimit = 0, onTime = 0, span, first = [];
    for (let i=0; i<windows; i++) {
      const expected = work(next);
      span = (1200n * expected * BigInt(den) + divisor / 2n) / divisor;
      if (span < BLOCKS) span = BLOCKS;
      if (next === 2n**492n) atLimit++;
      if (span >= 1188n && span <= 1212n) onTime++;
      if (i<8) first.push(span);
      seconds += span;
      chainWork += BLOCKS * expected;
      height += BLOCKS;
      next = retarget(next, span);
      // Bind all intermediate results, including the issuance curve.
      trace.update([height, seconds, chainWork, next, supply(height)].join(",")+"\n");
    }
    return {windows, rate:[num,den], first, last:span, atLimit, onTime, next:hex(next)};
  });
  return {name, height, seconds, chainWork, issued:supply(height), segments, sha256:trace.digest("hex")};
}

// A shared constant-rate history ends mid-window. Model the entire earlier
// supply as spendable by one fixture account. Recipients are branch specific.
// Each branch uses fresh state, so credits on the displaced branch disappear.
function crossing(boundary) {
  const base = anchor(0n), fork = boundary - 60n;
  const parent = {...base, height:fork, time:fork*10n, start:(fork-60n)*10n, work:fork*BASE};
  const pool = supply(fork), value = 100000000n;
  function branch(tag, count, delta, every) {
    const pay = ["pay",tag.repeat(64),Number(value)];
    let p=parent, id, applied=0n, fees=0n, producer=0n, sender=pool, receiver=0n, post=0n;
    for (let k=1; k<=count; k++) {
      const time=p.time+BigInt(k<=60 ? delta : 10);
      id=hex(2n*(p.height+1n)+(tag==="b"?1n:0n));
      p=advance(p,{height:p.height+1n,time,t:p.next,id},time);
      const transfer=k%every===0;
      const receipt=settlement(p.height,transfer?[pay]:[],transfer?15500:700);
      if (transfer) {
        applied++;
        sender -= value + receipt.fees;
        receiver += value;
      }
      producer += receipt.producer;
      fees += receipt.fees;
      if (p.height>boundary) post += receipt.subsidy;
      if (sender<0n || sender+receiver+producer!==receipt.issued) throw Error("balance");
    }
    return {id,height:p.height,work:p.work,next:hex(p.next),applied,fees,producer,
      sender,receiver,issued:supply(p.height),postBoundarySubsidy:post};
  }
  const old=branch("a",150,20,2), replacement=branch("b",140,5,5);
  const selected=prefer(replacement,old) ? "replacement" : "old";
  return {boundary,fork,pool,old,replacement,selected};
}

export function rehearse() {
  const {sha256, rules} = consensus();
  const data = {
    scope:"synthetic-review", mainnetReady:rules.mainnetReady, rulesSHA256:sha256,
    histories:profiles.map(simulate),
    forks:[BigInt(rules.blocksPerEra),BigInt(rules.lastPayingHeight)].map(crossing),
  };
  return JSON.parse(encode(data));
}
if (import.meta.main) console.log(JSON.stringify(rehearse(),null,2));
