/** Drive the extracted Python node using the same browser-side code as the portal. */
import assert from "node:assert/strict";
import { recoverBackup, reviewOffline, signOffline } from "../node/mobile/signer.js";
import { makeDraft } from "../node/mobile/draft.js";
import { inspectSigned, checkedSubmission } from "../core/signed-payment.mjs";
import { createVault, openVault, sign } from "../core/vault.mjs";
import {
  NETWORK,
  UNIT,
  units,
  mine,
  template,
  replay,
} from "../core/network.mjs";
import {
  activity,
  makeRequest,
  parseRequest,
  receipt,
  pageCsv,
} from "../core/station.mjs";
const origin = new URL(process.argv[2]);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const url = new URL("/api/chain", origin);
async function request(query = {}, block) {
  const r = await fetch(url + "?" + new URLSearchParams(query), {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    ...(block
      ? {
          method: "POST",
          headers: {
            "X-QBX-Network": NETWORK,
            "Content-Type": "application/json",
            Origin: origin.origin,
          },
          body: JSON.stringify(block),
        }
      : {}),
  });
  const result = await r.json();
  assert.ok(r.ok, result.error);
  return result;
}
const password = crypto.randomUUID();
const original = await createVault(password);
const restored = JSON.parse(JSON.stringify(original));
const recipient = await createVault(crypto.randomUUID());
const input = parseRequest(makeRequest(recipient.address, "0.00340001"));
const sender = original.address;
const start = await request();
assert.equal(start.network, NETWORK);
assert.equal(start.tip.height, 1);
await request({}, await mine(template(start.tip, sender)));
const account = await request({ account: sender });
assert.equal(account.account.balance, 50 * UNIT);
const key = await openVault(restored, password);
let tx;
try {
  tx = sign(key, input.address, units(input.amount), account.account.nonce);
} finally {
  key.secretKey.fill(0);
}
const file = obj => new Blob([JSON.stringify(obj)]);
const recovered=await recoverBackup(file(restored),password);
const draft=await makeDraft(makeRequest(input.address,input.amount),"");
const plan=await reviewOffline(recovered,file(draft),String(account.account.nonce));
const offline=await signOffline(recovered,password,plan);
for (const name of ["chain","pub","to","amount","nonce"]) assert.equal(offline[name],tx[name]);
const order=await inspectSigned(file(offline),request);
assert.equal(order.from,sender);
assert.equal((await request()).tip.height,account.tip.height);
const fresh=await request({account:sender});
const signed=checkedSubmission(order,fresh.account);
const sent=await request({},await mine(template(fresh.tip,sender,signed)));
assert.equal(sent.txid,order.id);
await assert.rejects(inspectSigned(file(offline),request),/Wrong nonce/);
console.log("PASS - offline backup recovery, signature, explicit online submission and replay rejection");
const result = await request({ q: sent.txid });
const proof = receipt(result.rows[0], result.block, result.tip);
assert.equal(proof.from, sender);
assert.equal(proof.to, recipient.address);
assert.equal(proof.amountQBX, "0.00340001");
assert.equal(proof.rewardQBX, "50");
assert.equal(proof.confirmations, 1);
for (const [q, role, heights] of [
  [sender, "sent", [3]],
  [sender, "mined", [3, 2]],
  [sender, "received", []],
  [recipient.address, "received", [3]],
  [recipient.address, "sent", []],
]) {
  const got = await request({ q, role });
  assert.deepEqual(
    got.rows.map((r) => r.height),
    heights,
  );
  if (q === recipient.address) assert.equal(got.lookup.balance, 340001);
}
const chart = activity((await request({ view: "metrics" })).samples, 16);
assert.equal(chart.volume, proof.amountQBX);
assert.equal(chart.count, 1);
assert.equal(chart.bars.length, 3);
for (const zh of [true, false]) {
  const csv = pageCsv(result.rows, zh);
  assert.ok(
    csv.includes(sent.txid) &&
      csv.includes(proof.amountQBX) &&
      csv.includes(proof.to),
  );
}
const state = replay((await request({ after: "0" })).blocks);
assert.equal(state.tip.hash, sent.hash);
assert.equal(state.accounts.get(sender).balance, 100 * UNIT - 340001);
assert.equal(state.accounts.get(recipient.address).balance, 340001);
console.log(
  "PASS - v5 backup, request, 0.00340001 test QBX transfer, receipt, role filters, chart, EN + zh-CN CSV and full replay",
);

const { overview } = await request({ view: "overview" });
assert.equal(overview.transfers, 1);
assert.equal(overview.latest[0].txid, sent.txid);
assert.equal(overview.transfersDay, 1);
assert.equal(overview.dayVolume, "340001");
const rankings = await request({ view: "leaders" });
assert.equal(rankings.miners[0].address, sender);
assert.equal(rankings.miners[0].blocks, 2);
assert.equal(
  rankings.accounts.find((a) => a.address === sender).balance,
  100 * UNIT - 340001,
);
const stats = async (q) =>
  (await request({ q, kind: "address", summary: "1" })).lookup.stats;
assert.deepEqual(await stats(sender), {
  events: 2,
  earliest: 2,
  latest: 3,
  mined: 2,
  outgoing: 1,
  incoming: 0,
  sent: "340001",
  received: "0",
});
assert.equal((await stats(sent.txid)).events, 0);
assert.equal((await stats(recipient.address)).received, "340001");
assert.equal((await request({ q: sent.txid, kind: "tx" })).block.height, 3);
assert.deepEqual((await request({ q: sender, kind: "tx" })).rows, []);
console.log(
  "PASS - extracted node explorer overview, miner rankings, address totals, explicit transaction and address searches",
);

const earlier = await request({
  q: sender,
  kind: "address",
  summary: "1",
  before: "3",
});
assert.deepEqual(
  earlier.rows.map((r) => r.height),
  [2],
);
assert.deepEqual(earlier.lookup.stats, await stats(sender));
const firstPage = await request({ view: "overview", before: "3" });
assert.equal(firstPage.overview.dayVolume, overview.dayVolume);
assert.deepEqual(
  firstPage.rows.map((r) => r.height),
  [2, 1],
);
