#!/usr/bin/env node
// Opt in before loading protocol, including the backup worker. No global
// shell flags and no changes to the qbx6 entry point or its genesis.
import { setEnvironmentData } from "node:worker_threads";
setEnvironmentData("qbx-devnet", 7);
await import("./qbx6.mjs");
