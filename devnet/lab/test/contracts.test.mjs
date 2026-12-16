import test from "node:test";
import assert from "node:assert/strict";
import { setEnvironmentData } from "node:worker_threads";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { feeFor } from "../vm.mjs";
setEnvironmentData("qbx-devnet", 7);
const { Ledger } = await import("../ledger.mjs");
const {
  CHAIN,
  GENESIS,
  addr,
  pubkey,
  actionTx,
  verifyTx,
  build,
  subsidy,
  checkedAddress,
  readAddress,
} = await import("../protocol.mjs");
const { cluster, until, cli, run } = await import("./cluster.mjs");
const keys = Array.from(
  { length: 4 },
  () => generateKeyPairSync("ml-dsa-87").privateKey,
);
const [a, b, c, miner] = keys.map((k) => addr(pubkey(k)));
const tx = (k, action, n = 0) => actionTx(keys[k], action, n);
const id = "a".repeat(64);
const fixture = (t) => {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  for (const who of [a, b, c]) db.accept(build(db.head, who));
  const submit = (k, action) =>
    db.submit(tx(k, action, db.account(addr(pubkey(keys[k]))).next)).id;
  const mine = () => db.accept(build(db.head, miner, db.template().txs));
  const at = (k) => db.entry("@" + k).data;
  return { db, submit, mine, at };
};
test("distinct genesis and address domain, strict signed actions and fee binding", () => {
  assert.equal(CHAIN, "QBX-devnet-v7");
  assert.equal(
    GENESIS.id,
    "6234bada433e868185b80070f2f0f23b5d382d1ff63cf5de59604bcf57dce2e120d00d5225858622de4d77070c75942d4641019566621c164766563b09005765",
  );
  assert.equal(readAddress(checkedAddress(a)), a);
  assert.throws(() => readAddress(checkedAddress(a).replace("qbx7", "qbx6")));
  const t = tx(0, ["pay", b, 10]);
  assert.equal(verifyTx(t), a);
  for (const bad of [
    { fee: 0 },
    { nonce: 1 },
    { action: ["pay", c, 10] },
    { chain: "QBX-devnet-v6" },
    { note: "x" },
  ])
    assert.throws(() => verifyTx({ ...t, ...bad }));
  for (const bad of [
    ["pay", b, 0],
    ["token", "Coin", "QBX", 0, 1],
    ["token", "Coin", "BAD", 0, 2 ** 53],
    ["token", "Coin", "OK", 9, 100],
    ["call", id, 1.1, 1],
    ["deploy", "App", ["LOOP"]],
    ["deploy", "App", ["ADD"]],
    ["deploy", "App", Array(65).fill(1)],
    ["deploy", "App", Array(17).fill(1)],
  ])
    assert.throws(() => feeFor(bad));
});
test("QBX-20 issuance, allowances, delegated transfers, burning and fee conservation", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const token = submit(0, ["token", "Orion", "ORN", 2, 10000]);
  mine();
  const prior = db.balance(miner).balance;
  submit(0, ["transfer", token, b, 200]);
  submit(0, ["approve", token, b, 0, 500]);
  const fees = db.pool().reduce((s, t) => s + t.fee, 0);
  mine();
  assert.equal(
    db.balance(miner).balance - prior,
    subsidy(db.head.height) + fees,
  );
  assert.throws(() => submit(0, ["approve", token, b, 0, 100]));
  assert.throws(() => submit(1, ["spend", token, a, c, 501]));
  submit(1, ["spend", token, a, c, 500]);
  submit(1, ["burn", token, 80]);
  mine();
  assert.equal(at("units:" + token + ":" + a), 9300);
  assert.equal(at("units:" + token + ":" + b), 120);
  assert.equal(at("units:" + token + ":" + c), 500);
  assert.equal(at("asset:" + token).supply, 9920);
  assert.equal(at("allow:" + token + ":" + a + ":" + b), undefined);
  assert.throws(() => submit(1, ["burn", token, 130]));
  assert.equal(db.audit().transactions, 5);
});
test("QBX-721 issuer, mint cap, delegation reset, ownership, lock and atomic NFT sale", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const collection = submit(0, ["collection", "Field", "FLD", 2]);
  mine();
  const name = "nft:" + collection + ":1";
  assert.throws(() => submit(1, ["mint", collection, 1, b, id]));
  submit(0, ["mint", collection, 1, a, id]);
  assert.throws(() => submit(0, ["mint", collection, 1, a, id]));
  submit(0, ["mint", collection, 2, a, id]);
  mine();
  assert.throws(() => submit(0, ["mint", collection, 3, b, id]));
  submit(0, ["delegate", collection, 1, b]);
  mine();
  submit(1, ["move", collection, 1, c]);
  mine();
  assert.equal(at(name).delegate, null);
  assert.throws(() => submit(1, ["move", collection, 1, a]));
  const order = submit(2, ["list", collection, 1, 12345]);
  mine();
  assert.throws(() => submit(2, ["move", collection, 1, a]));
  assert.throws(() => submit(0, ["buy", order, 12344]));
  const prior = db.balance(c).balance;
  submit(0, ["buy", order, 12345]);
  assert.throws(() => submit(1, ["buy", order, 12345]));
  mine();
  assert.equal(db.balance(c).balance, prior + 12345);
  assert.deepEqual(at(name), {
    owner: a,
    digest: id,
    listing: null,
    delegate: null,
  });
  assert.equal(db.audit().pending, 0);
});
test("one buyer wins a fixed-price order, cancellation releases the reserved units", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const token = submit(0, ["token", "Amber", "AMB", 0, 100]);
  mine();
  const open = submit(0, ["sell", token, 100, 777]);
  mine();
  assert.throws(() => submit(0, ["transfer", token, c, 1]));
  assert.throws(() => submit(1, ["cancel", open]));
  submit(0, ["cancel", open]);
  mine();
  assert.equal(at("units:" + token + ":" + a), 100);
  const order = submit(0, ["sell", token, 100, 999]);
  mine();
  const losing = submit(1, ["buy", order, 999]);
  db.accept(build(db.head, miner, [tx(2, ["buy", order, 999])]));
  assert.equal(db.receipt(losing).state, "unknown");
  assert.equal(at("units:" + token + ":" + c), 100);
  assert.equal(db.audit().pending, 0);
});
test("VM state, native vault, assertion rollback, bounds and deterministic reorg", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const code = ["GET0", "A", "ADD", "SET0", "B", "RELEASE", "OWNER", "ASSERT"];
  const contract = submit(0, ["deploy", "Vault", code]);
  mine();
  submit(0, ["fund", contract, 5000]);
  mine();
  const base = db.head,
    before = db.audit();
  assert.throws(() => submit(1, ["call", contract, 10, 5]), /assertion/);
  const fail = tx(1, ["call", contract, 10, 5]);
  assert.throws(() => db.accept(build(base, miner, [fail])), /assertion/);
  assert.deepEqual(db.audit(), before);
  const call = submit(0, ["call", contract, 9, 500]);
  mine();
  assert.equal(at("asset:" + contract).slots[0], 9);
  assert.equal(db.entry("@asset:" + contract).balance, 4500);
  assert.throws(
    () => submit(0, ["call", contract, Number.MAX_SAFE_INTEGER, 1]),
    /arithmetic/,
  );
  assert.throws(() => submit(0, ["call", contract, 1, 4501]), /funds/);
  const fork = build(base, b, []),
    r = db.accept(fork);
  db.accept(build(db.meta(r.id), b, []));
  assert.equal(db.entry("@asset:" + contract).balance, 5000);
  assert.equal(at("asset:" + contract).slots[0], 0);
  assert.equal(db.receipt(call).state, "pending");
  mine();
  assert.equal(at("asset:" + contract).slots[0], 9);
  assert.equal(db.audit().pending, 0);
});
test("paged registry returns each holding once and audit catches an inconsistent index", (t) => {
  const { db, submit, mine } = fixture(t);
  const asset = submit(0, ["token", "Small", "SML", 0, 100]);
  mine();
  for (let i = 1; i <= 65; i++) {
    submit(0, ["transfer", asset, i.toString(16).padStart(64, "0"), 1]);
    if (i % 32 === 0) mine();
  }
  mine();
  const page = db.contractState("units:" + asset),
    tail = db.contractState("units:" + asset, page.next);
  assert.equal(page.entries.length, 64);
  assert.equal(tail.next, null);
  assert.equal(
    new Set([...page.entries, ...tail.entries].map((r) => r.key)).size,
    66,
  );
  assert.equal(db.audit().transactions, 66);
  db.db.exec("DELETE FROM contract_state");
  assert.throws(() => db.audit(), /account count/);
});
test("encrypted wallet CLI signs a Studio request and refuses a v6 configuration", async (t) => {
  const net = await cluster(2);
  t.after(net.close);
  await net.start(1);
  const r = JSON.parse(
    execFileSync(
      "python3",
      [
        join(import.meta.dirname, "terminal.py"),
        process.execPath,
        cli,
        net.dir(1),
        join(net.tmp, "alice.wallet"),
      ],
      { encoding: "utf8", timeout: 35000 },
    ),
  );
  await net.mine(1, miner);
  assert.equal(
    run("state", net.dir(1), "units:" + r.tx + ":" + r.sender).entries[0].data,
    123456,
  );
  assert.notEqual(
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, "..", "qbx6.mjs"), "status", net.dir(1)],
      { timeout: 5000 },
    ).status,
    0,
  );
});

test("three peers, concurrent senders, interrupted link, backup and independent contract replay", async (t) => {
  const net = await cluster(3, "line");
  t.after(net.close);
  const ids = [1, 2, 3],
    start = (i) => net.start(i, { smallHeap: true });
  await Promise.all(ids.map(start));
  let height = 0;
  const mine = async (who = miner) => {
    await net.mine(1, who);
    await net.matched(ids, ++height, 45000);
  };
  for (const who of [a, b, c]) await mine(who);
  const submit = async (i, k, action) => {
    const { next } = await net.rpc(i, "balance", {
      address: addr(pubkey(keys[k])),
    });
    return (await net.rpc(i, "submit", { tx: tx(k, action, next) })).id;
  };
  const waitFor = async (n) =>
    until(
      async () =>
        (await Promise.all(ids.map(net.status))).every((s) => s.pending === n),
      "all pending " + n,
      40000,
    );
  const [token, collection, app] = await Promise.all([
    submit(1, 0, ["token", "Orion", "ORN", 2, 55000]),
    submit(3, 1, ["collection", "Field", "FLD", 4]),
    submit(2, 2, [
      "deploy",
      "Meter",
      ["OWNER", "ASSERT", "GET0", "A", "ADD", "SET0", "B", "RELEASE"],
    ]),
  ]);
  await waitFor(3);
  await mine();
  await net.stop(2, "SIGKILL");
  const [order] = await Promise.all([
    submit(1, 0, ["sell", token, 80, 900]),
    submit(3, 1, ["mint", collection, 1, b, id]),
    submit(3, 2, ["fund", app, 700]),
  ]);
  await start(2);
  await waitFor(3);
  await mine();
  const [item] = await Promise.all([
    submit(3, 1, ["list", collection, 1, 11]),
    submit(2, 2, ["call", app, 5, 50]),
    submit(1, 0, ["approve", token, b, 0, 20]),
  ]);
  await waitFor(3);
  await mine();
  await Promise.all([
    submit(1, 0, ["buy", item, 11]),
    submit(3, 1, ["buy", order, 900]),
    submit(2, 2, ["pay", a, 123]),
  ]);
  await waitFor(3);
  await mine();
  await submit(3, 1, ["spend", token, a, b, 20]);
  await waitFor(1);
  await mine();
  await submit(3, 1, ["burn", token, 10]);
  await waitFor(1);
  await mine();
  await Promise.all([
    submit(3, 0, ["delegate", collection, 1, c]),
    submit(1, 1, ["transfer", token, c, 10]),
  ]);
  await waitFor(2);
  await mine();
  const reserved = await submit(3, 1, ["sell", token, 20, 900]);
  await submit(2, 2, ["move", collection, 1, b]);
  await waitFor(2);
  await mine();
  await submit(1, 1, ["cancel", reserved]);
  await waitFor(1);
  await mine();
  const states = await Promise.all(ids.map((i) => net.rpc(i, "state")));
  const audits = await Promise.all(ids.map((i) => net.rpc(i, "audit")));
  for (const i of [1, 2]) {
    assert.deepEqual(states[i], states[0]);
    assert.deepEqual(audits[i], audits[0]);
  }
  const backup = run("backup", net.dir(2));
  assert.deepEqual(
    run("check-backup", join(net.dir(2), backup.name), backup.sha256),
    audits[0],
  );
  const path = join(net.tmp, "history.jsonl"),
    tip = join(net.tmp, "tip.json");
  run("export", net.dir(3), path);
  run("checkpoint", net.dir(1), tip);
  const args = [
    join(import.meta.dirname, "..", "verify.py"),
    "--contracts",
    path,
    "--tip",
    tip,
  ];
  const replay = JSON.parse(
    execFileSync("python3", args, { timeout: 60000, encoding: "utf8" }),
  );
  assert.equal(replay.transactions, 19);
  assert.equal(replay.hash, states[0].hash);
  assert.deepEqual(
    replay.contracts,
    Object.fromEntries(
      states[0].entries.map(({ key, ...rest }) => [key, rest]),
    ),
  );
  for (const who of [a, b, c, miner]) {
    const { nonce, balance } = await net.rpc(1, "balance", { address: who });
    assert.deepEqual(replay.accounts[who], { nonce, balance });
  }
  assert.equal(replay.contracts["units:" + token + ":" + b].data, 80);
  assert.equal(replay.contracts["nft:" + collection + ":1"].data.owner, b);
  assert.equal(replay.contracts["asset:" + app].balance, 650);
  const history = readFileSync(path, "utf8");
  assert.ok(history.includes("Orion"));
  writeFileSync(path, history.replace("Orion", "Other"));
  assert.notEqual(spawnSync("python3", args, { timeout: 30000 }).status, 0);
  await net.stop(3, "SIGKILL");
  await start(3);
  assert.deepEqual(await net.rpc(3, "state"), states[0]);
  t.diagnostic(
    JSON.stringify({
      height,
      actions: replay.transactions,
      independent: true,
      states: states[0].entries.length,
    }),
  );
});

test("VM payout after a height gate, safe arithmetic, and cancellation on the local Studio path", async (t) => {
  const { db, at, submit, mine } = fixture(t);
  const app = submit(0, [
    "deploy",
    "Gate",
    [
      6,
      "HEIGHT",
      "LT",
      "ASSERT",
      "A",
      "B",
      "MIN",
      "DUP",
      "SET1",
      "REFUND",
      "FUNDS",
      "SET2",
    ],
  ]);
  mine();
  submit(0, ["fund", app, 550]);
  mine();
  assert.throws(() => submit(1, ["call", app, 100, 150]), /assertion/);
  mine();
  const before = db.balance(a).balance;
  submit(1, ["call", app, 100, 150]);
  mine();
  assert.equal(db.balance(a).balance - before, 100);
  assert.deepEqual(at("asset:" + app).slots, [0, 100, 450, 0, 0, 0, 0, 0]);
  assert.equal(db.audit().transactions, 3);
  const net = await cluster(2);
  t.after(net.close);
  const { server } = await import("../studio.mjs"),
    { newWallet } = await import("../identity.mjs");
  const file = join(net.tmp, "test.wallet");
  const { randomBytes } = await import("node:crypto");
  newWallet(file, randomBytes(24).toString("hex"));
  await net.start(1);
  const web = await server(net.dir(1), file, async () => "");
  try {
    const html = await (await fetch(web.origin)).text();
    const tag = html.match(/data-local="([0-9a-f]+)"/)[1];
    const request = (data) =>
      fetch(web.origin + "/local", {
        method: "POST",
        headers: {
          origin: web.origin,
          "content-type": "application/json",
          "x-qbx-studio": tag,
        },
        body: JSON.stringify(data),
      });
    const view = await (await request({ cmd: "view" })).json();
    assert.equal(view.state.height, 0);
    const block = await (await request({ cmd: "block" })).json();
    assert.equal(block.height, 1);
    const cancel = await request({
      cmd: "sign",
      network: CHAIN,
      action: ["token", "Token", "TOK", 2, 1234],
    });
    assert.equal((await cancel.json()).error, "cancelled");
    assert.equal((await net.status(1)).pending, 0);
  } finally {
    web.close();
  }
});

test("queue projection commits only durable writes and discards a replaced tip", (t) => {
  const { db, mine, at } = fixture(t);
  const original = tx(0, ["deploy", "Gate", ["OWNER", "ASSERT", "A", "SET0"]]);
  const app = db.submit(original).id;
  original.action[2].splice(0, 2);
  assert.throws(() => db.submit(tx(1, ["call", app, 1, 0])), /assertion/);
  const action = tx(0, ["call", app, 2, 0], 1);
  db.db.exec(
    "CREATE TEMP TRIGGER paused BEFORE INSERT ON pool BEGIN SELECT RAISE(ABORT,'write stopped'); END",
  );
  assert.throws(() => db.submit(action), /write stopped/);
  db.db.exec("DROP TRIGGER paused");
  assert.equal(db.audit().pending, 1);
  assert.equal(db.submit(action).added, true);
  assert.equal(db.submit(action).added, false);
  assert.equal(db.audit().pending, 2);
  mine();
  assert.equal(at("asset:" + app).slots[0], 2);
  // A different confirmed request consumes the same nonce as our pending one.
  const call = (n, v) => tx(0, ["call", app, v, 0], n);
  db.submit(call(2, 50));
  db.accept(build(db.head, miner, [call(2, 7)]));
  assert.equal(db.audit().pending, 0);
  assert.equal(at("asset:" + app).slots[0], 7);
  assert.equal(db.submit(call(3, 8)).added, true);
  mine();
  assert.equal(at("asset:" + app).slots[0], 8);
  assert.equal(db.audit().transactions, 4);
});

test("a full queue of contract calls needs no prefix rescans between appends", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const app = submit(0, ["deploy", "Shared", ["GET0", "A", "ADD", "SET0"]]);
  mine();
  const pool = db.pool.bind(db);
  let reread = 0;
  db.pool = () => {
    const rows = pool();
    reread += rows.length;
    return rows;
  };
  const initial = performance.now();
  for (let n = 0; n < 256; n++) {
    const k = n % 3;
    const action = tx(
      k,
      ["call", app, 1, 0],
      Math.floor(n / 3) + Number(k === 0),
    );
    assert.equal(db.submit(action).added, true);
  }
  const elapsedMs = Math.round(performance.now() - initial);
  assert.equal(reread, 0);
  assert.equal(db.audit().pending, 256);
  assert.throws(() => submit(0, ["call", app, 1, 0]), /pool full/);
  db.pool = pool;
  mine();
  assert.equal(db.audit().pending, 224);
  assert.equal(at("asset:" + app).slots[0], 32);
  submit(0, ["call", app, 3, 0]);
  assert.equal(db.audit().pending, 225);
  while (db.inventory().length) mine();
  assert.equal(db.audit().transactions, 258);
  assert.equal(at("asset:" + app).slots[0], 259);
  t.diagnostic(JSON.stringify({ appends: 256, reread, elapsedMs }));
});

test("cross-sender dependencies survive a block that leaves all actions pending", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const asset = submit(0, ["token", "Orion", "ORN", 0, 200]);
  const approve = submit(0, ["approve", asset, b, 0, 50]);
  const spend = submit(1, ["spend", asset, a, c, 50]);
  const send = submit(2, ["transfer", asset, b, 12]);
  const ids = [asset, approve, spend, send];
  assert.deepEqual(db.inventory(), ids);
  db.accept(build(db.head, miner, []));
  assert.deepEqual(db.inventory(), ids);
  assert.equal(db.audit().pending, 4);
  mine();
  assert.equal(at("units:" + asset + ":" + a), 150);
  assert.equal(at("units:" + asset + ":" + b), 12);
  assert.equal(at("units:" + asset + ":" + c), 38);
  assert.equal(db.audit().transactions, 4);
});

test("cross-sender dependencies span two displaced blocks and the remaining queue", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const base = db.head;
  const asset = submit(0, ["token", "Delta", "DLT", 0, 120]);
  mine();
  const send = submit(0, ["transfer", asset, b, 30]);
  const order = submit(1, ["sell", asset, 15, 450]);
  mine();
  const buy = submit(2, ["buy", order, 450]);
  const burn = submit(2, ["burn", asset, 4]);
  const ids = [asset, send, order, buy, burn];
  let tip = base;
  for (let h = 0; h < 3; h++) tip = db.meta(db.accept(build(tip, b, [])).id);
  assert.equal(db.head.id, tip.id);
  assert.deepEqual(db.inventory(), ids);
  assert.equal(db.audit().pending, 5);
  assert.equal(at("asset:" + asset), undefined);
  mine();
  assert.equal(at("units:" + asset + ":" + b), 15);
  assert.equal(at("units:" + asset + ":" + c), 11);
  assert.equal(at("asset:" + asset).supply, 116);
  assert.equal(at("offer:" + order), undefined);
  assert.equal(db.audit().transactions, 5);
});

test("cross-sender conflicts remove invalid descendants while unrelated actions survive", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const token = submit(0, ["token", "Solar", "SOL", 0, 55]);
  mine();
  const dropped = [
    submit(0, ["approve", token, b, 0, 30]),
    submit(1, ["spend", token, a, b, 30]),
    submit(1, ["burn", token, 10]),
  ];
  const stays = submit(2, ["pay", a, 10]);
  db.accept(build(db.head, miner, [tx(0, ["transfer", token, c, 55], 1)]));
  assert.deepEqual(db.inventory(), [stays]);
  for (const id of dropped) assert.equal(db.receipt(id).state, "unknown");
  mine();
  assert.equal(at("units:" + token + ":" + c), 55);
  assert.equal(db.audit().transactions, 3);
});

test("cross-sender actions return through a restarted relay after a three-block fork", async (t) => {
  const net = await cluster(3, "line");
  t.after(net.close);
  const peers = [1, 2, 3],
    start = (i) => net.start(i, { smallHeap: true });
  await Promise.all(peers.map(start));
  for (const [i, who] of [a, b, c].entries()) {
    await net.mine(1, who);
    await net.matched(peers, i + 1, 45000);
  }
  await net.stop(2, "SIGKILL");
  await until(
    async () =>
      (await Promise.all([1, 3].map(net.status))).every((s) => !s.peers.length),
    "endpoints isolated",
  );
  const ids = [];
  async function post(signer, action, n) {
    const { added, id } = await net.rpc(1, "submit", {
      tx: tx(signer, action, n),
    });
    assert.equal(added, true);
    ids.push(id);
    return id;
  }
  const token = await post(0, ["token", "Orion", "ORN", 0, 200], 0);
  await net.mine(1, miner);
  await post(0, ["approve", token, b, 0, 50], 1);
  await post(1, ["spend", token, a, c, 50], 0);
  await net.mine(1, miner);
  const offer = await post(2, ["sell", token, 20, 900], 0);
  await net.mine(1, miner);
  await post(1, ["buy", offer, 900], 1);
  await post(1, ["burn", token, 7], 2);
  assert.deepEqual(await net.rpc(1, "pool"), ids.slice(4));
  for (let n = 0; n < 5; n++) await net.mine(3, a);
  const began = performance.now();
  await start(2);
  const heads = await net.matched(peers, 8, 45000);
  assert.equal(heads[0].stats.detached, 3);
  // Inspect the originating peer first. A reorg must recover every action
  // without any sender resubmitting its signed request.
  assert.deepEqual(await net.rpc(1, "pool"), ids);
  await until(
    async () =>
      (await Promise.all(peers.map(net.status))).every(
        (s) => s.pending === ids.length,
      ),
    "dependent queue relayed",
    45000,
  );
  const elapsedMs = Math.round(performance.now() - began);
  for (const i of peers) {
    assert.deepEqual(await net.rpc(i, "pool"), ids);
    assert.equal((await net.rpc(i, "state")).entries.length, 0);
    assert.equal((await net.rpc(i, "audit")).pending, ids.length);
  }
  const backup = run("backup", net.dir(2));
  assert.deepEqual(
    run("check-backup", join(net.dir(2), backup.name), backup.sha256),
    await net.rpc(2, "audit"),
  );
  await net.stop(2, "SIGKILL");
  await start(2);
  assert.deepEqual(await net.rpc(2, "pool"), ids);
  await net.mine(3, miner);
  const final = await net.matched(peers, 9, 45000);
  const snapshot = await net.rpc(3, "audit");
  assert.equal(snapshot.pending, 0);
  assert.equal(snapshot.transactions, ids.length);
  const tip = join(net.tmp, "tip.json"),
    file = join(net.tmp, "history.jsonl");
  run("checkpoint", net.dir(3), tip);
  run("export", net.dir(1), file);
  const verified = JSON.parse(
    execFileSync(
      "python3",
      [
        join(import.meta.dirname, "..", "verify.py"),
        "--contracts",
        file,
        "--tip",
        tip,
      ],
      { timeout: 60000, encoding: "utf8" },
    ),
  );
  assert.equal(verified.hash, final[0].head.id);
  assert.equal(verified.transactions, 6);
  assert.equal(verified.contracts["asset:" + token].data.supply, 193);
  assert.equal(verified.contracts["offer:" + offer], undefined);
  for (const [who, expected] of [
    [a, 150],
    [b, 13],
    [c, 30],
  ])
    assert.equal(
      verified.contracts["units:" + token + ":" + who].data,
      expected,
    );
  for (const i of peers) {
    const state = await net.rpc(i, "state");
    assert.deepEqual(
      verified.contracts,
      Object.fromEntries(state.entries.map(({ key, ...rest }) => [key, rest])),
    );
    assert.deepEqual(await net.rpc(i, "audit"), snapshot);
    assert.equal(final[i - 1].stats.errors, 0, final[i - 1].lastError);
    for (const who of [a, b, c, miner]) {
      const { balance, nonce } = await net.rpc(i, "balance", { address: who });
      assert.deepEqual(verified.accounts[who], { balance, nonce });
    }
  }
  t.diagnostic(
    JSON.stringify({
      detached: 3,
      queued: ids.length,
      elapsedMs,
      peakKiB: final.map((s) => s.resources.peakKiB),
      independent: true,
    }),
  );
});

test("overflow restores a late sale and its buyer across two issuers", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const base = db.head;
  const asset = submit(0, ["token", "Orion", "ORN", 0, 100]);
  mine();
  // Round-robin takes 127 from each issuer and two from the buyer.
  // The sale needed by both buyer actions ranks 257th.
  const second = submit(2, ["token", "Delta", "DLT", 0, 120]);
  for (let n = 1; n <= 126; n++) db.submit(tx(2, ["pay", a, 1], n));
  for (let n = 1; n <= 126; n++) db.submit(tx(0, ["pay", c, 1], n));
  const offer = submit(0, ["sell", asset, 20, 450]);
  const buy = submit(1, ["buy", offer, 450]);
  const burn = submit(1, ["burn", asset, 5]);
  const expected = [asset, ...db.inventory().slice(0, -1)];
  assert.equal(expected.length, 256);
  let tip = base;
  for (let h = 0; h < 2; h++) tip = db.meta(db.accept(build(tip, b, [])).id);
  assert.equal(db.head.id, tip.id);
  assert.equal(db.audit().pending, 256);
  assert.deepEqual(db.inventory(), expected);
  assert.equal(db.receipt(burn).state, "unknown");
  assert.deepEqual(
    [a, b, c].map((who) => db.account(who).next),
    [128, 1, 127],
  );
  assert.throws(() => db.submit(tx(1, ["burn", asset, 5], 1)), /pool full/);
  for (let h = 0; h < 8; h++) mine();
  assert.equal(db.receipt(buy).state, "confirmed");
  assert.equal(at("offer:" + offer), undefined);
  assert.equal(at("units:" + asset + ":" + b), 20);
  assert.equal(at("units:" + second + ":" + c), 120);
  assert.equal(db.audit().transactions, 256);
});

test("overflow limits refill after a competing purchase invalidates 64 actions", (t) => {
  const { db, submit, mine, at } = fixture(t);
  const asset = submit(0, ["token", "Orion", "ORN", 0, 100]);
  const offer = submit(0, ["sell", asset, 80, 450]);
  mine();
  const base = db.head;
  const lost = [submit(1, ["buy", offer, 450])];
  for (let n = 1; n < 64; n++)
    lost.push(db.submit(tx(1, ["burn", asset, 1], n)).id);
  mine();
  mine();
  const pending = [];
  for (let n = 0; n < 128; n++) {
    pending.push(db.submit(tx(0, ["pay", c, 1], n + 2)).id);
    pending.push(db.submit(tx(2, ["pay", a, 1], n)).id);
  }
  let tip = db.meta(db.accept(build(base, a, [tx(3, ["buy", offer, 450])])).id);
  for (let n = 0; n < 2; n++) tip = db.meta(db.accept(build(tip, a, [])).id);
  assert.equal(db.head.id, tip.id);
  // One block of reserves, even if the invalid sender leaves more holes.
  assert.equal(db.audit().pending, 224);
  assert.deepEqual(db.inventory(), pending.slice(0, 224));
  for (const id of lost) assert.equal(db.receipt(id).state, "unknown");
  assert.equal(db.account(b).next, 0);
  assert.equal(at("units:" + asset + ":" + miner), 80);
  assert.equal(at("units:" + asset + ":" + b), undefined);
  assert.equal(at("asset:" + asset).supply, 100);
});

async function delayedApproval(t, mirror = false) {
  const { Peer } = await import("../peer.mjs");
  const { txid } = await import("../protocol.mjs");
  const net = await cluster(3, "line");
  class PartialInventory extends Peer {
    offered = [];
    batches = [];
    announce(link) {
      super.announce(link, this.offered);
    }
    receive(link, m) {
      if (m.kind === "want") this.batches.push(m.ids);
      return super.receive(link, m);
    }
  }
  const first = new PartialInventory(net.dir(1)),
    relay = new Peer(net.dir(2)),
    last = mirror ? new PartialInventory(net.dir(3)) : new Peer(net.dir(3));
  const peers = [first, relay, last];
  t.after(async () => {
    for (const peer of peers) peer.stop();
    await net.close();
  });
  const issue = tx(0, ["token", "Delta", "DLT", 0, 100]),
    asset = txid(issue);
  for (const who of [a, b, c, miner]) {
    const block = build(
      first.db.head,
      who,
      who === miner ? [issue, tx(0, ["transfer", asset, c, 10], 1)] : [],
    );
    for (const peer of peers) peer.db.accept(block);
  }
  const approval = tx(0, ["approve", asset, b, 0, 20], 2);
  first.db.submit(approval);
  const spend = first.db.submit(tx(1, ["spend", asset, a, b, 20])).id;
  first.offered = [spend];
  if (mirror) {
    last.db.submit(approval);
    last.db.submit(first.db.pending(spend));
    last.offered = [spend];
  }
  return { first, relay, last, asset, approval, spend };
}

test("delayed approval on a second link recovers spend and burn without a block", async (t) => {
  const { first, relay, last, asset, approval, spend } =
    await delayedApproval(t);
  const burn = first.db.submit(tx(1, ["burn", asset, 5], 1)).id;
  first.offered.push(burn);
  await first.start();
  await relay.start();
  await until(() => relay.stats.conflicts === 2, "spend and nonce gap");
  assert.deepEqual(relay.db.inventory(), []);
  const pay = relay.command({ cmd: "submit", tx: tx(2, ["pay", b, 1]) }).id;
  // Reads the same token but changes neither its definition nor the allowance.
  const send = relay.command({
    cmd: "submit",
    tx: tx(2, ["transfer", asset, b, 1], 1),
  }).id;
  for (let i = 0; i < 5; i++) first.broadcast();
  await until(() => first.db.hasTx(send), "unrelated traffic");
  assert.deepEqual(first.batches, [[spend, burn]]);
  const allow = last.db.submit(approval).id;
  const start = performance.now();
  await last.start();
  await until(() => relay.db.hasTx(allow), "second link supplied approval");
  await until(() => last.db.hasTx(burn), "dependent actions recovered", 5000);
  assert.deepEqual(first.batches, [[spend, burn], [spend], [burn]]);
  assert.deepEqual(relay.db.inventory(), [pay, send, allow, spend, burn]);
  assert.equal(relay.stats.contractRetries, 1);
  assert.equal(relay.db.head.height, 4);
  assert.equal(relay.db.audit().pending, 5);
  t.diagnostic(
    JSON.stringify({
      recoveryMs: Math.round(performance.now() - start),
      requests: first.batches.map((ids) => ids.length),
    }),
  );
  const { parent, txs } = relay.db.template();
  relay.command({ cmd: "publish", block: build(parent, miner, txs) });
  await until(
    () => [first, last].every((p) => p.db.head.id === relay.db.head.id),
    "confirmed",
  );
  for (const p of [first, relay, last]) {
    assert.equal(p.db.entry("@units:" + asset + ":" + b).data, 16);
    assert.equal(p.db.audit().transactions, 7);
    assert.equal(p.stats.errors, 0);
  }
});

test("delayed approval retries require committed changes and stop at three", async (t) => {
  const { first, relay, asset, spend } = await delayedApproval(t);
  await first.start();
  await relay.start();
  await until(() => relay.stats.conflicts === 1, "missing allowance");
  const link = relay.links.get(first.id);
  const approve = (n) =>
    relay.command({
      cmd: "submit",
      tx: tx(0, ["approve", asset, b, n - 1, n], n + 1),
    });
  relay.db.db.exec(
    "CREATE TEMP TRIGGER paused BEFORE INSERT ON pool BEGIN SELECT RAISE(ABORT,'write stopped'); END",
  );
  assert.throws(() => approve(1), /write stopped/);
  relay.db.db.exec("DROP TRIGGER paused");
  relay.askPool(link);
  assert.equal(link.wanting, null);
  for (let n = 1; n <= 3; n++) {
    approve(n);
    await until(
      () => relay.stats.conflicts === n + 1,
      "changed allowance " + n,
      5000,
    );
    relay.askPool(link);
    assert.equal(link.wanting, null);
  }
  assert.equal(relay.stats.contractRetries, 3);
  assert.equal(relay.stats.contractExhausted, 1);
  assert.equal(link.deferred.size, 0);
  assert.ok(link.bad.has(spend));
  approve(4);
  relay.askPool(link);
  assert.equal(link.wanting, null);
  assert.equal(first.batches.length, 4);
  assert.equal(relay.db.receipt(spend).state, "unknown");
  assert.equal(relay.db.audit().pending, 4);
  first.offered = [];
  first.broadcast();
  await until(() => !link.bad.has(spend), "withdrawal");
  assert.equal(relay.stats.errors, 0);
});

test("delayed approval clears on withdrawal and recovers within a reversed batch", async (t) => {
  const { first, relay, spend, approval } = await delayedApproval(t);
  const allow = first.db.submit(approval).id;
  await first.start();
  await relay.start();
  await until(() => relay.stats.conflicts === 1, "initial revert");
  const link = relay.links.get(first.id);
  assert.equal(link.deferred.size, 1);
  first.offered = [];
  first.broadcast();
  await until(() => link.deferred.size === 0, "withdraw stale action");
  first.offered = [spend, allow];
  first.broadcast();
  await until(() => relay.db.hasTx(spend), "same batch dependency");
  assert.deepEqual(first.batches, [[spend], [spend, allow], [spend]]);
  assert.deepEqual(relay.db.inventory(), [allow, spend]);
  assert.equal(relay.stats.contractRetries, 1);
  assert.equal(relay.db.audit().pending, 2);
  assert.equal(link.deferred.size, 0);
  assert.equal(relay.stats.errors, 0);
});

test("delayed approval does not carry stale waits across a new tip", async (t) => {
  const { first, relay, spend, approval } = await delayedApproval(t);
  await first.start();
  await relay.start();
  await until(() => relay.stats.conflicts === 1, "missing allowance");
  const link = relay.links.get(first.id);
  assert.equal(link.deferred.size, 1);
  const allow = relay.command({ cmd: "submit", tx: approval }).id;
  relay.command({
    cmd: "publish",
    block: build(relay.db.head, miner, [approval]),
  });
  assert.equal(link.deferred.size, 0);
  await until(() => relay.db.hasTx(spend), "fetch after tip change");
  assert.equal(relay.db.receipt(allow).state, "confirmed");
  assert.deepEqual(relay.db.inventory(), [spend]);
  assert.equal(relay.stats.contractRetries, 0);
  assert.equal(relay.stats.errors, 0);
  assert.equal(relay.db.audit().pending, 1);
});

test("duplicate sources share the waiting action through a reconnect", async (t) => {
  const { first, relay, last, spend, approval } = await delayedApproval(
    t,
    true,
  );
  await first.start();
  await relay.start();
  await until(() => relay.stats.conflicts === 1, "first spend deferred");
  const marker = last.db.submit(tx(2, ["pay", a, 1])).id;
  last.offered.push(marker);
  await last.start();
  await until(() => relay.db.hasTx(marker), "mirror inventory");
  const requests = () =>
    [...first.batches, ...last.batches].flat().filter((id) => id === spend)
      .length;
  const before = requests();
  const old = relay.links.get(first.id);
  old.socket.destroy();
  await until(
    () =>
      relay.links.get(first.id) !== old &&
      relay.links.get(first.id)?.inventory?.includes(spend),
    "new connection",
  );
  const after = requests();
  const allow = relay.command({ cmd: "submit", tx: approval }).id;
  await until(() => relay.db.hasTx(spend), "approval recovery");
  await until(
    () => [...relay.links.values()].every((l) => !l.wanting),
    "settled",
  );
  t.diagnostic(JSON.stringify({ before, after, total: requests() }));
  assert.deepEqual([before, after, requests()], [1, 1, 2]);
  assert.deepEqual(relay.db.inventory(), [marker, allow, spend]);
  assert.equal(relay.stats.contractRetries, 1);
  assert.equal(relay.stats.errors, 0);
});

test("duplicate sources preserve the retry ceiling across changing allowances", async (t) => {
  const { first, relay, last, asset, spend } = await delayedApproval(t, true);
  await first.start();
  await relay.start();
  await until(() => relay.stats.conflicts === 1, "first spend");
  const marker = last.db.submit(tx(2, ["pay", b, 1])).id;
  last.offered.push(marker);
  await last.start();
  await until(() => relay.db.hasTx(marker), "both sources");
  for (let n = 1; n <= 3; n++) {
    relay.command({
      cmd: "submit",
      tx: tx(0, ["approve", asset, b, n - 1, n], n + 1),
    });
    const start = relay.stats.inventoryBatches;
    await until(
      () =>
        relay.stats.inventoryBatches > start &&
        [...relay.links.values()].every((l) => !l.wanting),
      "retry settled",
    );
  }
  const total = [...first.batches, ...last.batches]
    .flat()
    .filter((id) => id === spend).length;
  assert.equal(total, 4);
  assert.equal(relay.stats.contractRetries, 3);
  assert.equal(relay.stats.contractExhausted, 1);
  for (const l of relay.links.values()) assert.ok(l.bad.has(spend));
  assert.equal(relay.db.receipt(spend).state, "unknown");
  assert.equal(relay.stats.errors, 0);
});

test("duplicate sources take over a stalled request without another announcement", async (t) => {
  const { first, relay, last, spend, approval } = await delayedApproval(
    t,
    true,
  );
  relay.db.submit(approval);
  let held;
  const receive = first.receive.bind(first);
  first.receive = (link, m) => {
    if (m.kind === "want" && !held) {
      held = () => receive(link, m);
      return;
    }
    return receive(link, m);
  };
  await first.start();
  await relay.start();
  await until(() => held, "held request");
  const original = relay.links.get(first.id);
  // One announcement only. There must be a timed fallback even if the
  // original source sends nothing and the alternate stays quiet.
  const announce = last.announce.bind(last);
  last.announce = (link) => {
    announce(link);
    last.announce = () => {};
  };
  await last.start();
  await until(() => relay.db.hasTx(spend), "alternate delivery", 5000);
  const elapsed = Math.round(performance.now() - original.wantAt);
  held();
  await until(() => !original.wanting, "late reply settled");
  t.diagnostic(JSON.stringify({ elapsed }));
  assert.ok(elapsed >= 750);
  assert.equal(relay.stats.relayed, 1);
  assert.equal(relay.stats.errors, 0);
  assert.equal(relay.db.audit().pending, 2);
});

const { checkMovingFork, checkReversals, checkHeavyFork } =
  await import("./moving-fork.mjs");
test(
  "fork moves above, below or through the initial match during refinement",
  checkMovingFork,
);

test(
  "two upstream reversals and an abrupt stop during correction",
  checkReversals,
);

test(
  "signed blocks at skipped fork heights use spare lookup slots",
  checkHeavyFork,
);
