import { parentPort, workerData } from "node:worker_threads";
import { verifyCopy } from "./ledger.mjs";

parentPort.postMessage(verifyCopy(workerData));
