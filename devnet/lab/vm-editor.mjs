/** A small, deterministic expression compiler for QBX VM1. The same factory
 * runs inside Studio with the bundled Core VM. Source text is never JS. */
import { execute, feeFor, Revert } from "./vm.mjs";

export function createEditor({ execute, feeFor, Revert }) {
  const ops = new Map([
    ["+", ["ADD", 2]], ["-", ["SUB", 2]], ["*", ["MUL", 3]],
    ["==", ["EQ", 1]], ["<", ["LT", 1]],
  ]);
  const inputs = /^(A|B|HEIGHT|OWNER|FUNDS)$/;
  const binaries = /^(ADD|SUB|MUL|EQ|LT|MIN)$/;
  const literal = /^(0|[1-9][0-9]*)$/;
  function fail(message, line = 0, column = 0) {
    throw Object.assign(new Error(message), { line, column });
  }
  function integer(word, line, column) {
    const n = Number(word);
    if (!literal.test(word) || !Number.isSafeInteger(n)) fail("integer", line, column);
    return n;
  }

  function compile(source, name = "Counter") {
    if (typeof source !== "string" || source.length > 4096) fail("source size");
    const code = [], locations = [];
    let syntax, depth = 0, peak = 0;
    for (const [i, raw] of source.split(/\r?\n/).entries()) {
      const row = raw.split("#", 1)[0], line = i + 1;
      if (!row.trim()) continue;
      syntax ??= /^\s*(?:slot\d+\s*=|require\b|release\b|refund\b)/i.test(row)
        ? "source" : "assembly";
      const error = (reason, column) => fail(reason, line, column);
      function emit(instruction, column) {
        if (code.length >= 64) error("program length", column);
        if (typeof instruction === "number" || inputs.test(instruction) || /^GET[0-7]$/.test(instruction)) depth++;
        else if (binaries.test(instruction)) {
          if (depth < 2) error("stack underflow", column);
          depth--;
        } else if (instruction === "DUP") {
          if (!depth) error("stack underflow", column);
          depth++;
        } else if (/^(SET[0-7]|ASSERT|RELEASE|REFUND)$/.test(instruction)) {
          if (!depth) error("stack underflow", column);
          depth--;
        } else error("unknown opcode", column);
        if (depth > 16) error("stack depth", column);
        peak = Math.max(depth, peak);
        code.push(instruction);
        locations.push({line, column});
      }
      if (syntax === "assembly") {
        for (const m of row.matchAll(/\S+/g)) {
          if (!/^[a-zA-Z0-9]+$/.test(m[0])) error("unknown opcode", m.index+1);
          emit(/^\d/.test(m[0]) ? integer(m[0], line, m.index+1) : m[0].toUpperCase(), m.index+1);
        }
        continue;
      }
      const tokens = Array.from(row.matchAll(/[A-Za-z][A-Za-z0-9]*|\d+|==|\S/g),
        m => ({ word:m[0], column:m.index + 1 }));
      let p = 0;
      const next = () => tokens[p] ?? {word:"",column:row.length+1};
      function take(word) {
        const token = next();
        if (word && token.word !== word) error("expected " + word, token.column);
        p++;
        return token;
      }
      function expr(level = 1, nesting = 0) {
        if (nesting > 32) error("nesting", next().column);
        const {word, column} = take();
        if (/^\d/.test(word)) emit(integer(word, line, column), column);
        else if (/^[A-Za-z]+$/.test(word) && inputs.test(word.toUpperCase()))
          emit(word.toUpperCase(), column);
        else if (/^slot[0-7]$/i.test(word)) emit("GET" + word[4], column);
        else if (word === "(") {
          expr(1, nesting+1);
          take(")");
        } else if (word.toLowerCase() === "min") {
          take("(");
          expr(1, nesting+1);
          take(",");
          expr(1, nesting+1);
          take(")");
          emit("MIN", column);
        } else error("operand", column);
        let compared = false;
        while (ops.has(next().word)) {
          const [op, prec] = ops.get(next().word);
          if (prec < level) break;
          const sign = take();
          if (prec === 1 && compared) error("comparison", sign.column);
          if (prec === 1) compared = true;
          expr(prec + 1, nesting + 1);
          emit(op, sign.column);
        }
      }
      const {word, column} = take();
      let instruction;
      if (/^slot[0-7]$/i.test(word)) {
        take("=");
        instruction = "SET" + word[4];
      } else if (/^(require|release|refund)$/i.test(word)) {
        instruction = word.toUpperCase() === "REQUIRE" ? "ASSERT" : word.toUpperCase();
      } else error("statement", column);
      expr();
      if (p !== tokens.length) error("trailing input", next().column);
      emit(instruction, column);
    }
    if (!code.length) fail("empty program", 1, 1);
    // Keep the node's validator authoritative for the action, byte cost and VM.
    const action = ["deploy", name, code];
    const fee = feeFor(action);
    return {action, fee, syntax, peak, locations, bytes:JSON.stringify(action).length};
  }

  // Expectations stay in Studio. They must never change the action, its fee,
  // the input accepted by contract-kit, or any of the VM's state transitions.
  const reasons = ["assertion", "arithmetic", "funds"];
  function parseCalls(calls, id) {
    if (typeof calls !== "string" || calls.length > 8192) fail("calls");
    const rows = [];
    for (const [i, row] of calls.split(/\r?\n/).entries()) {
      if (!row.trim()) continue;
      const line = i+1, parts = row.split("|");
      const pair = Array.from(parts[0].matchAll(/\S+/g));
      if (pair.length !== 2 || rows.length === 16) fail("calls", line, 1);
      const call = ["call", id, ...pair.map(m => integer(m[0], line, m.index+1))];
      if (rows.at(-1)?.expected.has("revert")) fail("last revert", line, 1);
      const expected = new Map();
      if (parts.length > 1) {
        const offset = parts[0].length+2;
        if (parts.length !== 2 || !parts[1].trim()) fail("check", line, offset);
        for (const token of parts[1].matchAll(/\S+/g)) {
          const col = offset + token.index;
          const match = /^(slot[0-7]|funds|balance|refund|fee|revert)=([^=]+)$/.exec(token[0]);
          if (!match || expected.has(match[1])) fail("check", line, col);
          const [,key,value] = match;
          if (key === "revert" && !reasons.includes(value)) fail("check", line, col);
          expected.set(key,key === "revert" ? value : integer(value, line, col+key.length+1));
        }
      }
      rows.push({call,expected});
    }
    if (!rows.length) fail("calls");
    return rows;
  }

  function values(step) {
    return {
      ...(step.ok ? {} : {revert:step.reason.replace(/^contract /,"")}),
      ...Object.fromEntries(step.slots.map((value,i)=>["slot"+i,value])),
      funds:step.funds, balance:step.balance, refund:step.refund, fee:step.ok ? step.fee : 0,
    };
  }
  function record(report) {
    const {steps,scenario,checks} = report;
    if (checks.count || steps.length !== scenario.actions.length) fail("record");
    return steps.map((step,i)=>{
      const fields = values(step);
      if (fields.revert && !reasons.includes(fields.revert)) fail("record");
      return scenario.actions[i].slice(2).join(" ") + " | " +
        Object.entries(fields).map(([field,value])=>field+"="+value).join(" ");
    }).join("\n");
  }

  /** Rehearse successive calls against a freshly initialized synthetic contract.
   * Each call runs the exact VM on an overlay. A revert leaves the previous
   * state, fees and sequence untouched. No real addresses are accepted. */
  function rehearse(action, { network, calls, funds, height, guest = false }) {
    if (typeof network !== "string" || !/^QBX-devnet-v[7](?:-velocity|-capacity|-rapid)?$/.test(network)) fail("network");
    if (action?.[0] !== "deploy") fail("action fields");
    const deployFee = feeFor(action);
    const vault = integer(funds), start = integer(height);
    if (vault > 2100000000000000) fail("funds");
    const id = "0".repeat(64), key = "@asset:" + id;
    const owner = "a".repeat(64), sender = guest ? "b".repeat(64) : owner;
    const rows = parseCalls(calls,id);
    const actions = rows.map(r=>r.call);
    if (!start || start > Number.MAX_SAFE_INTEGER - (actions.length - 1)) fail("height");

    const initial = new Map([[owner,{balance:deployFee,nonce:0}]]);
    execute({action,fee:deployFee,nonce:0},owner,id,1,k=>{
      if(!initial.has(k)) initial.set(k,{balance:0,nonce:0});
      return initial.get(k);
    });
    const asset = initial.get(key);
    asset.balance = vault;
    const scenario = {
      network, sender, balance:100000, nonce:0, height:start, actions,
      contract:{key:key.slice(1), ...asset},
    };
    const steps = [];
    let fees = 0;
    let state = new Map([[sender,{balance:scenario.balance, nonce:0}],[key,asset]]);
    for (const [i, call] of actions.entries()) {
      const overlay = structuredClone(state);
      const item = k => {
        if (!overlay.has(k)) overlay.set(k,{balance:0,nonce:0});
        return overlay.get(k);
      };
      const fee = feeFor(call);
      const step = {index:i+1, height:start+i, fee};
      try {
        execute({action:call,fee,nonce:i},sender,"1".repeat(64),step.height,item);
        state = overlay;
        fees += fee;
        step.ok = true;
      } catch (e) {
        if (!(e instanceof Revert)) throw e;
        step.ok = false;
        step.reason = e.message;
      }
      const current = state.get(key);
      Object.assign(step,{funds:current.balance, slots:[...current.data.slots],
        balance:state.get(sender).balance, refund:guest ? state.get(owner)?.balance ?? 0 : 0});
      const {expected} = rows[i], actual = values(step);
      step.mismatches = [];
      // An unannotated call must still apply. A declared revert must match
      // the precise VM reason and the restored state after the rollback.
      if (!step.ok && !expected.has("revert"))
        step.mismatches.push({field:"revert", expected:"applied", actual:actual.revert});
      for (const [field,value] of expected) {
        const observed = actual[field] ?? "applied";
        if (observed !== value)
          step.mismatches.push({field, expected:value, actual:observed});
      }
      steps.push(step);
      if (!step.ok) break;
    }
    const checks = {
      count:rows.reduce((n,r)=>n+r.expected.size,0),
      failed:steps.find(s=>s.mismatches.length)?.index ?? null,
      skipped:rows.length-steps.length,
    };
    checks.ok = !checks.failed && !checks.skipped;
    return {scenario, steps, fees, ok:steps.at(-1).ok, checks};
  }

  function replay(file, network) {
    const strings = ["network","name","source","height","funds","calls"];
    if (!file || file.format !== "QBX-VM1-checks-1" || typeof file.guest !== "boolean" ||
        Object.keys(file).length !== strings.length+2 || strings.some(k=>typeof file[k] !== "string"))
      fail("check file");
    if (file.network !== network) fail("network");
    const report = rehearse(compile(file.source,file.name).action,file);
    if (!report.checks.count) fail("no checks");
    return report;
  }
  return {compile,rehearse,record,replay};
}

export const {compile,rehearse,record,replay} = createEditor({ execute, feeFor, Revert });

if (import.meta.main) {
  try {
    const {setEnvironmentData} = await import("node:worker_threads");
    setEnvironmentData("qbx-devnet",7);
    const {CHAIN} = await import("./protocol.mjs");
    const {readFileSync,statSync} = await import("node:fs");
    const [cmd,path,...extra] = process.argv.slice(2);
    if (cmd !== "check" || !path || extra.length) throw Error("check FILE");
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 65536) throw Error("check file");
    const {checks,steps,fees} = replay(JSON.parse(readFileSync(path,"utf8")),CHAIN);
    console.log(JSON.stringify({network:CHAIN,checks,steps,fees},null,2));
    if (!checks.ok) process.exitCode = 2;
  } catch (e) {
    console.error("Cannot run checks / 无法运行检查",e.message,e.line ?? "",e.column ?? "");
    process.exitCode = 1;
  }
}
