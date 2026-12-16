import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { setEnvironmentData } from "node:worker_threads";
import * as wallet from "./wallet.mjs";

setEnvironmentData("qbx-devnet", 7);
const core = await import("../lab/protocol.mjs");
const identity = await import("../lab/identity.mjs");
const to = wallet.checked("b".repeat(64));
const from = wallet.checked("a".repeat(64));
const pass = randomBytes(26).toString("base64url");

test("checked addresses round-trip in Core and the browser", () => {
  assert.equal(core.checkedAddress(wallet.raw(from)), from);
  assert.equal(core.readAddress(to), wallet.raw(to));
  assert.throws(() => wallet.raw(to.replace("qbx7", "qbx6")));
  assert.throws(() =>
    wallet.raw(to.slice(0, -1) + (to.endsWith("1") ? "0" : "1")),
  );
});
test("integer amounts, fees and limits", () => {
  const q = wallet.quote(from, to, "2.00000001");
  assert.equal(q.amount, 200000001);
  assert.equal(q.total, q.amount + q.fee);
  assert.throws(() => wallet.quote(from, from, "1"));
  for (const amount of [
    "0",
    "00",
    "1e-4",
    "-0.1",
    "0.000000001",
    "1,250",
    "21000000.00000001",
  ])
    assert.throws(() => wallet.quote(from, to, amount));
});
test("Core opens a browser backup and verifies the signed payment", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qbx7-web-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "encrypted.qwallet");
  const v = await wallet.create(pass);
  writeFileSync(file, JSON.stringify(v), { mode: 0o600 });
  const key = identity.unlock(file, pass);
  assert.equal(core.addr(core.pubkey(key)), v.address);
  const sender = wallet.checked(v.address);
  const review = {
    ...wallet.quote(sender, to, "1.25"),
    from: sender,
    nonce: 1,
  };
  const { id, tx } = await wallet.sign(v, pass, review);
  assert.equal(core.verifyTx(tx), v.address);
  assert.equal(core.txid(tx), id);
  assert.throws(() => core.verifyTx({ ...tx, nonce: 2 }));
  await assert.rejects(wallet.sign(v, pass, { ...review, to: from }));
  await assert.rejects(wallet.validate(v, pass + "!"));
});
test("browser restores a CLI-created Core 0.7 wallet", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qbx7-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "encrypted.qwallet");
  const address = identity.newWallet(file, pass);
  const v = wallet.inspect(JSON.parse(readFileSync(file, "utf8")));
  assert.equal(v.address, address);
  assert.equal(await wallet.validate(v, pass), true);
  await assert.rejects(
    wallet.validate({ ...v, network: "QBX-devnet-v6" }, pass),
  );
});
