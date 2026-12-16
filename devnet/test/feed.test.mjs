import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import { NETWORK } from "../core/network.mjs";

// Exercise the page's actual request and response path with a module-local
// transport. No outgoing requests, shared caches or browser storage.
function harness(t, replies) {
  const tmp = mkdtempSync(join(tmpdir(), "qbx-feed-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const outfile = join(tmp, "dashboard.cjs");
  buildSync({
    stdin: {
      contents: readFileSync("app/page.jsx", "utf8") +
        "\nlet fetch; export function connect(mock){ fetch = mock; return refreshFeed; }",
      loader: "jsx",
      resolveDir: join(process.cwd(), "app"),
    },
    jsx: "automatic", platform: "node", bundle: true, format: "cjs", outfile,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const calls = [], updates = [], states = [];
  const refresh = createRequire(import.meta.url)(outfile).connect(async (url, opts) => {
    calls.push({url, opts});
    const reply = replies.shift();
    await wait(reply.delay);
    if (reply.drop) throw new TypeError("disconnected");
    return Response.json(reply.body, {status:reply.status ?? 200});
  });
  const state = {
    requestRef: {current:{latest:0}}, cached: {current:null}, dashboard:true,
    update: data => updates.push(data), status: flag => states.push(flag),
  };
  return {calls, updates, states, poll: manual => refresh(state, manual)};
}
function snapshot(height) {
  const rows = Array.from({length:height}, (_, i) =>
    ({height:height-i, hash:(height-i).toString(16).padStart(128,"0")}));
  return { network:NETWORK, tip:rows[0], rows, overview:{transfers:0} };
}

test("slow dashboard reads preserve the last snapshot on disconnect and recover after 503", async t => {
  const first = snapshot(1);
  const {poll, states, calls, updates} = harness(t, [
    {delay:350, body:first}, {delay:20, drop:true},
    {delay:20, status:503, body:{error:"unavailable"}},
    {delay:1200, body:snapshot(2)},
    {delay:5, body:{network:NETWORK, unchanged:true, tip:snapshot(2).tip}},
  ]);
  await poll(true);
  await poll(false);
  await poll(false);
  assert.deepEqual(states,[true,false,false]);
  assert.deepEqual(updates.map(u=>u.tip.height),[1]);
  await poll(true);
  await poll(false);
  assert.deepEqual(states,[true,false,false,true,true]);
  assert.deepEqual(updates.map(u=>u.tip.height),[1,2,2]);
  assert.equal(updates[2].rows, updates[1].rows);
  assert.equal(calls[1].url,"/api/chain?view=live&known="+first.tip.hash);
  assert.equal(calls[3].url,"/api/chain?view=live");
  assert.ok(calls.every(({opts}) => !opts.method && !opts.body && opts.cache==="no-store"));
});

test("late replies cannot replace a newer snapshot or change online status", async t => {
  const {poll, states, updates} = harness(t, [
    {delay:200, body:snapshot(1)}, {delay:150, drop:true},
    {delay:10, body:snapshot(3)},
    {delay:10, body:{network:NETWORK, unchanged:true, tip:snapshot(1).tip}},
  ]);
  await Promise.all([poll(true), poll(true), poll(true)]);
  assert.deepEqual(states,[true]);
  assert.deepEqual(updates.map(u=>u.tip.height),[3]);
  await poll(false);
  assert.deepEqual(states,[true,false]);
  assert.equal(updates.length,1);
});
