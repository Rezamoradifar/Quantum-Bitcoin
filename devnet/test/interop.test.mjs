import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import {
  address,
  genesis,
  template,
  mine,
  replay,
  UNIT,
  txid,
} from "../core/network.mjs";
import { sign } from "../core/vault.mjs";
const python = (script, x) => {
  const r = spawnSync(
    "python3",
    ["-c", "import json,sys,tempfile,secrets,qbx as q\n" + script],
    { cwd: "node", input: JSON.stringify(x), encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
test("OpenSSL validates a wallet-generated transfer and reproduces its exact tip", async () => {
  const p = ml_dsa87.keygen(),
    a = address(p.publicKey);
  const first = await mine(template(genesis(), a));
  const t = sign(p, "c".repeat(64), UNIT, 0);
  const chain = [first, await mine(template(replay([first]).tip, a, t))];
  const result = python(
    'blocks=json.load(sys.stdin);print(json.dumps([q.validate(blocks)[0],q.txid(blocks[1]["tx"])]))',
    chain,
  );
  assert.deepEqual(result, [replay(chain).tip, txid(t)]);
  p.secretKey.fill(0);
});
test("Browser protocol validates OpenSSL signatures, reward, work and retarget", () => {
  const [chain, tip, id] = python(
    `
with tempfile.TemporaryDirectory() as d:
    p=q.Path(d)/"wallet";pw=secrets.token_urlsafe(22)
    a=q.wallet(p,pw);blocks=[];tip=q.genesis()
    for _ in range(16):
        blocks.append(q.mine(tip,a))
        tip=q.validate(blocks)[0]
    t=q.sign(p,pw,"b"*64,100000000,0)
    blocks.append(q.mine(tip,a,t))
    print(json.dumps([blocks,q.validate(blocks)[0],q.txid(t)]))
`,
    null,
  );
  assert.deepEqual(replay(chain).tip, tip);
  assert.equal(txid(chain.at(-1).tx), id);
});
test("Explorer snapshot -> offline extension -> browser validation", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } =
    await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(tmpdir() + "/qbx-offline-");
  try {
    const a = "b".repeat(64),
      start = await mine(template(genesis(), a));
    writeFileSync(dir + "/chain.json", JSON.stringify([start]));
    const result = spawnSync(
      "python3",
      ["node/qbx.py", "extend", dir + "/chain.json", a, dir + "/next.json"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const extended = JSON.parse(readFileSync(dir + "/next.json", "utf8"));
    assert.equal(extended.length, 2);
    assert.deepEqual(replay(extended).tip, JSON.parse(result.stdout));
    assert.deepEqual(extended[0], start);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
