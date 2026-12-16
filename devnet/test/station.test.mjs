import test from "node:test";
import assert from "node:assert/strict";
import {
  activity,
  readReport,
  validateBook,
  makeRequest,
  parseRequest,
} from "../core/station.mjs";
import { CAP } from "../core/network.mjs";
import { cluster, run } from "../lab/test/cluster.mjs";
import { join } from "node:path";
const a = "a".repeat(64);
test("payment requests use exact v5 units and never start transfers", () => {
  for (const amount of ["", "0.00000001", "21000000", "1.25"]) {
    assert.deepEqual(parseRequest(makeRequest(a, amount)), {
      address: a,
      amount,
    });
  }
  assert.equal(parseRequest(makeRequest(a, "1.2500")).amount, "1.25");
  const code = makeRequest(a, "0.1");
  for (const bad of [
    code.replace("v5", "v6"),
    code + "&amount=2",
    code + "#misc",
    code.replace("0.1", "0"),
    code.replace("0.1", "1.000000001"),
    "https://example.com/",
    a,
  ])
    assert.throws(() => parseRequest(bad));
});
test("address book preserves bilingual labels, rejects invalid and duplicate records", () => {
  const entry = { label: "Wallet 钱包", address: a };
  assert.deepEqual(validateBook([entry]), [entry]);
  for (const data of [
    [entry, entry],
    [{ ...entry, label: "" }],
    [{ ...entry, address: "0" }],
    {},
    null,
    Array(51).fill(entry),
  ])
    assert.throws(() => validateBook(data));
});
test("metrics allow one additional interval sample, retain base units and omit rewards", () => {
  const samples = Array.from({ length: 65 }, (_, i) => ({
    height: 65 - i,
    time: 9000 - 60 * i,
    bits: 12,
    amount: i === 0 ? 1 : CAP,
  }));
  const result = activity(samples, 64);
  assert.equal(result.bars[0].height, 2);
  assert.equal(result.average, 60);
  assert.equal(result.volume, "1323000000.00000001");
  assert.equal(activity(samples, 16).bars.length, 16);
  assert.equal(activity([], 64).average, null);
  assert.equal(
    activity([{ ...samples[0], height: 1, amount: null }], 16).volume,
    "0",
  );
  assert.throws(() => activity(samples.reverse(), 64));
});
test("Core snapshots work with real local processes and accurately report partitions", async (t) => {
  const net = await cluster(2);
  t.after(net.close);
  const sample = () => run("report", join(net.tmp, "nodes"));
  const read = (x) => readReport(JSON.stringify(x));
  const off = read(sample());
  assert.equal(off.online, 0);
  assert.equal(off.matching, false);
  await net.start(1);
  await net.start(2);
  await net.mine(1, a);
  await net.matched([1, 2], 1);
  const x = sample();
  const both = read(x);
  assert.ok(both.matching && both.connected);
  x.nodes[1].peers = [];
  assert.ok(!read(x).connected && read(x).matching);
  x.nodes[1].hash = "1".repeat(128);
  assert.equal(read(x).matching, false);
  for (const bad of [
    { ...x, network: "QBX-testnet-v5" },
    { ...x, extra: 1 },
    { ...x, nodes: [x.nodes[0], x.nodes[0]] },
    { ...x, nodes: [x.nodes[0], { ...x.nodes[1], rss: -1 }] },
  ])
    assert.throws(() => read(bad));
  assert.throws(() => readReport("x".repeat(65537)));
});
