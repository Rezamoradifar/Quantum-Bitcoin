#!/usr/bin/env node
// Local collection and offline comparison for isolated QBX lab rehearsals.
import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { sign, verify, X509Certificate } from "node:crypto";
import { join } from "node:path";
import { isIP } from "node:net";
import { isDeepStrictEqual } from "node:util";
import { setEnvironmentData } from "node:worker_threads";

const args = process.argv.slice(2);
const contracts = args[0] === "--contracts";
if (contracts) args.shift();
if (contracts || (existsSync(join(import.meta.dirname, "qbx7.mjs")) &&
    !existsSync(join(import.meta.dirname, "check.mjs")))) setEnvironmentData("qbx-devnet", 7);
const { CHAIN, VERSION, GENESIS, MAX_POOL, nat, hex, sha, encode } = await import("./protocol.mjs");
const { evaluate } = await import("./readiness.mjs");
const { call } = await import("./peer.mjs");
const { loadConfig } = await import("./identity.mjs");

const FORMAT = "QBX-fleet-1";
const MINUTE = 60_000;
const unsigned = ["height", "pending", "errors", "supply", "accounts", "transactions",
  "reconnects", "pageTimeouts", "uptime", "rss", "peakKiB", "ledgerBytes", "auditMs", "captured"];
const keys = ["format", "network", "version", "genesis", "roster", "round", "name",
  "hash", "pool", "peers", "previous", ...unsigned];
const bytes = body => encode([FORMAT, "private-rehearsal", ...keys.map(k => body[k])]);
const validRound = r => typeof r === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(r);
class Failure extends Error {}
function need(ok, reason) {
  if (!ok) throw new Failure(reason);
}
function read(file) {
  const stat = statSync(file);
  need(stat.isFile() && stat.size <= 16384, "file-size");
  return readFileSync(file, "utf8");
}
function exact(obj, names) {
  need(obj && typeof obj === "object" && !Array.isArray(obj) &&
    Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj,k)), "schema");
}
function roster({ network, genesis, peers, transport }) {
  const hybrid = transport === "hybrid";
  need(hybrid || transport === undefined || transport === "standard", "transport");
  if (process.env.QBX_TRANSPORT !== undefined)
    need(process.env.QBX_TRANSPORT === (transport ?? "standard"), "transport");
  need(network === CHAIN && genesis === GENESIS.id, "network");
  const names = Object.keys(peers).sort();
  const pins = new Set(), hosts = new Set(), endpoints = new Set();
  need(names.length >= 3 && names.length <= 16, "roster-size");
  const entries = names.map(name => {
    const { host, port, pin } = peers[name];
    need(/^node[1-9][0-9]?$/.test(name) && isIP(host) === 4 &&
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host) &&
      nat(port) && port >= 1024 && port <= 65535 && typeof pin === "string" &&
      /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(pin), "roster");
    pins.add(pin);
    hosts.add(host);
    endpoints.add(host + ":" + port);
    return [name, host, port, pin];
  });
  need(pins.size === names.length && endpoints.size === names.length, "duplicate-identity");
  const scope = [...hosts].some(h => h.startsWith("127.")) ? "loopback-present"
    : hosts.size === names.length ? "distinct-private-addresses" : "shared-private-address";
  return { names, peers, scope, hybrid, digest: sha(encode([network, genesis, hybrid, entries])) };
}
function validate(body, group, age) {
  exact(body, keys);
  need(body.format === FORMAT && body.network === CHAIN && body.version === VERSION &&
    body.genesis === GENESIS.id && body.roster === group.digest, "network-or-roster");
  need(group.names.includes(body.name) && validRound(body.round), "identity-or-round");
  need(unsigned.every(k => nat(body[k])) && body.pending <= MAX_POOL &&
    body.rss && body.peakKiB && body.ledgerBytes &&
    hex(body.hash, 128) && hex(body.pool, 64) &&
    (body.previous === null || hex(body.previous, 64)), "measurements");
  need(Array.isArray(body.peers) && body.peers.length === new Set(body.peers).size &&
    body.peers.every(p => p !== body.name && group.names.includes(p)), "peers");
  const elapsed = Date.now() - body.captured;
  need(elapsed >= -30000 && elapsed <= age, "expired-or-clock-skew");
}
function signed(file, group, certificate, age) {
  const report = JSON.parse(read(file));
  exact(report, ["body", "signature"]);
  const { body, signature } = report;
  validate(body, group, age);
  const cert = new X509Certificate(certificate(body.name));
  need(cert.fingerprint256 === group.peers[body.name].pin &&
    cert.validFromDate.getTime() <= body.captured && body.captured <= cert.validToDate.getTime(),
    "certificate");
  need(cert.publicKey.asymmetricKeyType === (group.hybrid ? "ml-dsa-87" : "ec"), "transport");
  const key = group.hybrid ? cert.publicKey : { key: cert.publicKey, dsaEncoding: "ieee-p1363" };
  need(hex(signature, group.hybrid ? 9254 : 128) &&
    verify(group.hybrid ? null : "sha256", bytes(body), key, Buffer.from(signature, "hex")), "signature");
  return body;
}

async function sample(dir, name) {
  const s = await call(dir, { cmd: "inspect", history: false }, 5000);
  need(s.network === CHAIN && s.version === VERSION && s.node === name &&
    s.pending === s.ids.length && s.peers.every(p => p.tls === "TLSv1.3"), "sample");
  const { rss, peakKiB, ledgerBytes } = s.resources;
  const { errors, reconnects, pageTimeouts } = s.stats;
  return {
    state: { height: s.head.height, hash: s.head.id, supply: s.head.supply,
      pending: s.pending, pool: sha(encode(s.ids.sort())), peers: s.peers.map(p => p.id).sort(), errors },
    metrics: { rss, peakKiB, ledgerBytes, reconnects, pageTimeouts, uptime: s.uptime },
  };
}

async function collect(dir, round, output, previous) {
  need(validRound(round), "round");
  const cfg = loadConfig(dir), group = roster(cfg), name = cfg.id;
  const old = previous && signed(previous, group, () => cfg.tls.cert, 24 * 60 * MINUTE);
  const before = await sample(dir, name);
  if (old) {
    need(old.name === name && old.round !== round && !old.previous &&
      old.captured < Date.now() && before.state.height > old.height, "no-advance");
    const cp = await call(dir, { cmd: "checkpoint", height: old.height });
    need(cp.network === CHAIN && cp.height === old.height && cp.hash === old.hash, "history-changed");
  }
  const start = performance.now();
  const a = await call(dir, { cmd: "audit" }, 120000);
  const auditMs = Math.ceil(performance.now() - start);
  const { state, metrics } = await sample(dir, name);
  need(isDeepStrictEqual(before.state, state) && a.chain === CHAIN && a.head.id === state.hash &&
    a.head.height === state.height && a.head.supply === state.supply && a.pending === state.pending,
    "changed-during-replay");
  const body = { format: FORMAT, network: CHAIN, version: VERSION, genesis: GENESIS.id,
    roster: group.digest, round, name, ...state, ...metrics, accounts: a.accounts,
    transactions: a.transactions, auditMs, captured: Date.now(),
    previous: old ? sha(bytes(old)) : null };
  validate(body, group, MINUTE);
  // Only a fixed, domain-separated diagnostic array can be signed here.
  const key = group.hybrid ? cfg.tls.key : { key: cfg.tls.key, dsaEncoding: "ieee-p1363" };
  const signature = sign(group.hybrid ? null : "sha256", bytes(body), key).toString("hex");
  writeFileSync(output, JSON.stringify({ body, signature }) + "\n", { flag: "wx", mode: 0o600 });
  return { passed: true, stage: "collected", round, name, height: body.height, auditMs };
}

function inspectRound(group, round, files, certificate, age, prior) {
  need(validRound(round) && files.length === group.names.length, "round-or-count");
  const nodes = files.map(file => signed(file, group, certificate, age));
  const names = new Set(nodes.map(n => n.name));
  need(names.size === group.names.length && nodes.every(n => n.round === round), "member-or-round");
  nodes.sort((a,b) => group.names.indexOf(a.name) - group.names.indexOf(b.name));
  const times = nodes.map(n => n.captured);
  need(Math.max(...times) - Math.min(...times) <= 5 * MINUTE, "capture-spread");
  const reasons = evaluate(nodes.map(n => ({ ...n, online: true })));
  for (const key of ["supply", "accounts", "transactions", "pending"])
    if (nodes.some(n => n[key] !== nodes[0][key])) reasons.push(key + "-mismatch");
  need(!reasons.length, reasons.join(","));
  for (const [i,n] of nodes.entries()) {
    if (!prior) need(n.previous === null, "baseline-required");
    else need(n.previous === sha(bytes(prior[i])) && n.height > prior[i].height &&
      n.captured > Math.max(...prior.map(p => p.captured)), "continuity");
  }
  return nodes;
}

function compare(root, round, files, oldRound) {
  // Read only the trusted initial roster and public certificates, never a remote URL.
  const group = roster(JSON.parse(read(join(root, "node1", "config.json"))));
  const cert = name => read(join(root, name, "transport.pem"));
  const count = group.names.length;
  need(files.length === count * (oldRound ? 2 : 1), "report-count");
  const prior = oldRound && inspectRound(group, oldRound, files.slice(0, count), cert, 24 * 60 * MINUTE);
  const nodes = inspectRound(group, round, files.slice(-count), cert, 15 * MINUTE, prior);
  const { height, hash, accounts, transactions, supply, pending } = nodes[0];
  return { passed: true, scope: group.scope, reportSignature: group.hybrid ? "ML-DSA-87" : "ECDSA-P256", round, verified: count, height, hash,
    accounts, transactions, supply, pending, baseline: prior ? oldRound : null,
    advancedBlocks: prior ? height - prior[0].height : null,
    measurements: nodes.map(({ name, captured, rss, peakKiB, ledgerBytes, uptime, auditMs,
      reconnects, pageTimeouts }) => ({ name, captured, rss, peakKiB, ledgerBytes, uptime,
        auditMs, reconnects, pageTimeouts })) };
}

async function main([action, path, round, ...rest]) {
  if (action === "collect" && [1,2].includes(rest.length)) return collect(path, round, ...rest);
  if (action === "compare" && rest.length) return compare(path, round, rest);
  if (action === "recover" && validRound(round) && round !== rest[0] && rest.length > 1)
    return compare(path, rest[0], rest.slice(1), round);
  throw new Failure("usage-see-FLEET.md");
}

const context = { format: FORMAT, network: CHAIN, mainnet: false };
try {
  console.log(JSON.stringify({ ...context, ...await main(args) }));
} catch (error) {
  const reason = error instanceof Failure ? error.message :
    error.code === "EEXIST" ? "file-exists" : "check-local-node-or-files";
  console.log(JSON.stringify({ ...context, passed: false, reasons: reason.split(",") }));
  process.exitCode = 2;
}
