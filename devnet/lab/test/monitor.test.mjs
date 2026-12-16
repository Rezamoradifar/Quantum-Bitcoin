import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { isMainThread, setEnvironmentData, Worker, workerData } from "node:worker_threads";

if (isMainThread) {
  const { tracker } = await import("../monitor.mjs");
  const { SPACING } = await import("../protocol.mjs");
  test("monitor distinguishes idle, stale queue, stalled sync, faults, recovery and restart", () => {
    const observe = tracker("hybrid");
    const peers = [1,2,3].map(i => ({
      name:"node" + i, online:true, height:22, hash:"tip", time:100, epoch:10n,
      uptime:90, pending:0, pool:"same", peers:[1,2,3].filter(j=>i!==j).map(j=>"node"+j),
      transportOK:true, backupSpace:true, errors:0,
    }));
    assert.equal(observe(peers,100).status,"healthy");
    const later = 100 + 2 * SPACING;
    assert.equal(observe(peers,later).status,"healthy");
    for (const p of peers) p.pending = 1;
    assert.deepEqual(observe(peers,later).stalled,[]);
    assert.deepEqual(observe(peers,later + 1).stalled,["node1","node2","node3"]);
    for (const p of peers) p.pending = 0;
    peers[0].height--;
    peers[0].hash = "before";
    peers[0].pool = "other";
    const split = observe(peers,later+2);
    assert.deepEqual(split.reasons,["tip-mismatch","pending-mismatch"]);
    assert.equal(split.tip,null);
    assert.equal(split.members[0].behind,1);
    assert.deepEqual(observe(peers,later+3).stalled,["node1"]);
    Object.assign(peers[0],{transportOK:false, backupSpace:false, errors:1, peers:[]});
    const faults = observe(peers,later+4);
    for(const reason of ["transport-mismatch","low-backup-space","peer-errors","partition"])
      assert.ok(faults.reasons.includes(reason));
    peers[0] = {...peers[1],name:"node1", peers:["node2","node3"], epoch:11n};
    const back = observe(peers,later+5);
    assert.equal(back.status,"recovered");
    assert.deepEqual(back.events.at(-1).restarts,["node1"]);
    assert.equal(back.unhealthy,4);
    assert.doesNotMatch(JSON.stringify(back),/"epoch"|"pool"/);
    assert.equal(observe(peers.map(({name})=>({name,online:false}))).status,"offline");
  });

  for (const version of [6,7]) {
    if (version === 7 && !existsSync(new URL("../qbx7.mjs",import.meta.url))) continue;
    test("Core 0." + version + " monitor notices real relay outage and process restart", async () => {
      const w = new Worker(import.meta.filename,{workerData:version});
      const [code] = await once(w,"exit");
      assert.equal(code,0);
    });
  }
} else {
  setEnvironmentData("qbx-devnet",workerData);
  const { cluster, until } = await import("./cluster.mjs");
  const { sampler, monitor } = await import("../monitor.mjs");
  const { CHAIN } = await import("../protocol.mjs");
  const net = await cluster(3, "line");
  try {
    const root = dirname(net.dir(1));
    const read = sampler(root);
    const run = (exit,...args) => {
      const p = spawnSync(process.execPath, ["monitor.mjs", String(workerData), root,...args],
        { cwd:new URL("../",import.meta.url), encoding:"utf8", timeout:15000 });
      assert.equal(p.status,exit,p.stderr + p.stdout);
      assert.equal(p.stderr,"");
      assert.doesNotMatch(p.stdout,/BEGIN|127\.0\.0\.1|\.key|\.pem|lastError|"port"|"tls"|"ids"|pin|control\.json/);
      assert.ok(!p.stdout.includes(net.tmp));
      return JSON.parse(p.stdout);
    };
    assert.equal(run(1,"61","250").status,"invalid");
    assert.equal(run(1,"60","5000").status,"invalid");
    assert.equal(run(1,"2","1").status,"invalid");
    assert.equal(run(2).status,"offline");
    const linked = () => until(async () => (await net.status(2)).peers.length === 2 &&
      (await net.status(1)).peers.length === 1 && (await net.status(3)).peers.length === 1,"connected");
    for (const n of [1,2,3]) await net.start(n);
    await linked();
    const online = await read();
    assert.equal(online.status,"healthy");
    assert.equal(online.network,CHAIN);
    assert.equal(online.transport,process.env.QBX_TRANSPORT ?? "standard");
    assert.equal(online.tip.height,0);
    assert.ok(online.members.every(n=>n.backupSpace && n.peakKiB && n.rss && n.ledgerBytes &&
      n.pending === 0 && n.transportOK && n.errors === 0));
    await net.stop(2);
    const lost = await read();
    assert.deepEqual(lost.missing,["node2"]);
    assert.ok(lost.reasons.includes("partition"));
    assert.equal(run(2).status,"degraded");
    await net.start(2);
    await linked();
    const recovered = await read();
    assert.equal(recovered.status,"recovered");
    assert.equal(recovered.rounds,3);
    assert.equal(recovered.unhealthy,1);
    assert.equal(recovered.tip.hash,online.tip.hash);
    assert.deepEqual(recovered.events.at(-1).restarts,["node2"]);
    assert.deepEqual(recovered.events[1].missing,["node2"]);
    assert.equal(online.events.length,1);
    assert.equal(run(0,"2","250").rounds,2);
    await assert.rejects(monitor(root,61),/invalid_monitor_input/);
  } finally { await net.close(); }
}
