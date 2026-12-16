/** Local comparison. Requires the private Git checkout and node --expose-gc. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  addr,
  pubkey,
  clock,
  SPACING,
  build,
  payment,
} from "../lab/protocol.mjs";
import { Ledger } from "../lab/ledger.mjs";

assert.ok(global.gc, "Run node --expose-gc test/replay-memory.mjs");
const base = "e798b44da3f9b321153e1e8aeae54cfa542dacd7";
const temp = mkdtempSync(join(tmpdir(), "qbx-replay-"));
const root = join(import.meta.dirname, "..");
async function released(label, read) {
  const stem = "QBX-Core-0.6.0";
  const archive = read(stem + ".zip");
  assert.equal(
    createHash("sha256").update(archive).digest("hex"),
    read(stem + ".sha256")
      .toString()
      .split(" ")[0],
  );
  const path = join(temp, label + ".zip");
  writeFileSync(path, archive);
  execFileSync("python3", ["-m", "zipfile", "-e", path, join(temp, label)]);
  return (await import(pathToFileURL(join(temp, label, stem, "ledger.mjs"))))
    .Ledger;
}
try {
  const Previous = await released("previous", (file) =>
    execFileSync("git", ["show", base + ":public/" + file], { cwd: root }),
  );
  const Packaged = await released("packaged", (file) =>
    readFileSync(join(root, "public", file)),
  );
  const src = join(temp, "fixture.sqlite");
  const seed = new Ledger(src);
  const key = generateKeyPairSync("ml-dsa-87").privateKey;
  const when = clock() - 300 * SPACING;
  let candidate, original;
  try {
    seed.accept(build(seed.head, addr(pubkey(key)), [], when));
    candidate = build(seed.head, "b".repeat(64), [], when + SPACING);
    for (let n = 0; n < 64; n++) {
      const txs = Array.from({ length: 32 }, (_, i) =>
        payment(key, "c".repeat(64), 1, 32 * n + i),
      );
      seed.accept(
        build(seed.head, "a".repeat(64), txs, when + (n + 1) * 3 * SPACING),
      );
    }
    original = seed.audit();
    assert.equal(original.transactions, 2048);
  } finally {
    seed.close();
  }
  for (const [label, Release] of [
    ["previous", Previous],
    ["source", Ledger],
    ["packaged", Packaged],
  ]) {
    const copy = join(temp, label + ".sqlite");
    copyFileSync(src, copy);
    const db = new Release(copy);
    try {
      let reads = 0,
        heapDelta,
        serializedBytes,
        ms;
      const row = db.row.bind(db),
        pivot = db.pivot.bind(db);
      db.row = (id) => {
        reads++;
        return row(id);
      };
      db.pivot = (parent) => {
        global.gc();
        const before = process.memoryUsage().heapUsed;
        const start = performance.now();
        const displaced = pivot(parent);
        ms = +(performance.now() - start).toFixed(2);
        global.gc();
        heapDelta = process.memoryUsage().heapUsed - before;
        assert.equal(displaced.length, 64);
        // Heap deltas include GC noise. Count the exact JSON size of the
        // returned list separately without creating a second full copy.
        serializedBytes = 2 + displaced.length - 1;
        for (const entry of displaced)
          serializedBytes += Buffer.byteLength(JSON.stringify(entry));
        if (label === "previous") assert.ok(serializedBytes > 28 * 1024 * 1024);
        else assert.equal(serializedBytes, 64 * (128 + 3) + 1);
        return displaced;
      };
      const result = db.accept(candidate);
      assert.equal(result.adopted, false);
      assert.equal(reads, label === "previous" ? 64 : 0);
      console.log(
        JSON.stringify({ label, reads, serializedBytes, heapDelta, ms }),
      );
      assert.deepEqual(db.audit(), original);
    } finally {
      db.close();
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
