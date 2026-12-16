#!/usr/bin/env node
// Bounded local monitoring. Read-only control RPCs, no timers after the final round.
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { setEnvironmentData } from "node:worker_threads";

const format = "QBX-monitor-1";
function invalid() {
  console.log(JSON.stringify({ format, status:"invalid", error:"check-arguments-or-configuration",
    usage:"node monitor.mjs 6|7 CLUSTER [samples] [intervalMs]" }));
  process.exitCode = 1;
}
const args = process.argv.slice(2);
if (import.meta.main) setEnvironmentData("qbx-devnet", Number(args[0]));
const { CHAIN, VERSION, SPACING, MAX_POOL, nat, hex, sha, encode } =
  await import("./protocol.mjs").catch(error => {
    if (!import.meta.main) throw error;
    invalid();
    process.exit(1);
  });
const { loadConfig, HYBRID_GROUP } = await import("./identity.mjs");
const { call } = await import("./peer.mjs");
const { connected } = await import("./readiness.mjs");

const timeout = 2000;
function requireValue(ok) {
  if (!ok) throw Error("invalid_monitor_input");
}
function controlEpoch(dir) {
  // A new server rewrites this file at startup. Never emit its path or port.
  return statSync(join(dir, "control.json"), { bigint: true }).mtimeNs;
}
const byteCount = n => typeof n === "string" && /^\d{1,32}$/.test(n);
async function inspect(dir, name, roster) {
  const absent = reason => ({ name, online:false, reason });
  try {
    const cfg = loadConfig(dir);
    if (cfg.id !== name || !isDeepStrictEqual(cfg.peers, roster.peers) ||
        cfg.transport !== roster.transport) return absent("configuration");
    const epoch = controlEpoch(dir);
    const [s, disk] = await Promise.all([
      call(dir, { cmd:"inspect", history:false }, timeout),
      call(dir, { cmd:"backup-space" }, timeout),
    ]);
    if (epoch !== controlEpoch(dir)) return absent("changed-during-read");
    const { height, id:hash, time } = s.head;
    const { rss, peakKiB, ledgerBytes } = s.resources;
    const { errors, pageTimeouts, reconnects } = s.stats;
    const { availableBytes, requiredBytes } = disk;
    const hybrid = roster.transport === "hybrid";
    const peers = s.peers.map(p => p.id);
    requireValue(s.network === CHAIN && s.version === VERSION && s.node === name &&
      s.transport === roster.transport && hex(hash,128) &&
      [height,time,rss,peakKiB,ledgerBytes,errors,pageTimeouts,reconnects,s.uptime,s.pending].every(nat) &&
      Array.isArray(s.ids) && s.pending === s.ids.length && s.pending <= MAX_POOL &&
      s.ids.every(id => hex(id,64)) && new Set(s.ids).size === s.pending &&
      peers.every(id => id !== name && Object.hasOwn(roster.peers,id)) &&
      new Set(peers).size === peers.length &&
      byteCount(availableBytes) && byteCount(requiredBytes));
    const transportOK = s.peers.every(p => p.tls === "TLSv1.3" &&
      ["in","out"].includes(p.direction) && p.auth === (hybrid ? "ml-dsa-87" : "ec") &&
      (!hybrid || p.direction === "in" || p.group === HYBRID_GROUP));
    return {
      name, online:true, height, hash, time, pending:s.pending, pool:sha(encode(s.ids.sort())),
      epoch, uptime:s.uptime, peers:peers.sort(), transportOK,
      rss, peakKiB, ledgerBytes, availableBytes, requiredBytes,
      backupSpace:BigInt(availableBytes) >= BigInt(requiredBytes), errors, pageTimeouts, reconnects,
    };
  } catch {
    return absent("unavailable");
  }
}

// Track results per process, retaining only the last successful sample per member.
// A process epoch, pool digest, full tips of divergent members and raw errors stay private.
export function tracker(transport) {
  const previous = new Map(), events = [];
  let rounds = 0, unhealthy = 0, priorReasons = "";
  return function record(nodes, nowSeconds = Math.floor(Date.now()/1000)) {
    rounds++;
    const online = nodes.filter(n => n.online);
    const missing = nodes.filter(n => !n.online).map(n => n.name);
    const reasons = [];
    if (missing.length) reasons.push("member-unavailable");
    if (online.length > 1 && !connected(online)) reasons.push("partition");
    const matching = online.length && online.every(n =>
      n.hash === online[0].hash && n.height === online[0].height);
    if (online.length && !matching) reasons.push("tip-mismatch");
    if (online.some(n => n.pool !== online[0].pool)) reasons.push("pending-mismatch");
    if (online.some(n => !n.transportOK)) reasons.push("transport-mismatch");
    if (online.some(n => !n.backupSpace)) reasons.push("low-backup-space");
    if (online.some(n => n.errors)) reasons.push("peer-errors");
    const restarts = [], stalled = [];
    const top = online.reduce((h,n) => Math.max(h,n.height),0);
    const members = nodes.map(n => {
      if (!n.online) return n;
      const { epoch, pool, hash, time, ...publicNode } = n;
      const old = previous.get(n.name);
      const restarted = !!old && (old.epoch !== epoch || old.uptime > n.uptime);
      if (restarted) restarts.push(n.name);
      const consecutive = old && !restarted && old.round + 1 === rounds && old.hash === hash;
      // Idle private chains have no automatic block producer. A stationary
      // tip alone is expected. Flag only delayed catch-up or a waiting queue.
      const behind = n.height < top;
      const lagging = consecutive && behind && old.behind;
      const waiting = consecutive && n.pending && old.pending &&
        nowSeconds - (time || old.firstPending) >= 2 * SPACING;
      if (lagging || waiting) stalled.push(n.name);
      const firstPending = consecutive && n.pending && old.pending ? old.firstPending : nowSeconds;
      previous.set(n.name, { epoch, hash, uptime:n.uptime, behind, firstPending,
        pending:n.pending, round:rounds });
      return { ...publicNode, behind:top - n.height, tipAgeSeconds:n.height ? Math.max(0,nowSeconds-time) : null };
    });
    if (stalled.length) reasons.push("stalled");
    if (reasons.length) unhealthy++;
    const key = JSON.stringify([reasons,missing,stalled]);
    if (key !== priorReasons || restarts.length) events.push({ round:rounds, reasons, missing, stalled, restarts });
    priorReasons = key;
    const status = !online.length ? "offline" : reasons.length ? "degraded" :
      unhealthy || events.some(e => e.restarts.length) ? "recovered" : "healthy";
    return {
      format, network:CHAIN, scope:"private-local", transport, rounds, status, unhealthy,
      reasons, missing, stalled, online:online.length, configured:nodes.length,
      tip:matching ? { height:online[0].height, hash:online[0].hash } : null,
      members, events:[...events],
    };
  };
}

export function sampler(root) {
  requireValue(typeof root === "string" && root.length);
  const { id, peers, transport } = loadConfig(join(root,"node1"));
  requireValue(id === "node1");
  const names = Object.keys(peers).sort((a,b) => Number(a.slice(4)) - Number(b.slice(4)));
  const record = tracker(transport);
  return async () => record(await Promise.all(
    names.map(name => inspect(join(root,name),name,{peers,transport}))));
}

export async function monitor(root, samples = 1, intervalMs = 1000) {
  requireValue(nat(samples) && samples >= 1 && samples <= 60 &&
    nat(intervalMs) && intervalMs >= 250 && intervalMs <= 5000 && (samples - 1) * intervalMs <= 180000);
  const sample = sampler(root);
  let result;
  for (let round=0; round<samples; round++) {
    if (round) await sleep(intervalMs);
    result = await sample();
  }
  return result;
}

if (import.meta.main) {
  try {
    const [version,root,count="1",delay="1000"] = args;
    requireValue(args.length >= 2 && args.length <= 4 && ["6","7"].includes(version) &&
      existsSync(new URL("./qbx"+version+".mjs",import.meta.url)) &&
      /^[1-9]\d?$/.test(count) && /^[1-9]\d{2,3}$/.test(delay));
    const report = await monitor(root,Number(count),Number(delay));
    console.log(JSON.stringify(report));
    if (report.reasons.length) process.exitCode = 2;
  } catch {
    invalid();
  }
}
