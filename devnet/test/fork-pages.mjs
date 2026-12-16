/** Compare paired downloads against the prior private release on the same fixtures. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { Ledger } from "../lab/ledger.mjs";
import {
  addr,
  pubkey,
  build,
  payment,
  header,
  clock,
  SPACING,
} from "../lab/protocol.mjs";
const root = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "qbx-branch-compare-"));
const stem = "QBX-Core-0.6.0";
async function fixture(label, read) {
  const bytes = read(".zip");
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    read(".sha256").toString().split(" ")[0],
  );
  const file = join(temp, label + ".zip");
  writeFileSync(file, bytes, { flag: "wx" });
  execFileSync("python3", ["-m", "zipfile", "-e", file, join(temp, label)]);
  const lib = await import(
    pathToFileURL(join(temp, label, stem, "ledger.mjs")).href
  );
  return new lib.Ledger(":memory:");
}
const all = [];
try {
  const old = await fixture("old", (ext) =>
    execFileSync(
      "git",
      ["show", "c43bd380d242a699e0d303157c8cd7a4943594f0:public/" + stem + ext],
      { cwd: root },
    ),
  );
  all.push(
    old,
    new Ledger(":memory:"),
    await fixture("kit", (ext) =>
      readFileSync(join(root, "public", stem + ext)),
    ),
  );
  const keys = Array.from(
    { length: 4 },
    () => generateKeyPairSync("ml-dsa-87").privateKey,
  );
  const senders = keys.map((k) => addr(pubkey(k)));
  const sinks = ["a", "b", "c", "d"].map((s) => s.repeat(64));
  const when = (h) => clock() - SPACING * (130 - h);
  let pairs = 0,
    pages = 0,
    changes = 0;
  function compare() {
    const expected = old.audit();
    const ids = old.inventory();
    for (const db of all.slice(1)) {
      assert.deepEqual(db.audit(), expected);
      assert.deepEqual(db.inventory(), ids);
      for (const a of [...senders, ...sinks])
        assert.deepEqual(db.account(a), old.account(a));
    }
  }
  for (const a of senders) {
    const block = build(old.head, a, [], when(old.head.height));
    for (const db of all) db.accept(block);
  }
  const tips = [old.head, old.head, old.head];
  const nonces = [0, 0, 0];
  for (let n = 0; n < 8; n++) {
    for (const [i, key] of keys.entries()) {
      const tx = payment(key, sinks[3], 11 + i, n);
      for (const db of all) assert.ok(db.submit(tx).added);
    }
  }
  compare();
  for (const [fork, count] of [
    [0, 9],
    [1, 8],
    [2, 10],
    [0, 3],
    [1, 6],
    [2, 5],
  ]) {
    for (let p = 0; p < count; p++) {
      const blocks = [];
      for (let j = 0; j < 2; j++) {
        const parent = tips[fork];
        const txs = keys.map((k, i) =>
          payment(k, sinks[fork], 2 + fork + i, nonces[fork]),
        );
        nonces[fork]++;
        const block = build(parent, sinks[fork], txs, when(parent.height));
        tips[fork] = header(block, parent);
        blocks.push(block);
      }
      const expected = blocks.map((b) => old.accept(b));
      const staged = [];
      for (const db of all.slice(1)) {
        const id = db.stageSidePage(blocks);
        staged.push(!!id);
        if (id) {
          assert.equal(id, expected[1].id);
          assert.ok(expected.every((r) => !r.adopted && !r.known));
        } else
          assert.deepEqual(
            blocks.map((b) => db.accept(b)),
            expected,
          );
      }
      assert.equal(staged[0], staged[1]);
      if (staged[0]) pairs++;
      if (expected.some((r) => r.detached)) changes++;
      pages++;
      compare();
    }
  }
  assert.ok(changes >= 3);
  assert.ok(pairs >= 12);
  console.log(
    JSON.stringify({
      pages,
      pairs,
      changes,
      confirmed: old.audit().transactions,
      pending: old.inventory().length,
    }),
  );
} finally {
  for (const db of all) db.close();
  rmSync(temp, { force: true, recursive: true });
}
