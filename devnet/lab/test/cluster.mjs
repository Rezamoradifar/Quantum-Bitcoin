import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { randomInt } from "node:crypto";
import { init, folder } from "../identity.mjs";
import { call } from "../peer.mjs";
import { build, V7 } from "../protocol.mjs";

export const cli = join(
  import.meta.dirname,
  "..",
  V7 ? "qbx7.mjs" : "qbx6.mjs",
);
export function run(...args) {
  return JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      encoding: "utf8",
      timeout: 60000,
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
}
async function ports(n) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const first = randomInt(13000, 31000),
      held = [];
    try {
      for (let i = 0; i < n; i++) {
        const s = createServer();
        s.listen(first + i, "127.0.0.1");
        await once(s, "listening");
        held.push(s);
      }
      return first;
    } catch (e) {
      if (e.code !== "EADDRINUSE") throw e;
    } finally {
      for (const s of held) s.close();
    }
  }
  throw Error("cannot allocate local ports");
}
export async function until(fn, tag, ms = 20000) {
  const end = Date.now() + ms;
  let reason;
  while (Date.now() < end) {
    try {
      const x = await fn();
      if (x) return x;
    } catch (e) {
      reason = e.message;
    }
    await wait(95);
  }
  throw Error(tag + " timed out " + (reason ?? ""));
}
export async function cluster(n = 3, topology = "line") {
  const tmp = mkdtempSync(join(tmpdir(), "qbx-process-")),
    root = join(tmp, "nodes"),
    live = new Map();
  try {
    init(root, n, await ports(n), topology);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  const dir = (i) => folder(root, i);
  const rpc = (i, cmd, opts = {}) => call(dir(i), { cmd, ...opts }, 60000);
  const status = (i) => rpc(i, "status");
  async function start(i, { smallHeap = false } = {}) {
    if (live.has(i)) throw Error("already running");
    const options = smallHeap ? ["--max-old-space-size=64"] : [];
    const p = spawn(process.execPath, [...options, cli, "serve", dir(i)], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    live.set(i, p);
    let log = "";
    p.stderr.on("data", (s) => (log = (log + s).slice(-600)));
    p.stdout.resume();
    const ready = await until(
      async () =>
        p.exitCode !== null ? "exit" : (await status(i)).node === "node" + i,
      "node" + i + " startup",
      60000,
    );
    if (ready === "exit") throw Error("node start failed " + log);
  }
  async function stop(i, signal = "SIGTERM") {
    const p = live.get(i);
    if (!p) return;
    if (p.exitCode === null && p.signalCode === null) {
      const done = once(p, "exit"),
        timer = setTimeout(() => p.kill("SIGKILL"), 3000);
      try {
        p.kill(signal);
        await done;
      } finally {
        clearTimeout(timer);
      }
    }
    live.delete(i);
  }
  async function mine(i, miner) {
    const { parent, txs } = await rpc(i, "template");
    return rpc(i, "publish", { block: build(parent, miner, txs) });
  }
  async function matched(indices, height, ms) {
    return until(
      async () => {
        const states = await Promise.all(indices.map(status));
        return (
          states.every(
            (s) => s.head.height === height && s.head.id === states[0].head.id,
          ) && states
        );
      },
      "convergence at " + height,
      ms,
    );
  }
  async function close() {
    await Promise.all([...live.keys()].map((i) => stop(i)));
    rmSync(tmp, { recursive: true, force: true });
  }
  async function paused(i, fn) {
    const child = live.get(i);
    if (!child?.kill("SIGSTOP")) throw Error("peer unavailable");
    try {
      return await fn();
    } finally {
      child.kill("SIGCONT");
    }
  }
  return { tmp, dir, rpc, status, start, stop, close, mine, matched, paused };
}
