import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { get } from "node:http";
import { isMainThread, setEnvironmentData, Worker, workerData } from "node:worker_threads";
import { createClient } from "../client.mjs";

if (isMainThread) {
  const { default: test } = await import("node:test");
  // The Core 0.6 archive ships only qbx6. An isolated module cache is
  // essential when both protocol entry points are present in one checkout.
  for (const version of [6, 7]) {
    if (version === 7 && !existsSync(new URL("../qbx7.mjs", import.meta.url))) continue;
    test("Core 0." + version + " local API follows payments and restarts, read only", async () => {
      const w = new Worker(import.meta.filename, { workerData: version });
      const [code] = await once(w, "exit");
      assert.equal(code, 0);
    });
  }
} else {
  setEnvironmentData("qbx-devnet", workerData);
  const { startApi } = await import("../api.mjs");
  const { cluster } = await import("./cluster.mjs");
  const { CHAIN, GENESIS, PROFILE, MAX_TX, MAX_POOL, addr, pubkey, payment, txid, checkedAddress, actionTx } =
    await import("../protocol.mjs");
  const net = await cluster(3, "line");
  const peers = [];
  let api;
  try {
    await net.start(1);
    api = await startApi(net.dir(1));
    const page = await fetch(api.origin);
    assert.match(page.headers.get("content-security-policy"), /script-src 'self' 'sha256-/);
    assert.match(await page.text(), /client\.mjs/);
    const script = await fetch(api.origin + "/client.mjs");
    assert.match(await script.text(), /export function createClient/);
    assert.equal(api.server.address().address, "127.0.0.1");
    assert.throws(() => createClient("https://example.invalid"), /local_origin/);
    const client = createClient(api.origin);
    assert.throws(() => client.block(-1), /invalid_height/);
    assert.throws(() => client.balance("bad/path"), /invalid_identifier/);
    assert.equal((await client.tip()).id, GENESIS.id);

    // Check policy and method boundaries directly, outside the JS wrapper.
    for (const [path, options, expected] of [
      ["/v1/status", { method: "POST" }, 405],
      ["/v1/status", { headers: { Origin: "http://127.0.0.1:1" } }, 403],
      ["/v1/mine", {}, 404],
      ["/v1/status?cmd=submit", {}, 404],
      ["/v1/blocks/0", {}, 400],
      ["/v1/blocks/01", {}, 400],
      ["/v1/blocks/9007199254740992", {}, 400],
      ["/v1/blocks/1", {}, 404],
      ["/v1/receipts/invalid", {}, 400],
    ]) {
      const r = await fetch(api.origin + path, options);
      assert.equal(r.status, expected, path);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(r.headers.get("access-control-allow-origin"), null);
      assert.deepEqual(Object.keys(await r.json()), ["error"]);
    }
    const req = get(api.origin + "/v1/status", { headers: { Host: "localhost" } });
    const [response] = await once(req, "response");
    response.resume();
    assert.equal(response.statusCode, 403);
    const key = generateKeyPairSync("ml-dsa-87").privateKey;
    const from = addr(pubkey(key)), to = "b".repeat(64);
    const tx = payment(key, to, 123, 0), id = txid(tx);
    const wrongChain = checkedAddress(to).replace(/^qbx[67]/, workerData === 6 ? "qbx7" : "qbx6");
    await assert.rejects(client.balance(wrongChain), { status: 400, message: "invalid_address" });
    assert.equal((await client.receipt(id)).state, "unknown");
    await net.mine(1, from);
    await net.rpc(1, "submit", { tx });
    assert.deepEqual(await client.receipt(id), { network: CHAIN, id, state: "pending" });
    const pending = await client.overview();
    assert.deepEqual(pending.ids, [id]);
    assert.equal(pending.pending, 1);
    const account = await client.balance(checkedAddress(from));
    assert.equal(account.balance - account.spendable, 123 + (tx.fee ?? 0));
    assert.equal(account.next, 1);

    await net.mine(1, from);
    const status = await client.status();
    const block = await client.block(2);
    const overview = await client.overview();
    assert.equal(status.network, CHAIN);
    assert.equal(status.profile, PROFILE);
    assert.equal(status.maxTx, MAX_TX);
    assert.equal(status.maxPool, MAX_POOL);
    assert.equal(status.head.id, block.hash);
    assert.equal(block.prev, pending.head.id);
    assert.deepEqual(block.ids, [id]);
    assert.deepEqual(block, { network: CHAIN, ...overview.blocks[0] });
    assert.deepEqual(overview.ids, []);
    assert.equal((await client.balance(to)).balance, 123);
    const confirmed = await client.receipt(id);
    assert.deepEqual(confirmed, {
      network: CHAIN, id, state: "confirmed", height: 2, confirmations: 1,
      block: block.hash, type: "pay", from, nonce: 0, fee: tx.fee ?? 0, to, amount: 123,
    });
    const json = JSON.stringify([pending, status, overview, block, confirmed]);
    assert.doesNotMatch(json, /"pub"|"sig"|"txs"|lastError|\.pem|\.key|127\.0\.0\.1/);
    assert.ok(!json.includes(net.tmp) && !json.includes(tx.pub) && !json.includes(tx.sig));
    await net.stop(1);
    await assert.rejects(client.status(), { status: 503, message: "node_unavailable" });
    await net.start(1);
    assert.deepEqual(await client.receipt(id), confirmed);
    await net.mine(1, from);
    assert.equal((await client.receipt(id)).confirmations, 2);
    if (workerData === 7) {
      const token = actionTx(key, ["token", "Orion", "ORN", 2, 10000], 1);
      const issued = await net.rpc(1, "submit", { tx: token });
      await net.mine(1, from);
      assert.deepEqual(await client.receipt(issued.id), {
        network: CHAIN, id: issued.id, state: "confirmed", height: 4, confirmations: 1,
        block: (await client.tip()).id, type: "token", from, nonce: 1, fee: token.fee,
      });
    }

    // Bootstrap a three-member roster with the observing listener as node1.
    const members = [{ node: "node1", port: api.server.address().port }];
    for (const i of [2, 3]) {
      await net.start(i);
      const peer = await startApi(net.dir(i));
      peers.push(peer);
      members.push({ node: "node" + i, port: peer.server.address().port });
    }
    const observer = { network: CHAIN, members };
    await net.matched([1, 2, 3], (await client.tip()).height);
    for (const bad of [{ network: "other" }, { members: members.slice(0, 2) },
        { members: [members[1], ...members] }, { requireHybrid: 1 },
        { members: [{ ...members[0], host: "localhost" }, ...members.slice(1)] }])
      await assert.rejects(startApi(net.dir(1), { observer: { ...observer, ...bad } }));
    const baseline = await client.receipt(id);
    await api.close();
    api = await startApi(net.dir(1), { port: members[0].port, observer });
    const monitored = createClient(api.origin);
    const count = baseline.confirmations;
    const agreement = { state: "unanimous", matching: 3, configured: 3, threshold: 2, depth: count };
    const simultaneous = await Promise.all(Array.from({ length: 4 }, () => monitored.receipt(id)));
    for (const value of simultaneous) assert.deepEqual(value, { ...baseline, agreement });
    const invalid = await fetch(api.origin + "/v1/receipts/" + id + "?port=48101");
    assert.equal(invalid.status, 400);
    const absent = "0".repeat(64);
    assert.deepEqual(await monitored.receipt(absent), { network: CHAIN, id: absent, state: "unknown" });
    await net.stop(3);
    assert.deepEqual((await monitored.receipt(id)).agreement, { ...agreement, state: "majority", matching: 2 });
    await net.stop(2);
    assert.deepEqual((await monitored.receipt(id)).agreement,
      { ...agreement, state: "inconclusive", matching: 0, depth: null });
    await net.start(2);
    await net.start(3);
    await net.matched([1, 2, 3], (await monitored.tip()).height);
    assert.deepEqual((await monitored.receipt(id)).agreement, agreement);
  } finally {
    await Promise.allSettled(peers.map(peer => peer.close()));
    await api?.close();
    await net.close();
  }
}
