import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setEnvironmentData } from "node:worker_threads";

const v7 = existsSync(new URL("../qbx7.mjs", import.meta.url));
setEnvironmentData("qbx-devnet", v7 ? 7 : 6);
const { Ledger } = await import("../ledger.mjs");
const { addr, pubkey, payment, build, txid, clock, cost, UNIT } =
  await import("../protocol.mjs");
const keys = [0, 1].map(() => generateKeyPairSync("ml-dsa-87").privateKey);
const [a, b] = keys.map(k => addr(pubkey(k)));
const miner = "c".repeat(64);
const funds = 50 * UNIT;
function confirm(db, txs, recipient = miner) {
  db.accept(build(db.head, recipient, txs, clock() - 300));
}

test("pending debits are isolated, bounded and rebuilt on restart or tip change", t => {
  const dir = mkdtempSync(join(tmpdir(), "qbx-queue-"));
  const path = join(dir, "temp.sqlite");
  let db = new Ledger(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  confirm(db, [], a);
  const first = payment(keys[0], b, 25, 0);
  const second = payment(keys[0], b, 35, 1);
  const rival = payment(keys[0], b, 68, 0);
  db.submit(first);
  const snapshot = db.account(a);
  assert.deepEqual(Object.keys(snapshot), ["balance", "nonce", "spendable", "next"]);
  snapshot.spendable = 0;
  snapshot.next = 21;
  assert.equal(db.account(a).spendable, funds - cost(first));
  assert.equal(db.account(b).spendable, 0);
  assert.throws(() => db.submit(payment(keys[1], a, 1, 0)), /balance/);
  db.db.exec("CREATE TEMP TRIGGER pause BEFORE INSERT ON pool BEGIN SELECT RAISE(ABORT,'pause'); END");
  assert.throws(() => db.submit(second), /pause/);
  db.db.exec("DROP TRIGGER pause");
  assert.equal(db.account(a).next, 1);
  assert.equal(db.submit(first).added, false);
  db.close();
  db = new Ledger(path);
  const stmt = db.stmt.bind(db);
  let scans = 0;
  db.stmt = sql => {
    if (/SELECT body FROM pool WHERE sender/.test(sql)) scans++;
    return stmt(sql);
  };
  assert.equal(db.account(a).next, 1);
  assert.equal(db.account(a).spendable, funds - cost(first));
  assert.equal(db.submit(second).added, true);
  for (let i = 0; i < 32; i++) assert.equal(db.account(a).next, 2);
  assert.equal(scans, 1);
  assert.throws(() => confirm(db, [second]), /nonce/);
  assert.equal(db.account(a).spendable, funds - cost(first) - cost(second));
  confirm(db, [rival]);
  assert.deepEqual(db.inventory(), [txid(second)]);
  assert.deepEqual(db.account(a), {
    balance: funds - cost(rival), nonce: 1,
    next: 2, spendable: funds - cost(rival) - cost(second),
  });
  assert.equal(db.receipt(txid(first)).state, "unknown");
  assert.equal(db.receipt(txid(second)).state, "pending");
  confirm(db, [second]);
  assert.equal(db.account(a).next, 2);
  assert.equal(db.audit().pending, 0);
});

test("reconciliation keeps stable rows but preserves each version's sender ordering", t => {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  confirm(db, [], a);
  confirm(db, [], b);
  const payments = [0, 1, 2].map(n => payment(keys[0], b, 3, n));
  const last = payment(keys[1], a, 5, 0);
  for (const tx of [...payments, last]) db.submit(tx);
  confirm(db, [payments[0]]);
  const expected = v7 ? [payments[1], payments[2], last] : [payments[1], last, payments[2]];
  assert.deepEqual(db.inventory(), expected.map(txid));
  // A redundant delete and insert here would abort the block.
  db.db.exec("CREATE TEMP TRIGGER pause BEFORE INSERT ON pool BEGIN SELECT RAISE(ABORT,'rewritten'); END");
  confirm(db, [payments[1]]);
  db.db.exec("DROP TRIGGER pause");
  assert.deepEqual(db.inventory(), expected.slice(1).map(txid));
  assert.deepEqual(db.template().txs, expected.slice(1));
  confirm(db, db.pool());
  assert.equal(db.audit().transactions, 4);
});

test("inventory reads preserve order and follow committed queue updates only", t => {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  confirm(db, [], a);
  const transfers = [0, 1, 2].map(n => payment(keys[0], b, 23 + n, n));
  const ids = transfers.map(txid);
  const stmt = db.stmt.bind(db);
  let scans = 0;
  db.stmt = sql => {
    if (/SELECT (id|COUNT\(\*\) AS n|1) FROM pool/.test(sql)) scans++;
    return stmt(sql);
  };
  assert.equal(db.pendingCount(), 0);
  assert.deepEqual(db.inventory(), []);
  db.submit(transfers[0]);
  db.db.exec("CREATE TEMP TRIGGER halt BEFORE INSERT ON pool BEGIN SELECT RAISE(ABORT,'pause'); END");
  assert.throws(() => db.submit(transfers[1]), /pause/);
  db.db.exec("DROP TRIGGER halt");
  assert.equal(db.pendingCount(), 1);
  assert.equal(db.hasTx(ids[1]), false);
  assert.deepEqual(db.inventory(), ids.slice(0, 1));
  db.submit(transfers[1]);
  db.submit(transfers[2]);
  db.inventory().reverse().pop();
  for (let i = 0; i < 16; i++) {
    assert.equal(db.pendingCount(), ids.length);
    assert.deepEqual(db.inventory(), ids);
    assert.ok(ids.every(id => db.hasTx(id)));
  }
  assert.equal(scans, 0);
  db.db.exec("CREATE TEMP TRIGGER halt BEFORE DELETE ON pool BEGIN SELECT RAISE(ABORT,'pause'); END");
  assert.throws(() => confirm(db, [transfers[0]]), /pause/);
  db.db.exec("DROP TRIGGER halt");
  assert.equal(db.pendingCount(), 3);
  assert.deepEqual(db.inventory(), ids);
  assert.equal(db.audit().pending, 3);
  confirm(db, [transfers[0]]);
  assert.equal(db.pendingCount(), 2);
  assert.deepEqual(db.inventory(), ids.slice(1));
  assert.equal(db.hasTx(ids[0]), true);
  assert.equal(scans, 0);
  assert.equal(db.audit().pending, 2);
});

test("receipt page and explorer snapshot follow equal-height changes and resist caller edits", async t => {
  const { blockId } = await import("../protocol.mjs");
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  confirm(db, [], a);
  const choices = [1, 10].map(amount =>
    build(db.head, miner, [0, 1].map(n => payment(keys[0], b, amount + n, n)), clock() - 200),
  ).sort((x, y) => blockId(x) < blockId(y) ? 1 : -1);
  const [first, second] = choices;
  assert.equal(db.accept(first).adopted, true);
  const stmt = db.stmt.bind(db);
  let reads = 0, singles = 0;
  db.stmt = sql => {
    if (/SELECT body FROM blocks WHERE id/.test(sql)) reads++;
    if (/SELECT json_extract\(body,/.test(sql)) singles++;
    return stmt(sql);
  };
  const id = txid(first.txs[0]);
  const receipt = db.receipt(id);
  receipt.tx.sig = "";
  if (v7) receipt.tx.action[2] = 0;
  assert.equal(reads, 0);
  const reused = db.receipt(id).tx;
  assert.deepEqual(reused, first.txs[0]);
  reused.nonce = 21;
  if (v7) reused.action[1] = miner;
  assert.deepEqual(db.receipt(id).tx, first.txs[0]);
  assert.deepEqual(db.receipt(txid(first.txs[1])).tx, first.txs[1]);
  assert.equal(singles, 1);
  assert.equal(reads, 1);
  const headers = db.recentHeaders();
  assert.throws(() => headers[0].ids.pop(), TypeError);
  headers.pop();
  assert.equal(db.recentHeaders().length, 2);
  assert.equal(db.accept(second).adopted, true);
  assert.equal(db.receipt(id).state, "unknown");
  assert.equal(db.hasTx(id), false);
  const replacement = txid(second.txs[0]);
  assert.deepEqual(db.receipt(replacement).tx, second.txs[0]);
  assert.deepEqual(db.recentHeaders()[0].ids, second.txs.map(txid));
  confirm(db, [payment(keys[0], b, 37, 2)]);
  const latest = db.recentHeaders()[0];
  assert.equal(db.receipt(latest.ids[0]).block, latest.hash);
  assert.equal(db.receipt(replacement).confirmations, 2);
  assert.deepEqual(db.receipt(replacement).tx, second.txs[0]);
  assert.equal(db.audit().transactions, 3);
});

test("eight senders retain verified pending rows across stable tips, rollback and restart", t => {
  const dir = mkdtempSync(join(tmpdir(), "qbx-pending-replay-"));
  const file = join(dir, "temp.sqlite");
  let db = new Ledger(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const signers = Array.from({ length: 8 }, () => generateKeyPairSync("ml-dsa-87").privateKey);
  const addresses = signers.map(k => addr(pubkey(k)));
  for (const address of addresses) confirm(db, [], address);
  const rows = [0, 1, 2, 3].map(n => signers.map(k => payment(k, miner, n + 1, n)));
  for (const tx of rows.flat()) {
    const mutable = structuredClone(tx);
    db.submit(mutable);
    mutable.nonce++;
    if (v7) mutable.action[2] = funds;
    else mutable.amount = funds;
    mutable.sig = "";
  }
  function applyWithoutBodies(batch) {
    const original = db.stmt.bind(db);
    db.stmt = sql => {
      assert.doesNotMatch(sql, /SELECT (?:\*|[^;]*\bbody\b) FROM pool/i);
      return original(sql);
    };
    try { confirm(db, batch); }
    finally { db.stmt = original; }
  }
  applyWithoutBodies(rows[0]);
  assert.deepEqual(db.pool(), rows.slice(1).flat());
  db.close();
  db = new Ledger(file);
  applyWithoutBodies(rows[1]);
  // One conflicting confirmed transaction forces row replacement. Stop the
  // rewrite and retry the original batch to exercise the pre-COMMIT index.
  const rival = payment(signers[0], miner, 40, 2);
  db.db.exec("CREATE TEMP TRIGGER halt BEFORE INSERT ON pool BEGIN SELECT RAISE(ABORT,'pause'); END");
  assert.throws(() => confirm(db, [rival]), /pause/);
  db.db.exec("DROP TRIGGER halt");
  assert.deepEqual(db.pool(), rows.slice(2).flat());
  assert.equal(db.audit().pending, 16);
  applyWithoutBodies(rows[2]);
  applyWithoutBodies(rows[3]);
  assert.equal(db.audit().transactions, 32);
  assert.equal(db.pendingCount(), 0);
  for (const address of addresses) assert.equal(db.account(address).next, 4);
});

test("replaced branch restores a displaced transaction and its pending descendants", async t => {
  const { header } = await import("../protocol.mjs");
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  confirm(db, [], a);
  confirm(db, [], b);
  const pivot = db.head;
  const displaced = payment(keys[0], b, 7, 0);
  const child = payment(keys[0], b, 11, 1);
  const competing = payment(keys[1], a, 17, 0);
  const now = clock() - 150;
  confirm(db, [displaced]);
  db.submit(child);
  db.submit(payment(keys[1], a, 15, 0));
  const other = build(pivot, miner, [competing], now);
  db.accept(other);
  db.accept(build(header(other, pivot), miner, [], now + 1));
  assert.deepEqual(db.pool(), [displaced, child]);
  assert.equal(db.audit().pending, 2);
  assert.equal(db.account(b).next, 1);
  confirm(db, [displaced]);
  assert.deepEqual(db.pool(), [child]);
  confirm(db, [child]);
  assert.equal(db.audit().transactions, 3);
  assert.equal(db.pendingCount(), 0);
});

if (v7) test("projected VM calls reuse verified deploy IDs and immutable code after a new tip", async t => {
  const { actionTx } = await import("../protocol.mjs");
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  confirm(db, [], a);
  confirm(db, [], b);
  const deploy = actionTx(keys[0], ["deploy", "Gate", ["OWNER", "ASSERT", "A", "SET0"]], 0);
  const app = db.submit(deploy).id;
  deploy.action[2].splice(0, 2);
  const ownerCall = actionTx(keys[0], ["call", app, 8, 0], 1);
  db.submit(ownerCall);
  confirm(db, []);
  assert.equal(db.audit().pending, 2);
  assert.throws(() => db.submit(actionTx(keys[1], ["call", app, 5, 0], 0)), /assertion/);
  const purchase = payment(keys[1], a, 2, 0);
  db.submit(purchase);
  confirm(db, db.pool());
  assert.equal(db.entry("@asset:" + app).data.slots[0], 8);
  assert.equal(db.audit().transactions, 3);
});

test("queue public keys are bounded and each signature and payload is verified", async t => {
  const { QueueVerifier, verifyTx, encode, payload, sha } = await import("../protocol.mjs");
  const verifier = new QueueVerifier();
  const first = payment(keys[0], b, 5, 0);
  const second = payment(keys[0], miner, 6, 1);
  const other = payment(keys[1], a, 6, 1);
  assert.throws(() => verifier.verify({ ...first, sig: other.sig }), /signature/);
  assert.equal(verifier.size, 0);
  for (const tx of [first, second]) {
    assert.equal(verifier.verify(tx), a);
    assert.equal(txid(tx), sha(encode([...payload(tx), tx.sig])));
  }
  assert.equal(verifier.size, 1);
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  confirm(db, [], a);
  db.submit(first);
  for (const [invalid, error] of [
    [{ ...second, sig: first.sig }, /signature/],
    [{ ...second, sig: other.sig }, /signature/],
    [{ ...second, pub: other.pub }, /signature/],
    [{ ...second, sig: second.sig.toUpperCase() }, /transaction format/],
    [{ ...second, pub: first.pub.toUpperCase() }, /transaction format/],
    [{ ...second, nonce: -1 }, /quantity/],
    [{ ...second, extra: true }, /schema/],
  ]) {
    assert.throws(() => verifier.verify(invalid), error);
    assert.throws(() => verifyTx(invalid), error);
    assert.throws(() => db.submit(invalid), error);
  }
  assert.equal(verifier.size, 1);
  assert.deepEqual(db.inventory(), [txid(first)]);
  assert.equal(db.submit(second).added, true);
  assert.equal(db.audit().pending, 2);
  for (let i = 0; i < 10; i++) {
    const key = generateKeyPairSync("ml-dsa-87").privateKey;
    assert.equal(verifier.verify(payment(key, miner, 1, 0)), addr(pubkey(key)));
    assert.equal(verifier.size, Math.min(8, i + 2));
  }
  assert.equal(verifier.verify(first), a);
  assert.equal(verifier.size, 8);
});

test("read-only inventory still follows committed rows after a writer restart", t => {
  const dir = mkdtempSync(join(tmpdir(), "qbx-queue-reader-"));
  const file = join(dir, "temp.sqlite");
  let db = new Ledger(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  confirm(db, [], a);
  const transfers = [0, 1, 2].map(n => payment(keys[0], b, 3, n));
  const ids = transfers.map(txid);
  for (const tx of transfers) db.submit(tx);
  confirm(db, [transfers[0]]);
  for (const readOnly of [false, true]) {
    db.close();
    db = new Ledger(file, readOnly);
    assert.equal(db.pendingCount(), 2);
    assert.deepEqual(db.inventory(), ids.slice(1));
    assert.ok(ids.every(id => db.hasTx(id)));
    assert.equal(db.hasTx("0".repeat(64)), false);
  }
});
