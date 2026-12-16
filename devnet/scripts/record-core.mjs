// Record a new, explicit fixture from a private loopback cluster.
// No existing node or user wallet is read. Keep each filename unique.
import { generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { cluster, run, until } from "../lab/test/cluster.mjs";
import { build, pubkey, addr, payment, clock } from "../lab/protocol.mjs";
const net = await cluster(3, "discovery");
try {
  const senders = Array.from(
    { length: 3 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const miners = senders.map((key) => addr(pubkey(key)));
  const nonces = [0, 0, 0],
    nodes = [1, 2, 3],
    start = clock() - 7800;
  for (const i of nodes) await net.start(i);
  async function submit(count) {
    for (let i = 0; i < count; i++) {
      const sender = i % 3;
      const tx = payment(
        senders[sender],
        miners[(sender + 1) % 3],
        1000000 + nonces[sender],
        nonces[sender]++,
      );
      await net.rpc(1, "submit", { tx });
    }
  }
  const counts = [0, 0, 0, 1, 3, 1, 0, 2, 1, 0, 1, 3];
  for (const [i, count] of counts.entries()) {
    await submit(count);
    const { parent, txs } = await net.rpc(1, "template");
    assert.equal(txs.length, count);
    await net.rpc(1, "publish", {
      block: build(parent, miners[i % 3], txs, start + i * 600 + (i % 4) * 52),
    });
    await net.matched(nodes, i + 1);
  }
  await submit(7);
  await until(
    async () =>
      (await Promise.all(nodes.map(net.status))).every((s) => s.pending === 7),
    "pending queue",
  );
  const view = run("inspect", join(net.dir(1), ".."));
  const path = join(net.tmp, "example.jsonl");
  run("export", net.dir(1), path);
  const exported = readFileSync(path, "utf8");
  assert.equal(JSON.parse(exported.split("\n")[0]).hash, view.blocks[0].hash);
  assert.ok(view.pending.every((p) => p.seen === 3));
  assert.ok(
    !exported.includes("PRIVATE KEY") &&
      !JSON.stringify(view).includes(net.tmp),
  );
  writeFileSync("core/core-record.json", JSON.stringify(view, null, 2) + "\n", {
    flag: "wx",
  });
  writeFileSync("public/QBX-Core-Example.jsonl", exported, { flag: "wx" });
  console.log(
    "Recorded",
    view.blocks.length,
    "blocks,",
    view.blocks.flatMap((b) => b.ids).length,
    "confirmed,",
    view.pending.length,
    "pending.",
  );
} finally {
  await net.close();
}
