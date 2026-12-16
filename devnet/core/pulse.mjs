import { reward, WINDOW, PERIOD, UNIT } from "./network.mjs";
import { activity } from "./station.mjs";

export function periods(height) {
  function cycle(length) {
    const done = height % length;
    return {
      done,
      length,
      left: length - done,
      at: height + length - done,
      percent: (done / length) * 100,
    };
  }
  return { difficulty: cycle(WINDOW), halving: cycle(PERIOD) };
}
export function forecasts(height, count = 4) {
  return Array.from({ length: count }, (_, index) => {
    const next = height + index + 1;
    return { height: next, away: index + 1, subsidy: reward(next) };
  });
}
export function distribution(rows, limit) {
  const bars = activity(rows, limit).bars;
  const counts = new Map();
  for (const r of bars) counts.set(r.miner, (counts.get(r.miner) ?? 0) + 1);
  let start = 0;
  const items = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  if (items.length > 5)
    items.splice(4, Infinity, [
      null,
      items.slice(4).reduce((n, x) => n + x[1], 0),
    ]);
  return items.map(([address, blocks]) => {
    const share = (100 * blocks) / bars.length;
    const slice = { address, blocks, share, start };
    start += share;
    return slice;
  });
}
// Heights on this plot are protocol milestones, never sampled network history.
export function issuance() {
  let total = 0;
  const points = [{ height: 0, value: 0 }];
  for (let era = 0; era < 33; era++) {
    total += PERIOD * reward(era * PERIOD + 1);
    points.push({ height: (era + 1) * PERIOD, value: total / UNIT });
  }
  return points;
}
export function graphData(rows, mode, limit) {
  if (mode === "supply") return issuance();
  return activity(rows, limit).bars.flatMap((r) => {
    if (mode === "interval" && r.seconds === null) return [];
    return [
      {
        height: r.height,
        value: mode === "interval" ? r.seconds : (r.amount ?? 0) / UNIT,
      },
    ];
  });
}

export async function checkZip(bytes, expected) {
  if (!/^[a-f0-9]{64}$/.test(expected)) return false;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return (
    Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("") === expected
  );
}
