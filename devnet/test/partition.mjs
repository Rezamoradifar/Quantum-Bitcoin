/** Extra Linux integration run. Use node test/partition.mjs [--package] [--full-pool] [--contracts]. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { generateKeyPairSync, createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

import { setEnvironmentData } from "node:worker_threads";

const contracts = process.argv.includes("--contracts");
if (contracts) setEnvironmentData("qbx-devnet", 7);
const full = process.argv.includes("--full-pool");
const packaged = process.argv.includes("--package");
const workspace = mkdtempSync(join(tmpdir(), "qbx-test-line-"));
const root = join(import.meta.dirname, "..");
const stem = contracts ? "QBX-Core-0.7.0" : "QBX-Core-0.6.0";
let net;
try {
  let directory = join(root, "lab");
  if (packaged) {
    const file = join(root, "public", stem + ".zip");
    const sha = readFileSync(
      join(root, "public", stem + ".sha256"),
      "utf8",
    ).split(" ")[0];
    assert.equal(
      createHash("sha256").update(readFileSync(file)).digest("hex"),
      sha,
    );
    execFileSync("python3", ["-m", "zipfile", "-e", file, workspace], {
      timeout: 15000,
    });
    directory = join(workspace, stem);
  }
  const moduleAt = (name) => import(pathToFileURL(join(directory, name)).href);
  const { cluster, until, run } = await moduleAt("test/cluster.mjs");
  const { payment, actionTx, addr, pubkey, UNIT, MAX_TX, MAX_POOL, PROFILE, clock } =
    await moduleAt("protocol.mjs");
  const all = [1, 2, 3, 4, 5],
    edges = [1, 2, 4, 5];
  const total = full ? MAX_POOL : 128;
  const perSender = total / edges.length;
  const blockCount = total / MAX_TX;
  const delayMs = full ? 1600 : 350;
  net = await cluster(5, "line");
  const start = (id) => net.start(id, { smallHeap: true });
  for (const id of all) await start(id);
  const senders = edges.map((peer, i) => {
    const sk = generateKeyPairSync("ml-dsa-87").privateKey;
    return {
      peer,
      sk,
      address: addr(pubkey(sk)),
      amount: i + 1,
      fees: 0,
      nonce: 0,
    };
  });
  const receiver = "e".repeat(64);
  async function produce(peer, address) {
    if (PROFILE === "velocity" || PROFILE === "rapid") {
      const previous = (await net.status(peer)).head.time;
      await until(() => clock() > previous, "next clock tick", 5000);
    }
    await net.mine(peer, address);
  }
  for (const s of senders) await produce(3, s.address);
  await net.matched(all, 4);
  let app;
  if (contracts) {
    const owner = senders[0];
    const tx = actionTx(
      owner.sk,
      ["deploy", "Shared", ["GET0", "A", "ADD", "SET0"]],
      owner.nonce++,
    );
    owner.fees += tx.fee;
    app = (await net.rpc(3, "submit", { tx })).id;
    await produce(3, receiver);
    await net.matched(all, 5);
  }
  const ids = [];
  async function send(first, last) {
    for (let n = first; n < last; n++) {
      const group = await Promise.all(
        senders.map((s) => {
          const tx = contracts
            ? actionTx(s.sk, ["call", app, s.amount, 0], s.nonce++)
            : payment(s.sk, receiver, s.amount, s.nonce++);
          s.fees += tx.fee ?? 0;
          return net.rpc(s.peer, "submit", { tx });
        }),
      );
      for (const r of group) {
        assert.ok(r.added);
        ids.push(r.id);
      }
    }
  }
  async function pending(nodes, size) {
    await until(
      async () =>
        (await Promise.all(nodes.map(net.status))).every(
          (s) => s.pending === size,
        ),
      "expected pending count " + size,
      45000,
    );
  }
  await net.paused(3, async () => {
    await send(0, 4);
    await wait(delayMs);
    await pending(edges, 8);
  });
  await pending(all, 16);
  await net.stop(3, "SIGKILL");
  await until(
    async () =>
      (await Promise.all([2, 4].map(net.status))).every(
        (s) => s.peers.length === 1,
      ),
    "disconnected relay",
  );
  await send(4, perSender);
  await pending(edges, 16 + (perSender - 4) * 2);
  assert.equal(new Set(ids).size, total);
  const began = performance.now();
  await start(3);
  await pending(all, total);
  const recoveryMs = Math.round(performance.now() - began);
  for (const i of all)
    assert.deepEqual((await net.rpc(i, "pool")).sort(), [...ids].sort());
  const order = [1, 5, 2, 4];
  for (let b = 0; b < blockCount; b++) {
    const i = order[b % order.length];
    const h = (await net.status(i)).head.height;
    await produce(i, receiver);
    await net.matched(all, h + 1, 45000);
    if (full && b === blockCount / 2 - 1) {
      // Check the remaining IDs across a second relay restart.
      const pendingIds = (await net.rpc(3, "pool")).sort();
      assert.equal(pendingIds.length, total / 2);
      const before = await net.status(3);
      assert.equal(before.stats.errors, 0, before.lastError);
      await net.stop(3, "SIGKILL");
      await start(3);
      await pending(all, pendingIds.length);
      for (const peer of all)
        assert.deepEqual((await net.rpc(peer, "pool")).sort(), pendingIds);
      await until(
        async () => (await net.status(3)).peers.length === 2,
        "relay restored both links",
      );
    }
  }
  const state = await net.rpc(3, "audit");
  assert.equal(
    state.head.height,
    edges.length + blockCount + Number(contracts),
  );
  assert.equal(state.transactions, total + Number(contracts));
  assert.equal(state.pending, 0);
  const resources = [];
  const sum = senders.reduce((n, s) => n + s.amount * perSender, 0);
  const fees = senders.reduce((n, s) => n + s.fees, 0);
  let independent;
  if (contracts) {
    const tip = join(workspace, "tip.json"),
      history = join(workspace, "ledger.jsonl");
    run("checkpoint", net.dir(1), tip);
    run("export", net.dir(5), history);
    const replay = JSON.parse(
      execFileSync(
        "python3",
        [join(directory, "verify.py"), "--contracts", history, "--tip", tip],
        { timeout: 120000, encoding: "utf8" },
      ),
    );
    assert.equal(replay.hash, state.head.id);
    assert.equal(replay.transactions, total + 1);
    independent = replay.contracts["asset:" + app];
    assert.equal(independent.data.calls, total);
    assert.deepEqual(independent.data.slots, [sum, 0, 0, 0, 0, 0, 0, 0]);
  }
  for (const i of all) {
    assert.deepEqual(await net.rpc(i, "audit"), state);
    assert.equal(
      (await net.rpc(i, "balance", { address: receiver })).balance,
      (blockCount + Number(contracts)) * 50 * UNIT + (contracts ? fees : sum),
    );
    if (contracts) {
      const result = await net.rpc(i, "state");
      assert.deepEqual(result.entries, [
        { key: "asset:" + app, ...independent },
      ]);
    }
    for (const s of senders) {
      const account = await net.rpc(i, "balance", { address: s.address });
      assert.equal(account.nonce, s.nonce);
      assert.equal(
        account.balance,
        50 * UNIT - (contracts ? s.fees : perSender * s.amount),
      );
    }
    const status = await net.status(i);
    assert.equal(status.stats.errors, 0, status.lastError);
    resources.push(status.resources);
  }
  console.log(
    JSON.stringify({
      packaged,
      transport: (await net.status(1)).transport,
      network: (await net.status(1)).network,
      blockCount,
      perBlock: MAX_TX,
      nodes: all.length,
      ...(contracts
        ? { calls: total, counter: sum, fees, independent: true }
        : {}),
      transactions: state.transactions,
      oldSpaceMiB: 64,
      delayMs,
      recoveryMs,
      errors: 0,
      resources,
    }),
  );
} finally {
  if (net) await net.close();
  rmSync(workspace, { force: true, recursive: true });
}
