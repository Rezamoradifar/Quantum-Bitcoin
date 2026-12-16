/** Run from an unpacked release with no registry or external network access. */
import { spawnSync } from "node:child_process";
function run(...args) {
  const r = spawnSync(process.execPath, args, {
    cwd: import.meta.dirname,
    stdio: "inherit",
  });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status || 1);
}
run("qbx6.mjs", "doctor");
run(
  "--test",
  "--test-concurrency=1",
  "test/core.test.mjs",
  "test/readiness.test.mjs",
  "test/peers.test.mjs",
);
if (process.argv.includes("--full")) {
  run("--test", "--test-concurrency=1", "test/transport.test.mjs", "test/capacity.test.mjs",
    "test/api-spec.test.mjs", "test/network-rules.test.mjs", "test/performance.test.mjs",
    "test/monitor.test.mjs", "test/velocity.test.mjs", "test/portfolio.test.mjs",
    "test/observer.test.mjs", "test/rapid.test.mjs",
    "test/wallet-pay.test.mjs", "test/api.test.mjs", "test/fleet.test.mjs", "test/release-check.test.mjs");
  run("--test", "test/recovery.test.mjs");
  run("--test", "test/snapshot.test.mjs");
  run("bench.mjs");
}
console.log("QBX local checks passed / QBX 本地检查通过");
