import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Ledger } from "../ledger.mjs";
import { newWallet, walletAddress, unlock } from "../identity.mjs";
import {
  checkedAddress,
  readAddress,
  UNIT,
  CAP,
  PERIOD,
  GENESIS,
  MAX_TX,
  MAX_POOL,
  CHAIN,
  MAX_BLOCK,
  clock,
  encode,
  header,
  merkle,
  build,
  blockId,
  addr,
  pubkey,
  parseAmount,
  subsidy,
  payment,
  verifyTx,
  txid,
} from "../protocol.mjs";
const key = generateKeyPairSync("ml-dsa-87").privateKey,
  A = addr(pubkey(key)),
  B = "b".repeat(64),
  C = "c".repeat(64);
function store(t) {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  return db;
}
function scratch(t) {
  const p = mkdtempSync(join(tmpdir(), "qbx-unit-"));
  t.after(() => rmSync(p, { recursive: true, force: true }));
  return p;
}
const pay = (n, value = 1, to = B) => payment(key, to, value, n);
function give(db) {
  db.accept(build(db.head, A, [], clock() - 1000));
  return db.head;
}
test("fixed genesis, decimal units, halving boundaries and final supply", () => {
  assert.equal(
    GENESIS.id,
    "9eff340b1a159b9e175973f28199c10dba5a1367112617cc13d8f1e633e836d1d65d60da9c86491548191cc73db2f90c34f80dc4538ac828e6fd3526e5108707",
  );
  assert.equal(parseAmount("0.00000001"), 1);
  assert.equal(parseAmount("21000000"), CAP);
  for (const s of ["1e-2", "0", "-1", "1.000000001", "21000001", "01.0"])
    assert.throws(() => parseAmount(s));
  assert.equal(subsidy(PERIOD), 50 * UNIT);
  assert.equal(subsidy(PERIOD + 1), 25 * UNIT);
  assert.equal(subsidy(33 * PERIOD + 1), 0);
  assert.equal(
    Array.from(
      { length: 34 },
      (_, i) => subsidy(i * PERIOD + 1) * PERIOD,
    ).reduce((a, b) => a + b),
    2099999997690000,
  );
});
test("ML-DSA-87 signature covers the sender, recipient, value, nonce and network", () => {
  const tx = pay(0);
  assert.equal(verifyTx(tx), A);
  assert.equal(tx.pub.length / 2, 2592);
  assert.equal(tx.sig.length / 2, 4627);
  for (const change of [
    { amount: 2 },
    { to: C },
    { nonce: 1 },
    { chain: CHAIN + "2" },
    { memo: "unsupported" },
    { sig: "0".repeat(9254) },
  ])
    assert.throws(() => verifyTx({ ...tx, ...change }));
  assert.throws(() => pay(0, 1, A), /same address/);
});
test("encrypted wallet round trip, address consistency and non-overwrite", (t) => {
  const path = join(scratch(t), "test.qwallet"),
    pass = "disposable example only";
  const address = newWallet(path, pass);
  assert.equal(walletAddress(path), address);
  assert.equal(addr(pubkey(unlock(path, pass))), address);
  const bytes = readFileSync(path, "utf8");
  assert.ok(!bytes.includes(pass));
  assert.throws(() => unlock(path, pass + "x"), /mismatch/);
  assert.throws(() => newWallet(path, pass), /EEXIST/);
  assert.equal(readFileSync(path, "utf8"), bytes);
});
test("pending reservations, duplicate suppression and atomic block rollback", (t) => {
  const db = store(t),
    p = give(db),
    a = pay(0, 40 * UNIT),
    b = pay(1, 11 * UNIT);
  assert.ok(db.submit(a).added);
  assert.ok(!db.submit(a).added);
  assert.throws(() => db.submit(pay(0)), /nonce/);
  assert.throws(() => db.submit(b), /balance/);
  assert.deepEqual(db.account(A), {
    nonce: 0,
    next: 1,
    balance: 50 * UNIT,
    spendable: 10 * UNIT,
  });
  assert.throws(() => db.accept(build(p, B, [a, b])), /balance/);
  assert.throws(() => db.accept(build(p, B, [a, a])), /nonce/);
  assert.equal(db.head.id, p.id);
  assert.equal(db.balance(B).balance, 0);
  assert.equal(db.audit().pending, 1);
  db.accept(build(p, C, [a]));
  assert.ok(!db.submit(a).added);
  assert.equal(db.receipt(txid(a)).state, "confirmed");
  assert.equal(db.audit().pending, 0);
});
test("ordered Merkle tree, proof, time, network and size rules", (t) => {
  const db = store(t),
    p = give(db),
    txs = [pay(0), pay(1), pay(2)],
    b = build(p, B, txs);
  assert.notEqual(merkle(txs), merkle([...txs].reverse()));
  assert.throws(() => db.accept({ ...b, txs: [...txs].reverse() }), /merkle/);
  assert.throws(
    () => db.accept({ ...b, txs: [...txs, ...txs] }),
    /proof|merkle|nonce|signature/,
  );
  assert.throws(() => db.accept({ ...b, time: p.time }), /timestamp/);
  assert.throws(() => db.accept({ ...b, time: clock() + 500 }), /timestamp/);
  assert.throws(() => db.accept({ ...b, chain: "different" }), /link/);
  assert.throws(() => db.accept({ ...b, bits: 10 }), /header/);
  assert.throws(
    () => db.accept({ ...b, txs: Array(33).fill(txs[0]) }),
    /limit/,
  );
  let n = b.nonce + 1;
  while (blockId({ ...b, nonce: n }).startsWith("000")) n++;
  assert.throws(() => db.accept({ ...b, nonce: n }), /proof/);
  assert.equal(db.audit().transactions, 0);
});
test("pool reaches 256, blocks take 32 payments and preserve sequential change", (t) => {
  const db = store(t);
  give(db);
  for (let i = 0; i < MAX_POOL; i++) db.submit(pay(i));
  assert.throws(() => db.submit(pay(MAX_POOL)), /pool full/);
  for (let i = 0; i < MAX_POOL / MAX_TX; i++) {
    const { parent, txs } = db.template();
    assert.equal(txs.length, MAX_TX);
    const b = build(parent, C, txs);
    assert.ok(encode(b).length <= MAX_BLOCK);
    db.accept(b);
  }
  assert.equal(db.audit().transactions, MAX_POOL);
  assert.equal(db.account(B).balance, MAX_POOL);
  assert.equal(db.account(A).nonce, MAX_POOL);
});
test("equal-work forks choose the same hash independent of delivery order", (t) => {
  const a = store(t),
    b = store(t),
    ts = clock() - 50;
  const x = build(GENESIS, A, [], ts),
    y = build(GENESIS, B, [], ts);
  a.accept(x);
  a.accept(y);
  b.accept(y);
  b.accept(x);
  assert.deepEqual(a.audit(), b.audit());
  assert.equal(a.head.id, [blockId(x), blockId(y)].sort()[0]);
});
test("shorter but heavier fork wins and undo restores account balances", (t) => {
  const db = store(t);
  const ts = clock() - 50000;
  for (let i = 0; i < 19; i++) db.accept(build(db.head, A, [], ts + i * 1300));
  assert.equal(db.head.bits, 11);
  const before = db.head;
  let p = GENESIS;
  for (let i = 0; i < 17; i++) {
    const b = build(p, B, [], ts + i);
    db.accept(b);
    p = header(b, p);
  }
  assert.equal(db.head.id, p.id);
  assert.ok(p.work > before.work);
  assert.equal(p.bits, 13);
  assert.equal(db.balance(A).balance, 0);
  assert.equal(db.balance(B).balance, 17 * 50 * UNIT);
  db.audit();
});
test("fork replay uses parent balances, requeues valid detached payments and drops conflicts", (t) => {
  for (const conflict of [false, true]) {
    const db = store(t),
      p = give(db),
      x = pay(0, 1234),
      y = pay(0, 55, C);
    db.accept(build(p, A, [x]));
    db.accept(build(db.head, B));
    assert.throws(() => db.accept(build(p, B, [pay(0, 51 * UNIT)])), /balance/);
    let side = p;
    for (let i = 0; i < 3; i++) {
      const b = build(side, C, conflict && i === 0 ? [y] : [], p.time + i + 2);
      db.accept(b);
      side = header(b, side);
    }
    assert.equal(db.head.id, side.id);
    assert.equal(db.balance(B).balance, 0);
    assert.equal(db.receipt(txid(x)).state, conflict ? "unknown" : "pending");
    assert.equal(db.audit().transactions, conflict ? 1 : 0);
  }
});
test("reopen, backup and startup consistency checks for persistent state", (t) => {
  const p = scratch(t),
    file = join(p, "ledger.sqlite"),
    copy = join(p, "recovery.sqlite");
  let db = new Ledger(file);
  give(db);
  db.submit(pay(0));
  const state = db.audit();
  db.backup(copy);
  db.close();
  for (const path of [file, copy]) {
    db = new Ledger(path);
    assert.deepEqual(db.audit(), state);
    db.close();
  }
  const raw = new DatabaseSync(copy);
  raw.exec("UPDATE accounts SET balance=balance-1");
  raw.close();
  assert.throws(() => new Ledger(copy), /account mismatch/);
});

test("offline address plan maps node certificates and private endpoints before launch", async (t) => {
  const { init, loadConfig } = await import("../identity.mjs");
  const root = join(scratch(t), "nodes");
  assert.throws(
    () => init(root, 2, 46100, "line", ["10.1.0.10", "example.invalid"]),
    /private IPv4/,
  );
  const hosts = ["10.1.0.10", "10.1.0.11"];
  init(root, 2, 46100, "line", hosts);
  const left = loadConfig(join(root, "node1")),
    right = loadConfig(join(root, "node2"));
  assert.deepEqual(left.peers, right.peers);
  assert.equal(left.peers.node2.host, hosts[1]);
  assert.equal(right.peers.node2.port, 46101);
  assert.notEqual(left.peers.node1.pin, right.peers.node2.pin);
});

test("fixed first-block vector defines the byte serialization and proof result", () => {
  const b = build(GENESIS, "0".repeat(64), [], 1700000000);
  assert.equal(b.nonce, 14579);
  assert.equal(
    b.root,
    "b44f83bd7da41338ad86199e777c9655c10745bab14235f2adc07f535a2921a6",
  );
  assert.equal(
    blockId(b),
    "000c5dc701bb4b624fa7d224ed7cbe6ad80b3fb681e21a717c533bf3d4b18f9f9d34539aa2d319af7b1b4adea0185887b7e57a12ccecedc334d71fa6180e4d05",
  );
});
test("locator search finds a common block and allows a paused side-branch download", (t) => {
  const dst = store(t),
    src = store(t);
  for (let i = 0; i < 5; i++) {
    const block = build(src.head, A, [], clock() - 1000 + i);
    src.accept(block);
    dst.accept(block);
  }
  for (let i = 0; i < 12; i++)
    dst.accept(build(dst.head, B, [], clock() - 900 + i));
  for (let i = 0; i < 18; i++)
    src.accept(build(src.head, C, [], clock() - 900 + i));
  let cursor = dst.head.id,
    pages = 0;
  while (cursor !== src.head.id) {
    const page = src.page(dst.locator(cursor));
    assert.ok(page.blocks.length && page.blocks.length <= 2);
    for (const block of page.blocks) cursor = dst.accept(block).id;
    assert.ok(++pages < 17);
  }
  assert.deepEqual(dst.audit(), src.audit());
});

test("address checks bind the network and catch edits before signing", () => {
  const rendered = "qbx6:" + B + ":d6cb297e";
  assert.equal(checkedAddress(B), rendered);
  assert.equal(readAddress(" " + rendered.toUpperCase()), B);
  assert.equal(readAddress(B), B);
  assert.equal(readAddress(checkedAddress(A)), A);
  for (const bad of [
    rendered.replace("qbx6", "qbx5"),
    rendered.slice(0, -1),
    rendered + "0",
    "Q" + B,
    undefined,
    "",
  ])
    assert.throws(() => readAddress(bad));
  for (let i = 5; i < rendered.length; i++) {
    const changed = rendered.slice(0, i) + "0" + rendered.slice(i + 1);
    assert.throws(() => readAddress(changed));
  }
  assert.throws(() => verifyTx(pay(0, 1, rendered)));
});

test("explorer tail follows equal-height reorgs and has a fixed working set", (t) => {
  const db = store(t);
  assert.deepEqual(db.recentHeaders(), []);
  const when = clock() - 36000;
  const choices = [
    build(GENESIS, A, [], when),
    build(GENESIS, B, [], when),
  ].sort((a, b) => (blockId(a) < blockId(b) ? 1 : -1));
  db.accept(choices[0]);
  assert.equal(db.recentHeaders()[0].hash, blockId(choices[0]));
  db.accept(choices[1]);
  assert.equal(db.recentHeaders()[0].hash, blockId(choices[1]));
  for (let i = 1; i <= 21; i++)
    db.accept(build(db.head, A, [], when + i * 1300));
  const txs = [pay(0), pay(1), pay(2)];
  db.accept(build(db.head, B, txs));
  const rows = db.recentHeaders();
  assert.equal(rows.length, 16);
  assert.equal(rows.at(-1).height, 8);
  assert.deepEqual(rows[0].ids, txs.map(txid));
  assert.equal(rows[0].root, merkle(txs));
  assert.equal(db.tailCache.size, 16);
  assert.equal(db.recentHeaders()[0], rows[0]);
  assert.equal(db.audit().transactions, 3);
});
