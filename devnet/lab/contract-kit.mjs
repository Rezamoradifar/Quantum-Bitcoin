/** Offline VM1 developer tools. No wallets, network calls or persistent ledger. */
import { debit, execute, feeFor, Revert } from "./vm.mjs";

const samples = new Map([
  ["capped", ["Capped counter", [
    "OWNER", "ASSERT", "GET0", "B", "EQ", "ASSERT", 0, "A", "LT", "ASSERT",
    "GET0", "A", "ADD", "DUP", 1001, "LT", "ASSERT", "SET0",
  ]]],
  ["register", ["Versioned register", [
    "OWNER", "ASSERT", "GET2", "B", "EQ", "ASSERT", "A", "SET0",
    "HEIGHT", "SET1", "GET2", 1, "ADD", "SET2",
  ]]],
  ["vesting", ["Height release", [
    "OWNER", "ASSERT", 100, "HEIGHT", "LT", "ASSERT", "HEIGHT", 100, "SUB", 10, "MUL",
    "GET0", "SUB", "FUNDS", "MIN", "DUP", "RELEASE", "GET0", "ADD", "SET0",
  ]]],
]);

export const fixtureId = "0".repeat(64);
const uint = n => Number.isSafeInteger(n) && n >= 0;
const hex = n => typeof n === "string" && /^[0-9a-f]{64}$/.test(n);
function expect(ok, reason) {
  if (!ok) throw Error(reason);
}
function shape(obj, keys) {
  expect(obj && typeof obj === "object" && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k)), "schema");
}
function checkNetwork(network) {
  expect(typeof network === "string" &&
    /^QBX-devnet-v7(?:-capacity|-rapid|-velocity)?$/.test(network), "network");
}

export function draft(name, network = "QBX-devnet-v7") {
  checkNetwork(network);
  expect(samples.has(name), "template");
  const [label, code] = samples.get(name);
  const action = ["deploy", label, [...code]];
  feeFor(action);
  return { network, action };
}

export function quote(request) {
  shape(request, ["network", "action"]);
  checkNetwork(request.network);
  const fee = feeFor(request.action);
  return { ...structuredClone(request), fee, debit:debit({fee, action:request.action}) };
}

export function scenario(name, network = "QBX-devnet-v7") {
  const {action} = draft(name, network);
  const actions = [action];
  if (name === "vesting") {
    actions.push(["fund",fixtureId,100], ["call",fixtureId,0,0], ["call",fixtureId,0,0]);
  } else {
    actions.push(["call",fixtureId,25,0], ["call",fixtureId,10,name === "capped" ? 25 : 1]);
  }
  return { network, sender:"a".repeat(64), balance:100000, nonce:0, height:100, actions };
}

// Accept a single confirmed VM1 entry as returned by qbx7.mjs state.
function checkContract(contract) {
  shape(contract, ["key","balance","nonce","data"]);
  expect(typeof contract.key === "string" && /^asset:[0-9a-f]{64}$/.test(contract.key)
    && uint(contract.balance) && contract.nonce === 0, "vault");
  const data = contract.data;
  shape(data, ["kind","issuer","name","code","calls","slots"]);
  expect(data.kind === "QBX-VM1" && hex(data.issuer) && uint(data.calls) &&
    Array.isArray(data.slots) && data.slots.length === 8 && Array.from(data.slots).every(uint), "program");
  feeFor(["deploy", data.name, data.code]);
}

/** One action per successive hypothetical block, no other traffic or mining rewards. */
export function simulate(input) {
  const seed = structuredClone(input);
  const existing = seed != null && Object.hasOwn(seed, "contract");
  shape(seed, ["network","sender","balance","nonce","height","actions",...(existing ? ["contract"] : [])]);
  const {network,sender,balance,nonce,height,actions} = seed;
  checkNetwork(network);
  expect(hex(sender) && uint(balance) && uint(nonce), "account");
  expect(Array.isArray(actions) && actions.length >= 1 && actions.length <= 64 &&
    uint(height) && height > 0 && uint(height + actions.length - 1), "sequence");
  if (existing) checkContract(seed.contract);
  const id = existing ? seed.contract.key.slice(6) : fixtureId;
  const key = "@asset:" + id;
  const state = new Map([[sender, {balance,nonce}]]);
  if (existing) state.set(key, {balance:seed.contract.balance, nonce:0, data:seed.contract.data});
  const steps = [];
  let fees = 0;
  function result(ok) {
    const current = state.get(key);
    const issuer = current?.data.issuer;
    return {network, scope:"offline-vm1", ok, fees, steps, sender,
      account:state.get(sender), contract:current ? {key:key.slice(1), ...current} : null,
      creditedToOtherIssuer:issuer && issuer !== sender ? state.get(issuer)?.balance ?? 0 : 0 };
  }
  for (const [i,action] of actions.entries()) {
    const plan = quote({network,action});
    const op = action[0];
    const deploying = !existing && i === 0;
    expect(deploying ? op === "deploy" :
      (op === "fund" || op === "call") && action[1] === id, "single VM1 contract required");
    const step = {height:height+i, op, fee:plan.fee, debit:plan.debit};
    const overlay = new Map();
    function item(address) {
      if (!overlay.has(address)) overlay.set(address,
        structuredClone(state.get(address) ?? {balance:0,nonce:0}));
      return overlay.get(address);
    }
    try {
      execute({action,fee:plan.fee,nonce:state.get(sender).nonce}, sender, id, step.height, item);
    } catch (e) {
      if (!(e instanceof Revert)) throw e;
      steps.push({...step,ok:false,reason:e.message});
      return result(false);
    }
    for (const [address,value] of overlay) state.set(address, value);
    fees += plan.fee;
    const vault = state.get(key);
    steps.push({...step,ok:true,balance:state.get(sender).balance,
      funds:vault.balance, slots:[...vault.data.slots], calls:vault.data.calls});
  }
  return result(true);
}

if (import.meta.main) {
  try {
    const {setEnvironmentData} = await import("node:worker_threads");
    setEnvironmentData("qbx-devnet", 7);
    const {CHAIN} = await import("./protocol.mjs");
    const {readFileSync,statSync,writeFileSync} = await import("node:fs");
    const [cmd,arg,file,...rest] = process.argv.slice(2);
    expect(arg && !rest.length && (file === undefined || cmd === "draft"),
      "draft NAME [FILE] | scenario NAME | demo NAME | simulate FILE");
    let result;
    if (cmd === "draft") result = draft(arg, CHAIN);
    else if (cmd === "scenario") result = scenario(arg, CHAIN);
    else if (cmd === "demo") result = simulate(scenario(arg, CHAIN));
    else if (cmd === "simulate") {
      const stat = statSync(arg);
      expect(stat.isFile() && stat.size <= 65536, "scenario file");
      const data = JSON.parse(readFileSync(arg,"utf8"));
      expect(data?.network === CHAIN, "wrong network");
      result = simulate(data);
    } else throw Error("draft NAME [FILE] | scenario NAME | demo NAME | simulate FILE");
    const text = JSON.stringify(result,null,2);
    if (file !== undefined) writeFileSync(file, text + "\n", {flag:"wx",mode:0o600});
    console.log(text);
    if (result.ok === false) process.exitCode = 2;
  } catch (e) {
    console.error("Contract kit error / 合约工具错误", e instanceof SyntaxError ? "JSON" : e.message);
    process.exitCode = 1;
  }
}
