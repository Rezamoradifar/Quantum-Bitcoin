import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildSync } from "esbuild";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  readCoreView,
  replayCore,
  coreAddress,
  displayCoreAddress,
  MAX_HISTORY,
  ANCHOR,
} from "../core/core-view.mjs";
import {
  checkedAddress,
  GENESIS,
  CHAIN,
  build,
  header,
  payment,
  pubkey,
  addr,
  clock,
  txid,
} from "../lab/protocol.mjs";
import { cluster, run, until } from "../lab/test/cluster.mjs";

const raw = readFileSync("core/core-record.json", "utf8");
const exported = readFileSync("public/QBX-Core-Example.jsonl", "utf8");
const jsonl = (items) =>
  new Blob([items.map((x) => JSON.stringify(x)).join("\n") + "\n"]);
test("recorded Core view and local signature replay agree with Python and the selected tip", async () => {
  const x = readCoreView(raw);
  assert.equal(ANCHOR, GENESIS.id);
  assert.equal(x.blocks.length, 12);
  assert.equal(x.confirmed.length, 12);
  assert.equal(x.pending.length, 7);
  assert.ok(x.pending.every((p) => p.seen === 3));
  assert.equal(x.report.connected, true);
  assert.equal(x.report.matching, true);
  const replay = await replayCore(new Blob([exported]));
  const python = JSON.parse(
    execFileSync("python3", ["lab/verify.py", "public/QBX-Core-Example.jsonl"]),
  );
  assert.equal(replay.hash, x.base.hash);
  assert.deepEqual(
    { ...replay, accounts: Object.fromEntries(replay.accounts) },
    python,
  );
  const address = x.blocks[0].miner;
  assert.equal(displayCoreAddress(address), checkedAddress(address));
  assert.equal(coreAddress(checkedAddress(address).toUpperCase()), address);
  assert.equal(
    coreAddress(checkedAddress(address).replace("qbx6", "qbx5")),
    null,
  );
  assert.equal(coreAddress("z".repeat(64)), null);
});
test("stale live snapshots expire, offline reports retain their capture time and invalid records are rejected", () => {
  const view = JSON.parse(raw);
  readCoreView(raw, view.report.at + 20);
  assert.throws(() => readCoreView(raw, view.report.at + 21), /stale/);
  assert.throws(() => readCoreView(raw, view.report.at - 5), /stale/);
  for (const change of [
    (x) => x.blocks[0].ids.reverse(),
    (x) => x.blocks[0].nonce++,
    (x) => (x.blocks[1].hash = "0".repeat(128)),
    (x) => x.report.nodes[0].pending++,
    (x) => (x.report.nodes[0].hash = "f".repeat(128)),
    (x) => (x.pending[0].seen = 4),
    (x) => (x.pending[1] = x.pending[0]),
    (x) => (x.report.network = "QBX-testnet-v5"),
    (x) => (x.pending[0].id = x.blocks[0].ids[0]),
    (x) => x.blocks.pop(),
    (x) => (x.account = "extra"),
  ]) {
    const bad = structuredClone(view);
    change(bad);
    assert.throws(() => readCoreView(JSON.stringify(bad)));
  }
});
test("history verification stops at damaged signatures, invalid balances, wrong roots, size limits and cancellation", async () => {
  const rows = exported
    .trimEnd()
    .split("\n")
    .map((v) => JSON.parse(v));
  for (const [change, why] of [
    [(x) => (x[0].genesis = "0".repeat(128)), /genesis/],
    [(x) => (x[4].txs[0].sig = "0".repeat(9254)), /signature/],
    [(x) => (x[4].txs[0].amount = 21000000 * 100000000), /balance/],
    [(x) => (x[4].root = "0".repeat(64)), /root/],
    [(x) => (x[4].bits += 1), /difficulty/],
    [(x) => (x[5].prev = x[1].prev), /link/],
    [(x) => x.pop(), /incomplete/],
  ]) {
    const bad = structuredClone(rows);
    change(bad);
    await assert.rejects(replayCore(jsonl(bad)), why);
  }
  await assert.rejects(replayCore({ size: MAX_HISTORY + 1 }), /limit/);
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(
    replayCore(new Blob([exported]), { signal: ctrl.signal }),
    /cancelled/,
  );
  const g = await replayCore(
    jsonl([{ network: CHAIN, genesis: ANCHOR, height: 0, hash: ANCHOR }]),
  );
  assert.equal(g.accounts.size, 0);
});
test("full Core replay crosses the 16-block retarget and rejects a different tip", async () => {
  let h = GENESIS;
  const blocks = [];
  for (let i = 0; i < 18; i++) {
    const block = build(h, "a".repeat(64), [], clock() - 40000 + i * 1500);
    h = header(block, h);
    blocks.push(block);
  }
  assert.equal(h.bits, 11);
  const meta = {
    network: CHAIN,
    genesis: ANCHOR,
    height: h.height,
    hash: h.id,
  };
  const replay = await replayCore(jsonl([meta, ...blocks]));
  assert.equal(replay.hash, h.id);
  assert.equal(replay.work, h.work);
  assert.equal(replay.supply, h.supply);
  await assert.rejects(
    replayCore(jsonl([{ ...meta, hash: ANCHOR }, ...blocks])),
    /incomplete/,
  );
});
test("snapshot and verified addresses stay separate from the wallet in English and Simplified Chinese", () => {
  const folder = mkdtempSync(join(tmpdir(), "qbx-core-view-"));
  try {
    const outfile = join(folder, "app.cjs");
    buildSync({
      stdin: {
        contents: `
    import {CoreExplorer,filterCore} from "./app/CoreExplorer.jsx";
    import {renderToStaticMarkup} from "react-dom/server";
    export {filterCore};
    export function render(zh,localBuild){
      return renderToStaticMarkup(<CoreExplorer zh={zh} t={(a,b)=>zh?b:a} localBuild={localBuild} CopyValue={({value})=><span>{value}</span>}/>);
    }`,
        loader: "jsx",
        resolveDir: process.cwd(),
      },
      platform: "node",
      bundle: true,
      jsx: "automatic",
      format: "cjs",
      outfile,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    const { render, filterCore } = createRequire(import.meta.url)(outfile);
    for (const zh of [false, true]) {
      const hosted = render(zh, false),
        local = render(zh, true);
      assert.ok(
        hosted.includes(zh ? "测试记录 · 离线" : "Recorded test · Offline"),
      );
      assert.ok(hosted.includes(zh ? "验证历史" : "Verify history"));
      assert.ok(
        local.includes(zh ? "正在检查本地软件包" : "Checking the local bundle"),
      );
      assert.doesNotMatch(local, /Recorded test · Offline|测试记录 · 离线/);
      assert.doesNotMatch(hosted, /href="#wallet"/);
      if (!zh) assert.doesNotMatch(hosted, /\p{Script=Han}/u);
    }
    const v = readCoreView(raw);
    assert.deepEqual(filterCore(v, v.pending[2].id, "blocks"), [v.pending[2]]);
    assert.deepEqual(filterCore(v, v.confirmed[0].id, "pending"), [
      v.confirmed[0],
    ]);
    assert.deepEqual(filterCore(v, v.base.hash, "blocks"), [v.blocks[0]]);
    assert.deepEqual(filterCore(v, "#12", "blocks"), [v.blocks[0]]);
    assert.ok(
      filterCore(v, checkedAddress(v.blocks[0].miner), "blocks").length,
    );
    assert.equal(filterCore(v, "qbx5:bad", "blocks").length, 0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
test("inspect from a running cluster covers pending, confirmed, an offline peer and bounded headers", async (t) => {
  const n = await cluster(2);
  t.after(n.close);
  const root = join(n.dir(1), "..");
  const view = () => readCoreView(JSON.stringify(run("inspect", root)));
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  await n.start(1);
  await n.start(2);
  assert.equal(view().base.hash, ANCHOR);
  let h = GENESIS;
  for (let i = 0; i < 17; i++) {
    const block = build(h, addr(pubkey(key)), [], clock() - 26000 + i * 1400);
    h = header(block, h);
    await n.rpc(1, "publish", { block });
  }
  await n.matched([1, 2], 17);
  const tx = payment(key, "b".repeat(64), 9, 0);
  await n.rpc(1, "submit", { tx });
  await until(
    async () => (await n.status(2)).pending === 1,
    "transaction propagation",
  );
  const snapshot = view();
  assert.deepEqual(snapshot.pending, [{ id: txid(tx), seen: 2 }]);
  assert.equal(snapshot.blocks.length, 16);
  assert.equal(snapshot.blocks.at(-1).height, 2);
  await n.stop(2);
  assert.deepEqual(view().pending, [{ id: txid(tx), seen: 1 }]);
  await n.mine(1, "c".repeat(64));
  const x = view();
  assert.equal(x.report.online, 1);
  assert.equal(x.confirmed[0].id, txid(tx));
  assert.equal(x.pending.length, 0);
});
