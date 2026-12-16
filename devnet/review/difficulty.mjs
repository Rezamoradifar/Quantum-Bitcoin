/** Arithmetic-only comparison of retarget options. No network clock, headers, keys or proof search. */
import { createHash } from "node:crypto";
import { anchor, consensus, prefer, supply } from "./candidate.mjs";

const SPACE = 1n << 512n;
const START = anchor(0n).next;
const BASE = SPACE / START;
const MIN = 1n << 256n;
const json = x => JSON.stringify(x, (_,v) => typeof v === "bigint" ? String(v) : v);
const digest = x => createHash("sha256").update(json(x)).digest("hex");
const profiles = {v2:[120,492], wide120:[120,494], wide60:[60,494], wide30:[30,494]};
const clamp = (x,lo,hi) => x<lo ? lo : x>hi ? hi : x;

function parameters(name) {
  if (!Object.hasOwn(profiles,name)) throw RangeError("profile");
  const [window,maxPower] = profiles[name];
  return {window, maxPower, max:1n << BigInt(maxPower), ideal:BigInt(10*window)};
}
export function adjust(name,t,span) {
  const {ideal,max}=parameters(name);
  if (typeof t!=="bigint" || t<MIN || t>max || typeof span!=="bigint" ||
      span<0n || span>9007199254740991n) throw RangeError("bounds");
  const used=clamp(span,ideal/2n,ideal*2n);
  return clamp(t*used/ideal,MIN,max);
}

// Each phase specifies block count, rational work rate and a single pause
// before its first interval. All phase boundaries coincide with retargets or
// 30-block subdivisions. Carry the rounding remainder within each window.
const cases = {
  steady:[[1920,1,1]],
  fast:[[1920,4,1]],
  sixteenth:[[1920,1,16]],
  thirtySecond:[[1920,1,32]],
  sixtyFourth:[[1920,1,64]],
  belowLimit:[[1920,1,128]],
  recovery:[[960,1,64],[960,1,1]],
  pause:[[600,1,1],[1320,1,1,3600]],
  ...Object.fromEntries([30,60,120].map(period=>["flip"+period,
    Array.from({length:1920/period},(_,i)=>i%2?[period,2,1]:[period,1,2])])),
};
function model(name,scenario) {
  const {window,ideal} = parameters(name);
  const trace=createHash("sha256");
  let time=0n,work=0n,target=START,span=0n,elapsed=0n,height=0,firstGoal=null;
  let remainder=BASE/2n,onTime=0,last,peak=0n;
  const first=[];
  for(const [count,num,den,pause=0] of cases[scenario]) {
    for(let i=0;i<count;i++) {
      const weight=SPACE/target;
      const interval=10n*weight*BigInt(den)/BigInt(num);
      const ticks=remainder+(interval<BASE ? BASE : interval);
      const delta=ticks/BASE+(i===0?BigInt(pause):0n);
      remainder=ticks%BASE;
      height++;
      work+=weight;
      time+=delta;
      span+=delta;
      if(height%window!==0) continue;
      if(span===ideal) {
        onTime++;
        firstGoal??={blocksBefore:height-window,secondsBefore:elapsed};
      }
      if(span>peak) peak=span;
      if(first.length<8) first.push(span);
      target=adjust(name,target,span);
      trace.update([height,time,work,target,supply(BigInt(height))].join(",")+"\n");
      elapsed=time;
      last=span;
      span=0n;
      remainder=BASE/2n;
    }
  }
  if(span || height!==1920) throw Error("incomplete window");
  return {scenario,height,seconds:time,work,issued:supply(BigInt(height)),
    first,last,peak,firstGoal,onTime,trace:trace.digest("hex")};
}

// Synthetic branches from the same inherited target. Each branch independently
// follows its own elapsed time. The shorter branch must earn more work.
function fork(name) {
  const {window,max} = parameters(name);
  const commonHeight=960;
  function branch(count,spacing,id) {
    let target=max,work=0n;
    for(let i=1;i<=count;i++) {
      work+=SPACE/target;
      if(i%window===0) target=adjust(name,target,BigInt(window*spacing));
    }
    const height=commonHeight+count;
    return {id:id.padStart(128,"0"),height,work,next:target,issued:supply(BigInt(height))};
  }
  const longer=branch(240,40,"1"), shorter=branch(200,1,"2");
  return {commonHeight,longer,shorter,selected:prefer(shorter,longer)?"shorter":"longer"};
}

export function compare() {
  const parent=consensus();
  const options=Object.keys(profiles).map(name=>{
    const {window,maxPower,max}=parameters(name);
    const rules={name,parentSHA256:parent.sha256,blocks:window,maxPower,
      targetSeconds:10,spanClamp:["1/2","2"],activation:null,productionTarget:null};
    return {rules,sha256:digest(rules),minWork:SPACE/max,
      histories:Object.keys(cases).map(s=>model(name,s)),fork:fork(name)};
  });
  return JSON.parse(json({scope:"offline-sensitivity",mainnetReady:false,options}));
}
if(import.meta.main) console.log(JSON.stringify(compare(),null,2));
