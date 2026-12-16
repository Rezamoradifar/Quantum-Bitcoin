#!/usr/bin/env node
/** Query one Core 0.7 portfolio page through its local control channel. */
import { existsSync } from "node:fs";
import { setEnvironmentData } from "node:worker_threads";

if (import.meta.main) {
  const [, , dir, input, cursor = null] = process.argv;
  try {
    if (!existsSync(new URL("./qbx7.mjs", import.meta.url)))
      throw Error("Core 0.7 required / 需要核心版 0.7");
    if (!dir || !input || process.argv.length > 5)
      throw Error("Usage / 用法: node portfolio.mjs NODE_DIR ADDRESS [CURSOR]");
    setEnvironmentData("qbx-devnet", 7);
    const { readAddress } = await import("./protocol.mjs");
    const { call } = await import("./peer.mjs");
    const address = readAddress(input);
    console.log(JSON.stringify(await call(dir, { cmd: "portfolio", address, cursor }), null, 2));
  } catch (e) {
    console.error("Portfolio unavailable / 无法读取资产", e.message);
    process.exitCode = 1;
  }
}
