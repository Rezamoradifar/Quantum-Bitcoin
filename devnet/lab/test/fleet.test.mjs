import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { setEnvironmentData } from "node:worker_threads";
const lab = join(import.meta.dirname, "..");
const version7 = existsSync(join(lab, "qbx7.mjs")) &&
  (process.argv.includes("--contracts") || !existsSync(join(lab, "check.mjs")));
if (version7) setEnvironmentData("qbx-devnet", 7);
const { cluster, until } = await import("./cluster.mjs");
const { CHAIN } = await import("../protocol.mjs");

const read = file => JSON.parse(readFileSync(file, "utf8"));
const initialTransport = file => read(file).transport === "hybrid" ? "ML-DSA-87" : "ECDSA-P256";
function run(exit, ...args) {
  const cmd = [join(lab, "fleet.mjs"), ...(version7 ? ["--contracts"] : []), ...args];
  const p = spawnSync(process.execPath, cmd, { encoding: "utf8", timeout: 30000 });
  assert.equal(p.status, exit, p.stderr + p.stdout);
  const out = JSON.parse(p.stdout);
  assert.equal(out.network, CHAIN);
  assert.equal(out.mainnet, false);
  assert.equal(out.passed, exit === 0);
  assert.doesNotMatch(p.stdout + p.stderr, /BEGIN|127\.0\.0\.1|\.key|\.pem|qbx-process-|signature":/);
  return out;
}

test("offline comparison needs only public roster data and verifies both recovery rounds", async t => {
  const net = await cluster(3, "discovery");
  t.after(() => net.close());
  const ids = [1, 2, 3], first = "base_1204", second = "after_1205";
  const root = join(net.tmp, "public-roster");
  const config = join(root, "node1", "config.json");
  const output = (round, i) => join(net.tmp, round + "-" + i + ".json");
  const base = ids.map(i => output(first, i)), after = ids.map(i => output(second, i));
  const mesh = () => until(async () =>
    (await Promise.all(ids.map(net.status))).every(n => n.peers.length === 2), "mesh");
  for (const i of ids) {
    await net.start(i);
    const dir = join(root, "node" + i);
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(net.dir(i), "transport.pem"), join(dir, "transport.pem"));
  }
  copyFileSync(join(net.dir(1), "config.json"), config);
  await mesh();
  await net.mine(1, "a".repeat(64));
  await net.matched(ids, 1);
  for (const i of ids) {
    const file = base[i-1];
    run(0, "collect", net.dir(i), first, file);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.doesNotMatch(readFileSync(file,"utf8"), /BEGIN|127\.0\.0\.1|\.key|\.pem|qbx-process-|"pin"|\.sqlite/);
  }
  assert.deepEqual(run(2, "collect", net.dir(1), first, base[0]).reasons, ["file-exists"]);
  const report = run(0, "compare", root, first, base[2], base[0], base[1]);
  assert.equal(report.verified, 3);
  assert.equal(report.scope, "loopback-present");
  assert.equal(report.height, 1);
  assert.equal(report.reportSignature, initialTransport(config));
  assert.ok(report.measurements.every(m => m.rss > 0 && m.peakKiB > 0 && m.ledgerBytes > 0 &&
    m.auditMs >= 0 && m.reconnects >= 0 && m.pageTimeouts >= 0 && m.uptime >= 0));
  const compareFails = (reason, ...files) =>
    assert.deepEqual(run(2, "compare", root, first, ...files).reasons, [reason]);
  compareFails("report-count", ...base.slice(1));
  compareFails("member-or-round", base[0], base[1], base[1]);
  assert.deepEqual(run(2,"compare",root,second,...base).reasons,["member-or-round"]);
  const modified = join(net.tmp, "modified.json");
  for (const [field, value, reason] of [
    ["captured", 100, "expired-or-clock-skew"],
    ["hash", "9".repeat(128), "signature"],
    ["rss", -1, "measurements"],
    ["peers", ["node4"], "peers"],
    ["network", "other", "network-or-roster"],
    ["extra", "text", "schema"],
  ]) {
    const changed = read(base[0]);
    changed.body[field] = value;
    writeFileSync(modified, JSON.stringify(changed));
    compareFails(reason, modified, ...base.slice(1));
  }
  const initial = read(config);
  const changed = structuredClone(initial);
  changed.peers.node2.port = 40000;
  writeFileSync(config, JSON.stringify(changed));
  compareFails("network-or-roster", ...base);
  writeFileSync(config, JSON.stringify(initial));
  copyFileSync(join(net.dir(3), "transport.pem"), join(root, "node2", "transport.pem"));
  compareFails("certificate", ...base);
  copyFileSync(join(net.dir(2), "transport.pem"), join(root, "node2", "transport.pem"));

  assert.deepEqual(run(2,"collect",net.dir(1),second,after[0],base[0]).reasons, ["no-advance"]);
  await net.stop(2);
  run(2, "collect", net.dir(2), second, after[1], base[1]);
  assert.ok(!existsSync(after[1]));
  await net.mine(3, "b".repeat(64));
  await net.matched([1, 3], 2);
  await net.start(2);
  await mesh();
  await net.matched(ids, 2);
  for (const i of ids) run(0, "collect", net.dir(i), second, after[i-1], base[i-1]);
  for (const i of ids) await net.stop(i);
  assert.ok(run(2, "compare", root, second, base[0], after[1], after[2]).reasons.includes("member-or-round"));
  assert.deepEqual(run(2,"compare",root,second,...after).reasons,["baseline-required"]);
  const recovered = run(0, "recover", root, first, second, ...base, ...after.reverse());
  assert.equal(recovered.height, 2);
  assert.equal(recovered.advancedBlocks, 1);
  assert.equal(recovered.baseline, first);
  assert.equal(recovered.verified, 3);
});
