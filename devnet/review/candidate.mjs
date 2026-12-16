/** Offline review only. No key, ledger, peer or clock access. Nothing here is loaded by a node or wallet. */
import { createHash } from "node:crypto";
import { feeFor, debit } from "../lab/vm.mjs";

const encode = value => JSON.stringify(value, (_key, v) => typeof v === "bigint" ? String(v) : v);
const digest = value => createHash("sha256").update(encode(value)).digest("hex");
const serializable = value => JSON.parse(encode(value));

const units=100000000n, reward=50n*units, cap=21000000n*units;
const split=60n, perEra=210000n*split, last=33n*perEra;
function nonnegative(value) {
  if(typeof value!=="bigint" || value<0n) throw RangeError("expected nonnegative integer atoms or height");
  return value;
}
export function supply(height) {
  let remaining=nonnegative(height), total=0n;
  for(let base=reward; remaining && base; base >>= 1n){
    const count=remaining<perEra?remaining:perEra;
    // Round one cumulative amount per era, never a repeated fractional reward.
    total += count*base/split;
    remaining -= count;
  }
  return total;
}
export function block(height,fees=0n){
  nonnegative(height);
  nonnegative(fees);
  if(!height && fees) throw RangeError("no genesis fees");
  const issued=supply(height);
  const subsidy=height ? issued-supply(height-1n) : 0n;
  return {height,subsidy,fees,producer:subsidy+fees,issued,remaining:supply(last)-issued};
}
export function decimal(atoms){
  const n=nonnegative(atoms);
  const tail=String(n%units).padStart(8,"0").replace(/0+$/,"");
  return String(n/units)+(tail?"."+tail:"");
}
export function proposal(){
  const rules={
    name:"QBX economic proposal 1",status:"review-only",mainnetReady:false,
    activation:null,genesis:null,networkId:null,productionKeys:0,carryOverFromTestnets:false,
    atomPerQBX:units,capAtoms:cap,initialAllocationAtoms:0n,firstGroupSubsidyAtoms:reward,
    groupBlocks:split,targetSeconds:10,blocksPerEra:perEra,payingEras:33,
    lastPayingHeight:last,scheduledAtoms:supply(last),unissuedAtoms:cap-supply(last),
    subsidy:"floor(j*R/60)-floor((j-1)*R/60), j=1..12600000, R=5000000000 >> era",
    feePolicy:"Core 0.7 fees-1 payable to producing node",
    limits:{transactions:64,encodedBytes:983040,actionBytes:512},
  };
  const boundaries=Array.from({length:33},(_,era)=>{
    const start=BigInt(era)*perEra+1n,end=start+perEra-1n;
    return {era,start,end,perGroup:reward>>BigInt(era),cumulative:supply(end)};
  });
  const vectors=[0n,1n,2n,3n,59n,60n,61n,3153600n,perEra-1n,perEra,perEra+1n,
    last-1n,last,last+1n].map(h=>block(h));
  vectors.push(block(last+1n,268n));
  return serializable({rules,sha256:digest(rules),boundaries,vectors});
}

// T is an exclusive upper bound on the unsigned, big-endian SHA3-512 digest.
// Work uses the full hash space. Never convert these values to a JS Number.
const space = 1n << 512n;
const seconds = 10n, window = 120n, ideal = seconds * window, future = 5n;
const floor = space >> 256n, initial = space >> 24n, ceiling = space >> 20n;
const maxField = 9007199254740991n;
const clamp = (n, low, high) => n < low ? low : n > high ? high : n;
function field(n) {
  if (nonnegative(n) > maxField) throw RangeError("integer field");
  return n;
}
function target(n) {
  if (nonnegative(n) < floor || n > ceiling) throw RangeError("target range");
  return n;
}
function idValue(id) {
  if (typeof id !== "string" || !/^[a-f0-9]{128}$/.test(id)) throw RangeError("digest");
  return BigInt("0x" + id);
}
const hex = n => nonnegative(n).toString(16).padStart(128, "0");
export const proof = (id, t) => idValue(id) < target(t);
export const work = t => space / target(t);
export function retarget(t, elapsed) {
  const span = clamp(field(elapsed), ideal / 2n, ideal * 2n);
  return clamp(target(t) * span / ideal, floor, ceiling);
}
// Local clock disagreement defers processing. Recheck deferred headers later.
export function timeStatus(parentTime, timestamp, observedAt) {
  field(observedAt);
  if (field(timestamp) <= field(parentTime)) return "invalid";
  return timestamp > observedAt + future ? "defer" : "accept";
}
export function prefer(a, b) {
  nonnegative(a.work);
  nonnegative(b.work);
  const x = idValue(a.id), y = idValue(b.id);
  return a.work > b.work || (a.work === b.work && x < y);
}

// Compact state for an offline trajectory. The caller supplies digests solely
// to exercise target arithmetic. This is not block or signature verification.
export function anchor(timestamp) {
  return {height:0n, time:field(timestamp), start:timestamp, work:0n, next:initial};
}
export function advance(parent, {height, time, t, id}, observedAt) {
  if (field(height) !== field(parent.height) + 1n || t !== parent.next) throw RangeError("link");
  if (field(parent.start) > field(parent.time) || parent.time - parent.start < parent.height % window)
    throw RangeError("window");
  const status = timeStatus(parent.time, time, observedAt);
  if (status !== "accept") throw RangeError(status);
  if (!proof(id, t)) throw RangeError("proof");
  const boundary = height % window === 0n;
  return {height, time, start:boundary ? time : parent.start,
    work:nonnegative(parent.work) + work(t),
    next:boundary ? retarget(t, time - parent.start) : t};
}

// Reuse the exact Core 0.7 action shape and VM1 validation. The separate
// Python calculation checks the vectors without calling the node or JS code.
export function charge(action) {
  const fee = feeFor(action), total = debit({action, fee});
  if (BigInt(total) > cap) throw RangeError("debit");
  return {action, bytes:Buffer.byteLength(encode(action)), fee:BigInt(fee), debit:BigInt(total)};
}
export function settlement(height, actions, encodedBytes) {
  if (!Array.isArray(actions) || actions.length > 64 || !Number.isSafeInteger(encodedBytes)
      || encodedBytes < 1 || encodedBytes > 983040) throw RangeError("block limits");
  return block(height, actions.reduce((sum, action) => sum + charge(action).fee, 0n));
}

function feeVectors() {
  const id = "a".repeat(64), to = "b".repeat(64), coin = Number(units);
  return [
    ["pay", to, coin], ["token","Orbit","ORB",2,10000], ["transfer",id,to,200],
    ["burn",id,10], ["approve",id,to,0,10], ["spend",id,to,id,1],
    ["collection","Orbit","ORB",8], ["mint",id,1,to,id], ["move",id,1,to],
    ["delegate",id,1,to], ["sell",id,10,coin], ["list",id,1,coin],
    ["buy",id,coin], ["cancel",id], ["deploy","Orbit",["A","SET0"]],
    ["call",id,9,0], ["fund",id,coin],
  ].map(charge);
}

function trajectory(spacings) {
  // Synthetic digests are arithmetic inputs. No proof search or real headers.
  let p = anchor(1000000n);
  const checkpoints = [];
  for (const [count, interval] of spacings) {
    for (let i=0; i<count; i++) {
      const time = p.time + BigInt(interval);
      p = advance(p, {height:p.height + 1n, time, t:p.next, id:hex(p.height+1n)}, time);
    }
    checkpoints.push({...p, next:hex(p.next)});
  }
  return {spacings, checkpoints};
}

export function consensus() {
  const v1 = proposal();
  const rules = {
    ...v1.rules, name:"QBX consensus proposal 2", parentRulesSHA256:v1.sha256,
    version:2, productionTarget:null,
    proof:{algorithm:"SHA3-512", digest:"unsigned big-endian", valid:"id < T",
      targetHexChars:128, minT:hex(floor), initialT:hex(initial), maxT:hex(ceiling),
      work:"floor(2^512/T)", genesisWork:"0", preference:["greater-work","lower-tip-id"]},
    retarget:{blocks:window, spanSeconds:ideal, minSpan:ideal/2n, maxSpan:ideal*2n,
      formula:"clamp(floor(T*clamp(time[h]-time[h-120],600,2400)/1200),minT,maxT)",
      applies:"h+1 after each positive h divisible by 120"},
    timestamp:{unit:"unix-seconds", minStep:1, deferAheadSeconds:future, maxField},
    signatures:"ML-DSA-87", transactionTree:"SHA3-256",
    execution:{version:"QBX-VM1", vmSHA256:"4d32d1ab7079de32fb847e229ada44a0e937f9ccadf8ac72e26995a7af95e6b2",
      base:100, perByte:2, extra:{token:1000,collection:1000,deploy:1000,call:640},
      feesTo:"producer", credit:"after ordered actions"},
  };
  const periods = [120n,599n,600n,601n,1199n,1200n,1201n,2399n,2400n,2401n,3600n];
  const targets = [floor, initial, initial+1n, ceiling];
  const adjustments = targets.flatMap(t => periods.map(elapsed => {
    const next = retarget(t,elapsed);
    return {t:hex(t), elapsed, next:hex(next), work:work(next)};
  }));
  const proofs = targets.flatMap(t => [t-1n,t,t+1n].map(n =>
    ({t:hex(t), id:hex(n), pass:proof(hex(n),t)})));
  const times = [999n,1000n,1001n,1005n,1006n,1010n].map(time =>
    ({parent:1000n, time, now:1000n, status:timeStatus(1000n,time,1000n)}));
  const paths = [
    trajectory([[119,10],[1,10],[1,10],[119,10],[1,10]]),
    trajectory([[120,5],[2,10]]), trajectory([[120,20],[3,10]]),
    trajectory([[120,2],[120,30],[120,10]]),
  ];
  const tips = paths.slice(1,3).map((p,i) => ({work:p.checkpoints.at(-1).work, id:hex(BigInt(2-i))}));
  const tie = {...tips[0],id:hex(1n)};
  const forks = [[tips[0],tips[1]],[tips[1],tips[0]],[tie,tips[0]],[tips[0],tie],[tie,tie]]
    .map(([a,b]) => ({a,b,preferA:prefer(a,b)}));
  const charges = feeVectors();
  return serializable({rules,sha256:digest(rules),boundaries:v1.boundaries,vectors:v1.vectors,
    adjustments,proofs,times,paths,forks,charges});
}

if (import.meta.main) console.log(JSON.stringify(consensus(),null,2));
