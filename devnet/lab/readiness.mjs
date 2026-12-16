// Evaluate one private rehearsal. No remote connections, wallet reads or writes.
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { CHAIN, VERSION, check, sha, encode } from "./protocol.mjs";
import { call } from "./peer.mjs";
import { loadConfig } from "./identity.mjs";

// Count only bidirectional connections. Removing one vertex must leave
// all remaining members reachable to pass the relay-loss rehearsal.
export function connected(nodes, skip) {
  const edges = new Map(nodes.filter(n => n.name !== skip).map(n => [n.name, n.peers]));
  const seen = new Set(), queue = [edges.keys().next().value];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name) || !edges.has(name)) continue;
    seen.add(name);
    for (const peer of edges.get(name))
      if (edges.get(peer)?.includes(name)) queue.push(peer);
  }
  return seen.size > 0 && seen.size === edges.size;
}

export function evaluate(nodes) {
  const reasons = [];
  if (nodes.length < 3) reasons.push("need-three-nodes");
  if (nodes.some(n => !n.online)) reasons.push("member-unavailable");
  else {
    const first = nodes[0];
    if (!first.height) reasons.push("no-blocks");
    if (nodes.some(n => n.hash !== first.hash || n.height !== first.height))
      reasons.push("tip-mismatch");
    if (nodes.some(n => n.pool !== first.pool)) reasons.push("pending-mismatch");
    if (nodes.some(n => n.errors)) reasons.push("peer-errors");
    if (!connected(nodes)) reasons.push("partition");
    else if (nodes.some(n => !connected(nodes, n.name))) reasons.push("single-relay");
  }
  return reasons;
}

async function observe(root, peers) {
  return Promise.all(Object.keys(peers).sort().map(async name => {
    try {
      const dir = join(root, name);
      const cfg = loadConfig(dir);
      check(cfg.id === name && isDeepStrictEqual(cfg.peers, peers), "roster");
      const s = await call(dir, {cmd:"inspect",history:false}, 5000);
      check(s.network === CHAIN && s.version === VERSION && s.node === name &&
        s.pending === s.ids.length && s.peers.every(p => p.tls === "TLSv1.3"), "sample");
      return {name,online:true,height:s.head.height,hash:s.head.id,
        peers:s.peers.map(p => p.id).sort(),errors:s.stats.errors,
        pending:s.pending,pool:sha(encode(s.ids.sort()))};
    } catch { return {name,online:false}; }
  }));
}

export async function rehearsal(root) {
  check(root, "Cluster folder required / 需要集群目录");
  const { peers } = loadConfig(join(root,"node1"));
  const before = await observe(root,peers);
  const reasons = evaluate(before);
  let verified = 0;
  if (!reasons.length) {
    // Replay one member at a time to avoid pausing every node at once.
    for (const n of before) {
      try {
        const a = await call(join(root,n.name), {cmd:"audit"},120000);
        check(a.chain === CHAIN && a.head.id === n.hash && a.head.height === n.height &&
          a.pending === n.pending, "changed");
        verified++;
      } catch {
        reasons.push("replay-incomplete");
        break;
      }
    }
    const after = await observe(root,peers);
    if (!isDeepStrictEqual(before, after)) reasons.push("changed-during-replay");
  }
  return {format:"QBX-rehearsal-1",network:CHAIN,scope:"private-local",
    mainnet:false,passed:!reasons.length,reasons,verified,nodes:before};
}
