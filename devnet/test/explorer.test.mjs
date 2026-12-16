import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveSearch,
  qbx,
  addressTotals,
  detailParams,
  movements,
} from "../core/explorer.mjs";
const address = "5".repeat(64),
  txid = "c".repeat(64),
  hash = "a".repeat(128);
test("explorer routes support old bare links, explicit searches and stable pagination", () => {
  for (const q of ["#004", "block/4", "4"])
    assert.equal(resolveSearch(q).q, "4");
  assert.equal(resolveSearch("  " + hash.toUpperCase() + " ").kind, "block");
  assert.equal(resolveSearch(address).q, address);
  assert.deepEqual(detailParams(resolveSearch("tx/" + txid), "all"), {
    q: txid,
    role: "all",
    summary: "1",
    kind: "tx",
  });
  assert.deepEqual(
    detailParams(resolveSearch("address/" + address), "sent", 12),
    { q: address, role: "sent", summary: "1", kind: "address", before: "12" },
  );
  assert.deepEqual(detailParams(resolveSearch("transactions"), "all", 17), {
    view: "transfers",
    before: "17",
  });
  for (const q of [
    "0",
    "-1",
    "1.5",
    "tx/" + hash,
    "address/13",
    hash.slice(1),
    "tx/xyz",
    "123456789012345",
  ])
    assert.equal(resolveSearch(q).view, "invalid");
});
test("address activity preserves both movements in a block and excludes unrelated transfers", () => {
  const r = {
    height: 1,
    amount: 1230001,
    sender: address,
    miner: address,
    recipient: "d".repeat(64),
    txid,
  };
  const list = (who, role) =>
    movements([r], who, role).map((x) => [x.kind, x.amount]);
  assert.deepEqual(list(address), [
    ["sent", "0.01230001"],
    ["reward", "50"],
  ]);
  assert.deepEqual(list(address, "sent"), [["sent", "0.01230001"]]);
  assert.deepEqual(list(address, "mined"), [["reward", "50"]]);
  assert.deepEqual(list(r.recipient), [["received", "0.01230001"]]);
  assert.deepEqual(list(r.recipient, "sent"), []);
  assert.deepEqual(movements([{ ...r, txid: null }], "", "all", true), []);
  assert.deepEqual(
    movements([{ ...r, miner: txid }], txid).map((x) => x.kind),
    ["reward"],
  );
});
test("turnover and reward calculations preserve every base unit beyond safe Number totals", () => {
  assert.equal(qbx("9007199254740993"), "90071992.54740993");
  assert.deepEqual(
    addressTotals({
      balance: 1,
      stats: { sent: "9007199254740993", received: "9007199254740994" },
    }),
    { sent: "90071992.54740993", received: "90071992.54740994", rewards: "0" },
  );
  assert.throws(
    () => addressTotals({ balance: 0, stats: { received: "1", sent: "0" } }),
    /mismatch/,
  );
});
