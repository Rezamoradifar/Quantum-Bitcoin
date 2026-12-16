import { sha3_512 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
// Compute one Core block on the device. The worker is stopped after one result.
self.onmessage = ({ data: w }) => {
  if (
    w.chain !== "QBX-devnet-v7" ||
    !Number.isInteger(w.bits) ||
    w.bits < 10 ||
    w.bits > 16
  )
    return self.postMessage({ error: "proof" });
  const prefix =
    JSON.stringify([
      w.chain,
      "block",
      w.height,
      w.prev,
      w.time,
      w.bits,
      w.miner,
      w.count,
      w.root,
    ]).slice(0, -1) + ",";
  const limit = 2 ** (16 - w.bits),
    start = performance.now();
  for (let nonce = 0; nonce < 10000000; nonce++) {
    const h = sha3_512(utf8ToBytes(prefix + nonce + "]"));
    if (h[0] * 256 + h[1] < limit)
      return self.postMessage({ nonce, hash: bytesToHex(h) });
    if ((nonce & 2047) === 2047) {
      if (performance.now() - start > 80000)
        return self.postMessage({ error: "stale" });
      self.postMessage({ tries: nonce + 1 });
    }
  }
  self.postMessage({ error: "proof" });
};
