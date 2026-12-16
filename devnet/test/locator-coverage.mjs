/** Bound locator work for long histories using a synthetic height index.
 * This measures hash selections only. The real network and restart cases
 * are in lab/test/moving-fork.mjs. No database or sockets are opened.
 */
import assert from "node:assert/strict";
import { Ledger } from "../lab/ledger.mjs";
import { GENESIS, MAX_TX } from "../lab/protocol.mjs";
const id = (h) => (h === 0 ? GENESIS.id : h.toString(16).padStart(128, "0"));
const height = (hash) => (hash === GENESIS.id ? 0 : parseInt(hash, 16));
function widest(loc) {
  let span = 0;
  for (let i = 1; i < loc.length; i++) {
    const gap = height(loc[i - 1]) - height(loc[i]);
    assert.ok(gap > 0);
    span = Math.max(span, gap);
  }
  return span;
}

let cases = 0,
  improved = 0,
  trimmed = 0,
  peakReads = 0;
const tips = [
  19, 32, 63, 64, 65, 208, 264, 512, 1024, 4096, 65535, 65536, 65537, 1048576,
];
for (const tip of tips) {
  let reads = 0;
  const index = {
    head: { height: tip, id: id(tip) },
    addTransferSamples(heights) {
      assert.ok(tip <= 310 && heights.length < 64);
      Ledger.prototype.addTransferSamples.call(
        {
          stmt() {
            return { all: () => [] };
          },
        },
        heights,
      );
    },
    meta(hash) {
      reads++;
      return { id: hash, height: height(hash) };
    },
    at(h) {
      reads++;
      assert.ok(Number.isInteger(h) && h >= 0 && h <= tip);
      return id(h);
    },
  };
  const lookup = (...args) =>
    Ledger.prototype.refineLocator.call(index, ...args);
  const sparse = Ledger.prototype.locator.call(index);
  for (let i = 1; i < sparse.length; i++) {
    const base = sparse[i],
      upper = height(sparse[i - 1]);
    const low = height(base) + 2;
    if (upper - low < 16) continue;
    const tail = sparse.slice(i);
    const candidates = [sparse];
    // Also model a correction from the top of a previous focused window.
    const focused = lookup(sparse, base, id(low));
    if (focused) candidates.push([id(tip), focused[0], ...tail]);
    for (const input of candidates) {
      const start = input === sparse ? base : input[1];
      const anchor = id(height(start) + 2);
      const original = lookup(input, start, anchor);
      reads = 0;
      const actual = lookup(input, start, anchor, true);
      if (!original) {
        assert.equal(actual, null);
        continue;
      }
      assert.deepEqual(
        actual.filter((x) => original.includes(x)),
        original,
      );
      assert.equal(actual.at(-1), GENESIS.id);
      assert.ok(actual.length <= 64);
      if (original.length < 64) assert.equal(actual[0], id(tip));
      const span = (list) => Math.max(tip - height(list[0]), widest(list));
      if (actual.length < 64) assert.ok(span(actual) <= 5);
      if (actual.length < Math.min(tip + 1, 64)) trimmed++;
      assert.ok(span(actual) <= span(original));
      if (span(actual) < span(original)) improved++;
      assert.ok(reads <= 2 * 64 + 64 + 4);
      peakReads = Math.max(peakReads, reads);
      cases++;
    }
  }
}
assert.ok(cases > 50 && improved > 0 && trimmed > 0);
console.log(
  JSON.stringify({
    synthetic: true,
    maxHeight: tips.at(-1),
    cases,
    improved,
    trimmed,
    peakReads,
  }),
);

// SQLite index fixture only. Two spare slots and more eligible heights.
// Ignore an already sampled height, prefer the larger batch, then the newer tie.
const db = new Ledger(":memory:");
try {
  const write = db.stmt("INSERT INTO transfers VALUES(?,?,?)");
  for (const [h, n] of [
    [120, 32],
    [9, 8],
    [37, 4],
    [81, 4],
    [85, 1],
    [130, 32],
  ]) {
    for (let i = 0; i < n; i++) write.run(h + "-" + i, h, i);
  }
  const even = Array.from({ length: 62 }, (_, i) => 122 - i * 2);
  const selected = [...even];
  db.addTransferSamples(selected);
  assert.deepEqual(
    selected,
    [...even, 9, 81].sort((a, b) => b - a),
  );
  db.addTransferSamples(selected);
  assert.equal(selected.length, 64);
  const long = [311, 0];
  db.addTransferSamples(long);
  assert.deepEqual(long, [311, 0]);
  console.log(
    JSON.stringify({ indexTieBreak: true, slots: 2, selected: [9, 81] }),
  );

  // Saturate the height bound with index rows, without creating any wallets.
  db.stmt("DELETE FROM transfers").run();
  for (let h = 1; h <= 310; h++)
    for (let i = 0; i < MAX_TX; i++) write.run(h + "-" + i, h, i);
  const five = Array.from({ length: 63 }, (_, i) => 310 - 5 * i);
  const durations = [];
  for (let i = 0; i < 100; i++) {
    const page = [...five];
    const start = performance.now();
    db.addTransferSamples(page);
    durations.push(performance.now() - start);
    assert.deepEqual(page, [310, 309, ...five.slice(1)]);
  }
  durations.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      indexOnly: true,
      rows: 310 * MAX_TX,
      iterations: durations.length,
      medianUs: Math.round(durations[49] * 1000),
      p95Us: Math.round(durations[94] * 1000),
    }),
  );
} finally {
  db.close();
}
