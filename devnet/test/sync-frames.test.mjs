import test from "node:test";
import assert from "node:assert/strict";
import { Peer } from "../lab/peer.mjs";
import { Ledger } from "../lab/ledger.mjs";

test("sync byte counters include miss prefixes and exclude unqueued writes", (t) => {
  const db = new Ledger(":memory:");
  t.after(() => db.close());
  const stats = { syncRequestBytes: 0, syncReplyBytes: 0, probes: 0 };
  const peer = Object.assign(Object.create(Peer.prototype), { db, stats });
  const frames = [];
  const socket = {
    writableLength: 0,
    write(frame) {
      assert.equal(frame.readUInt32BE(), frame.length - 4);
      frames.push(frame);
      // A false return still means the stream accepted the bytes.
      return false;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  const link = { ready: true, anchorProbe: true, socket };
  const anchor = "f".repeat(128);
  peer.requestPage(link, anchor);
  const get = JSON.parse(frames[0].subarray(4));
  assert.deepEqual(get, { kind: "get", loc: [anchor], probe: true });
  assert.equal(stats.syncRequestBytes, frames[0].length);
  assert.equal(stats.syncReplyBytes, 0);
  peer.receive(link, get);
  assert.deepEqual(JSON.parse(frames[1].subarray(4)), { kind: "miss", anchor });
  assert.equal(stats.syncReplyBytes, frames[1].length);

  socket.writableLength = Number.MAX_SAFE_INTEGER;
  peer.receive(link, get);
  assert.equal(socket.destroyed, true);
  peer.requestPage(link, anchor);
  assert.equal(frames.length, 2);
  assert.equal(stats.syncRequestBytes, frames[0].length);
  assert.equal(stats.syncReplyBytes, frames[1].length);
});
