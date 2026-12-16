import { Revert } from "./vm.mjs";
import tls from "node:tls";
import { Worker } from "node:worker_threads";

import { readFileSync, writeFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { openNodeLedger, PAGE } from "./ledger.mjs";
import {
  CHAIN,
  V7,
  VERSION,
  GENESIS,
  check,
  hex,
  nat,
  clock,
  better,
  MAX_POOL,
  MAX_TX,
  txid,
  addr,
  encode,
} from "./protocol.mjs";
import { loadConfig, transportOK } from "./identity.mjs";

const FRAME = 1024 * 1024,
  MAX_LINKS = 32,
  ALTERNATE_MS = 750;
// The generated seed chain goes from node N to node N-1. Keep that same
// numeric ordering for discovered links, including node10 through node16.
// Simultaneous dials can otherwise tear down a second TLS handshake in flight.
const ownsDial = (local, remote) => Number(local.slice(4)) > Number(remote.slice(4));
const brief = (h) => ({ id: h.id, height: h.height, work: h.work });
const validHead = (h) => h && hex(h.id, 128) && nat(h.height) && nat(h.work);
const controlPath = (dir) => join(resolve(dir), "control.json");
function send(socket, msg, stats) {
  if (socket.destroyed) return;
  const payload = encode(msg);
  if (payload.length > FRAME || socket.writableLength > FRAME * 3) {
    socket.destroy();
    return;
  }
  const pre = Buffer.alloc(4);
  pre.writeUInt32BE(payload.length);
  socket.write(Buffer.concat([pre, payload]));
  // Count complete sync frames queued to TLS, including the length prefix.
  if (stats) {
    const field = msg.kind === "get" ? "syncRequestBytes" : "syncReplyBytes";
    stats[field] = (stats[field] ?? 0) + pre.length + payload.length;
  }
}
// A page can span dozens of TLS records. Keep one payload per stream and
// never copy previously received bytes when the next fragment arrives.
export function listenFrames(socket, callback, fail, partial) {
  const prefix = Buffer.alloc(4);
  let prefixUsed = 0,
    length = 0,
    body = null,
    used = 0,
    start = Date.now(),
    messages = 0,
    traffic = 0;
  socket.on("data", (chunk) => {
    try {
      if (Date.now() - start > 1000) {
        messages = 0;
        traffic = 0;
        start = Date.now();
      }
      traffic += chunk.length;
      check(traffic < 16 * FRAME, "wire rate");
      let offset = 0;
      while (offset < chunk.length) {
        if (prefixUsed < 4) {
          const n = chunk.copy(
            prefix,
            prefixUsed,
            offset,
            offset + 4 - prefixUsed,
          );
          prefixUsed += n;
          offset += n;
          if (prefixUsed < 4) return;
          length = prefix.readUInt32BE();
          check(length > 0 && length <= FRAME, "frame length");
          if (offset === chunk.length) return;
        }
        let frame;
        if (used === 0 && chunk.length - offset >= length) {
          frame = chunk.subarray(offset, offset + length);
          offset += length;
        } else {
          body ??= Buffer.allocUnsafe(length);
          const n = chunk.copy(body, used, offset, offset + length - used);
          used += n;
          offset += n;
          if (used < length) return;
          frame = body;
        }
        prefixUsed = length = used = 0;
        body = null;
        check(++messages <= 256, "message rate");
        const msg = JSON.parse(frame.toString("utf8"));
        check(
          msg && typeof msg === "object" && !Array.isArray(msg),
          "frame object",
        );
        callback(msg);
        if (socket.destroyed) return;
      }
    } catch (e) {
      prefixUsed = used = 0;
      body = null;
      fail(e);
      socket.destroy();
    }
  });
  socket.once("close", () => {
    body = null;
    if (prefixUsed) partial?.(prefixUsed + used);
  });
}
function bind(server, ...args) {
  return new Promise((ok, no) => {
    const error = (e) => no(e);
    server.once("error", error);
    server.listen(...args, () => {
      server.off("error", error);
      ok();
    });
  });
}
export class Peer {
  constructor(dir) {
    this.dir = resolve(dir);
    this.cfg = loadConfig(this.dir);
    this.id = this.cfg.id;
    this.db = openNodeLedger(this.dir);
    this.started = clock();
    this.stopFlag = false;
    this.backupWorker = null;
    this.links = new Map();
    this.dials = new Map();
    this.connecting = new Set();
    this.sockets = new Set();
    this.stats = {
      connections: 0,
      reconnects: 0,
      pages: 0,
      stagedPairs: 0,
      pageTimeouts: 0,
      partialFrames: 0,
      partialBytes: 0,
      refinements: 0,
      probes: 0,
      syncRequestBytes: 0,
      syncReplyBytes: 0,
      probeMisses: 0,
      branchResumes: 0,
      branchFallbacks: 0,
      received: 0,
      reorgs: 0,
      detached: 0,
      relayed: 0,
      inventoryBatches: 0,
      inventoryMerged: 0,
      inventoryRetries: 0,
      inventoryTimeouts: 0,
      inventoryExhausted: 0,
      nonceGaps: 0,
      contractRetries: 0,
      contractExhausted: 0,
      discovered: 0,
      errors: 0,
      conflicts: 0,
    };
    this.seen = new Set();
    this.wanted = new Set(this.cfg.seeds);
    this.lastError = null;
    this.socketPath = controlPath(dir);
  }
  resources() {
    // Includes SQLite's open WAL and shared memory files, measured at sampling time.
    let bytes = 0;
    for (const suffix of ["", "-wal", "-shm"]) {
      bytes +=
        statSync(join(this.dir, "ledger.sqlite" + suffix), {
          throwIfNoEntry: false,
        })?.size ?? 0;
    }
    return {
      rss: process.memoryUsage.rss(),
      peakKiB: process.resourceUsage().maxRSS,
      ledgerBytes: bytes,
    };
  }
  summary() {
    return {
      network: CHAIN,
      version: VERSION,
      transport: this.cfg.transport,
      node: this.id,
      uptime: clock() - this.started,
      head: this.db.head,
      pending: this.db.pendingCount(),
      peers: [...this.links.values()]
        .filter((x) => x.ready)
        .map((x) => ({
          id: x.name,
          direction: x.out ? "out" : "in",
          height: x.remote?.height,
          hash: x.remote?.id,
          tls: x.socket.getProtocol(),
          auth: x.auth,
          group: x.group,
          lastSeen: x.last,
        })),
      wanted: [...this.wanted].sort(),
      stats: this.stats,
      lastError: this.lastError,
    };
  }
  fault(reason) {
    this.stats.errors++;
    this.lastError = String(reason.message ?? reason).slice(0, 120);
  }
  async start() {
    const cfg = this.cfg,
      endpoint = cfg.peers[this.id];
    this.server = tls.createServer(
      { ...cfg.tls, requestCert: true, handshakeTimeout: 5000 },
      (sock) => this.attach(sock, null),
    );
    this.server.maxConnections = MAX_LINKS;
    this.server.on("tlsClientError", (e) => this.fault(e));
    this.server.on("error", (e) => this.fault(e));
    this.rpc = tls.createServer(
      { ...cfg.tls, requestCert: true, handshakeTimeout: 4000 },
      (sock) => {
        if (
          !transportOK(sock, cfg, false) ||
          sock.getPeerCertificate()?.fingerprint256 !== endpoint.pin
        ) {
          sock.destroy();
          return;
        }
        this.local(sock);
      },
    );
    this.rpc.maxConnections = 12;
    this.rpc.on("error", (e) => this.fault(e));
    try {
      await bind(this.server, endpoint.port, endpoint.host);
      await bind(this.rpc, 0, "127.0.0.1");
      writeFileSync(
        this.socketPath,
        JSON.stringify({ port: this.rpc.address().port }),
        { mode: 0o600 },
      );
      this.timer = setInterval(() => this.tick(), 250);
      this.tick();
      return this;
    } catch (e) {
      this.stop();
      throw e;
    }
  }
  stop() {
    if (this.stopFlag) return;
    this.stopFlag = true;
    this.backupWorker?.terminate();
    clearInterval(this.timer);
    clearTimeout(this.inventoryTimer);
    for (const sock of this.sockets) sock.destroy();
    this.rpc?.close();
    this.server?.close();
    this.db.close();
  }
  track(sock) {
    this.sockets.add(sock);
    sock.on("close", () => this.sockets.delete(sock));
    sock.on("error", () => {});
    sock.setNoDelay(true);
  }
  tick() {
    const now = Date.now();
    for (const name of this.wanted) {
      if (this.links.has(name) || this.connecting.has(name)) continue;
      const back = this.dials.get(name);
      if (!back || now >= back.at) this.dial(name);
    }
    for (const link of this.links.values()) {
      if (!link.ready) continue;
      if (link.socket.destroyed) continue;
      // Do not overlap requests. A late reply on the old connection cannot
      // satisfy an unrelated request after reconnect.
      if (link.wanting && performance.now() - link.wantAt >= 10000) {
        this.stats.inventoryTimeouts++;
        link.socket.destroy();
        continue;
      }
      if (
        !link.wanting &&
        (link.recheckAt <= performance.now() ||
          (link.retry.size &&
            [...link.retry.values()].some((r) => r.at <= performance.now())))
      )
        this.askPool(link);
      if (now - link.sent >= 1500) this.announce(link);
      if (link.request && now - link.request.at > 10000) {
        this.stats.pageTimeouts++;
        link.socket.destroy();
      }
    }
  }
  dial(name) {
    const endpoint = this.cfg.peers[name];
    this.connecting.add(name);
    const sock = tls.connect({
      ...this.cfg.tls,
      host: endpoint.host,
      port: endpoint.port,
      servername: name,
      checkServerIdentity: (n, cert) =>
        cert.fingerprint256 === endpoint.pin
          ? undefined
          : Error("roster mismatch"),
    });
    this.track(sock);
    sock.setTimeout(5000, () => sock.destroy());
    sock.once("secureConnect", () => this.attach(sock, name));
    sock.on("close", () => {
      this.connecting.delete(name);
      const attempts = Math.min(5, (this.dials.get(name)?.attempts ?? 0) + 1);
      this.dials.set(name, {
        attempts,
        at:
          Date.now() +
          Math.min(6000, 200 * 2 ** attempts) +
          Math.floor(Math.random() * 130),
      });
    });
  }
  attach(sock, expected) {
    if (!expected) this.track(sock);
    const pin = sock.getPeerCertificate()?.fingerprint256;
    const name = Object.keys(this.cfg.peers).find(
      (n) => this.cfg.peers[n].pin === pin,
    );
    if (
      this.stopFlag ||
      !transportOK(sock, this.cfg, !!expected) ||
      !name ||
      name === this.id ||
      (expected && name !== expected)
    ) {
      sock.destroy();
      return;
    }
    const link = {
      name,
      socket: sock,
      out: !!expected,
      auth: sock.getPeerX509Certificate()?.publicKey.asymmetricKeyType,
      group: expected ? sock.getEphemeralKeyInfo()?.name ?? null : null,
      ready: false,
      sent: 0,
      last: clock(),
      remote: null,
      request: null,
      wanting: null,
      wantAt: 0,
      recheckAt: Infinity,
      retry: new Map(),
      gaps: new Map(),
      deferred: new Map(),
      exhausted: new Set(),
      bad: new Set(),
    };
    const existing = this.links.get(name);
    if (existing) {
      const preferOut = ownsDial(this.id, name);
      if (existing.out === preferOut || link.out !== preferOut) {
        sock.destroy();
        return;
      }
      existing.socket.destroy();
    }
    this.links.set(name, link);
    sock.on("close", () => {
      if (this.links.get(name) === link) this.links.delete(name);
    });
    sock.setTimeout(6000, () => sock.destroy());
    listenFrames(
      sock,
      (m) => this.receive(link, m),
      (e) => this.fault(e),
      (bytes) => {
        this.stats.partialFrames++;
        this.stats.partialBytes += bytes;
      },
    );
    send(sock, {
      kind: "hello",
      anchorProbe: true,
      chain: CHAIN,
      genesis: GENESIS.id,
      version: VERSION,
      name: this.id,
      time: clock(),
    });
  }
  announce(link, pool) {
    if (!link.ready) return;
    link.sent = Date.now();
    const neighbors = [...this.links.values()]
      .filter((p) => p.ready)
      .map((p) => p.name);
    send(link.socket, {
      kind: "state",
      head: brief(this.db.head),
      pool: pool ?? this.db.inventory(),
      neighbors,
    });
  }
  // Bound the delay from the first payment. New payments do not reset it.
  scheduleInventory() {
    if (this.inventoryTimer) {
      this.stats.inventoryMerged++;
      return;
    }
    this.inventoryTimer = setTimeout(() => {
      this.stats.inventoryBatches++;
      this.broadcast();
      // A predecessor may have arrived over another connection or locally.
      // Recheck at most once per announcement batch, without waiting for
      // the original sender to repeat its inventory.
      for (const link of this.links.values())
        if (
          link.ready &&
          !link.socket.destroyed &&
          (link.gaps.size || link.deferred.size)
        )
          this.askPool(link);
    }, 40);
  }
  broadcast() {
    // A changed tip takes priority and already includes the current pool.
    clearTimeout(this.inventoryTimer);
    this.inventoryTimer = null;
    if (!this.links.size) return;
    const pool = this.db.inventory();
    for (const link of this.links.values()) this.announce(link, pool);
  }
  requestPage(link, start, fallback = false) {
    // A continuation starts at a block just supplied by this connection.
    // Negotiate before omitting the fallback hashes. Never probe a reconnect.
    if (link.anchorProbe && start !== undefined && !fallback) {
      const loc = [start];
      link.request = { loc, probe: true, at: Date.now() };
      this.stats.probes++;
      send(link.socket, { kind: "get", loc, probe: true }, this.stats);
      return;
    }
    const hint =
      start === undefined ? this.db.branchHint(link.name) : undefined;
    // A branch can change between pages on an open connection. Sample only
    // a saved side tip for this peer. Live-tip downloads retain the fast path.
    // Keep the reconnect counters limited to the first request as before.
    const side =
      start !== undefined &&
      start !== this.db.head.id &&
      this.db.branchHint(link.name) === start;
    const loc =
      hint || side
        ? this.db.resumeLocator(hint ?? start)
        : this.db.locator(start);
    link.request = {
      loc,
      hint,
      initial: start === undefined && !hint,
      at: Date.now(),
    };
    send(link.socket, { kind: "get", loc }, this.stats);
  }
  accepted(result) {
    if (result.adopted) {
      this.stats.detached += result.detached;
      if (result.detached) this.stats.reorgs++;
    }
  }
  // Only share waits derived from local execution. Transport failures and
  // missing responses belong to one link and must not silence an alternate.
  shareWait(id, wait) {
    for (const peer of this.links.values()) {
      if (peer.remote?.id !== this.db.head.id || !peer.inventory?.includes(id))
        continue;
      peer.retry.delete(id);
      if (wait) {
        if (!peer.bad.has(id)) peer.deferred.set(id, wait);
      } else {
        peer.deferred.delete(id);
        peer.bad.add(id);
        peer.exhausted.add(id);
      }
    }
  }
  askPool(link) {
    if (
      link.request ||
      link.wanting ||
      link.remote?.id !== this.db.head.id ||
      !link.inventory
    )
      return;
    const ids = [],
      now = performance.now();
    // Give each in-flight body a short head start. Skip only that ID so
    // other transfers and prerequisites can still use the same connection.
    const busy = V7 && this.links.size > 1 ? new Map() : null;
    link.recheckAt = Infinity;
    if (busy) {
      for (const other of this.links.values()) {
        if (
          !other.wanting ||
          other.socket.destroyed ||
          other.remote?.id !== this.db.head.id
        )
          continue;
        const until = other.wantAt + ALTERNATE_MS;
        if (until <= now) continue;
        for (const id of other.wanting) busy.set(id, until);
      }
    }
    for (const id of link.inventory) {
      if (link.bad.has(id)) continue;
      if (this.db.hasTx(id)) {
        link.retry.delete(id);
        link.gaps.delete(id);
        link.deferred.delete(id);
        continue;
      }
      const gap = link.gaps.get(id);
      if (gap) {
        // A missing predecessor may arrive on a different link. Do not fetch
        // this body again until the sender's pending sequence has caught up.
        const next = this.db.account(gap.sender).next;
        if (next < gap.nonce) continue;
        link.gaps.delete(id);
        if (next > gap.nonce) {
          link.bad.add(id);
          continue;
        }
      }
      // State announcements alone cannot wake a reverted action. Watch
      // only the contract keys it actually read, without caching its body.
      const wait = link.deferred.get(id);
      if (wait && this.db.contractRevision(wait.keys) === wait.revision)
        continue;
      if (busy?.has(id)) {
        link.recheckAt = Math.min(link.recheckAt, busy.get(id));
        continue;
      }
      const delayed = link.retry.get(id);
      if (delayed && delayed.at > now) continue;
      if (delayed) this.stats.inventoryRetries++;
      else if (wait) this.stats.contractRetries++;
      ids.push(id);
      if (ids.length === MAX_TX) break;
    }
    if (!ids.length) return;
    link.wantAt = now;
    link.wanting = new Set(ids);
    send(link.socket, { kind: "want", ids });
  }
  receive(link, m) {
    const s = link.socket;
    link.last = clock();
    if (!link.ready) {
      check(
        m.kind === "hello" &&
          m.chain === CHAIN &&
          m.genesis === GENESIS.id &&
          m.version === VERSION &&
          m.name === link.name &&
          nat(m.time) &&
          Math.abs(clock() - m.time) <= 120,
        "peer handshake",
      );
      link.anchorProbe = m.anchorProbe === true;
      link.ready = true;
      this.dials.delete(link.name);
      this.stats.connections++;
      if (this.seen.has(link.name)) this.stats.reconnects++;
      this.seen.add(link.name);
      this.announce(link);
      return;
    }
    if (m.kind === "state") {
      check(
        validHead(m.head) &&
          Array.isArray(m.neighbors) &&
          m.neighbors.length <= 16 &&
          Array.isArray(m.pool) &&
          m.pool.length <= MAX_POOL &&
          m.pool.every((id) => hex(id, 64)),
        "state",
      );
      link.remote = m.head;
      if (this.cfg.discover)
        for (const peer of m.neighbors) {
          if (
            typeof peer === "string" &&
            Object.hasOwn(this.cfg.peers, peer) &&
            ownsDial(this.id, peer) &&
            peer !== link.name &&
            !this.wanted.has(peer)
          ) {
            this.wanted.add(peer);
            this.stats.discovered++;
          }
        }
      if (
        !link.request &&
        better(m.head, this.db.head) &&
        !this.db.meta(m.head.id)
      )
        this.requestPage(link);
      const live = new Set(m.pool);
      for (const pending of [
        link.retry,
        link.gaps,
        link.deferred,
        link.exhausted,
        link.bad,
      ])
        for (const id of pending.keys()) if (!live.has(id)) pending.delete(id);
      // Keep at most one record per advertised ID on each link. A new
      // source inherits the current wait while another still carries it.
      if (V7 && m.head.id === this.db.head.id && live.size) {
        for (const other of this.links.values()) {
          if (
            other === link ||
            other.socket.destroyed ||
            other.remote?.id !== m.head.id
          )
            continue;
          for (const [id, wait] of other.deferred)
            if (live.has(id) && !link.bad.has(id)) {
              if (link.deferred.get(id) !== wait) link.retry.delete(id);
              link.deferred.set(id, wait);
            }
          for (const id of other.exhausted)
            if (live.has(id)) {
              link.deferred.delete(id);
              link.retry.delete(id);
              link.bad.add(id);
              link.exhausted.add(id);
            }
        }
      }
      link.inventory = [...live];
      this.askPool(link);
      return;
    }
    if (m.kind === "want") {
      check(
        Array.isArray(m.ids) &&
          m.ids.length <= MAX_TX &&
          m.ids.every((id) => hex(id, 64)),
        "inventory",
      );
      send(s, {
        kind: "tx",
        items: m.ids.map((id) => this.db.pending(id)).filter(Boolean),
      });
      return;
    }
    if (m.kind === "tx") {
      const expected = link.wanting;
      check(
        expected && Array.isArray(m.items) && m.items.length <= MAX_TX,
        "tx batch",
      );
      link.wanting = null;
      let changed = false;
      const announced = new Set(link.inventory);
      for (const tx of m.items) {
        const id = txid(tx);
        check(expected.delete(id), "unrequested transfer");
        link.retry.delete(id);
        const previous = link.deferred.get(id);
        link.deferred.delete(id);
        try {
          if (this.db.submit(tx).added) {
            this.stats.relayed++;
            changed = true;
          }
        } catch (e) {
          if (
            !(e instanceof Revert) &&
            !["pending nonce", "pending balance", "pool full"].includes(
              e.message,
            )
          )
            throw e;
          this.stats.conflicts++;
          if (!announced.has(id)) continue;
          if (
            e.message === "pending nonce" &&
            tx.nonce > this.db.account(addr(tx.pub)).next
          ) {
            link.gaps.set(id, { sender: addr(tx.pub), nonce: tx.nonce });
            this.stats.nonceGaps++;
          } else if (e instanceof Revert && e.contractReads) {
            // A slow source may answer after the alternate. Count a
            // reverted execution only once for this contract revision.
            if (link.exhausted.has(id)) continue;
            const unchanged =
              previous &&
              this.db.contractRevision(previous.keys) === previous.revision;
            const retries = previous
              ? previous.retries + Number(!unchanged)
              : 0;
            if (retries >= 3) {
              this.shareWait(id, null);
              this.stats.contractExhausted++;
            } else {
              const keys = e.contractReads;
              this.shareWait(id, {
                keys,
                revision: this.db.contractRevision(keys),
                retries,
              });
            }
          } else link.bad.add(id);
        }
      }
      // Peers can answer a request with only some of the advertised transactions.
      // Keep at most one retry record per advertised ID, with three delayed retries.
      for (const id of expected) {
        const wait = link.deferred.get(id);
        if (
          !announced.has(id) ||
          link.bad.has(id) ||
          (wait && this.db.contractRevision(wait.keys) === wait.revision) ||
          this.db.hasTx(id)
        ) {
          link.retry.delete(id);
          continue;
        }
        const attempts = (link.retry.get(id)?.attempts ?? 0) + 1;
        if (attempts > 3) {
          link.bad.add(id);
          link.retry.delete(id);
          link.deferred.delete(id);
          this.stats.inventoryExhausted++;
        } else
          link.retry.set(id, {
            attempts,
            at: performance.now() + 500 * 2 ** (attempts - 1),
          });
      }
      link.inventory = link.inventory.filter((id) => !this.db.hasTx(id));
      if (changed) this.scheduleInventory();
      this.askPool(link);
      return;
    }
    if (m.kind === "get") {
      const probe = m.probe === true;
      if (probe)
        check(
          link.anchorProbe && Array.isArray(m.loc) && m.loc.length === 1,
          "unexpected probe",
        );
      const page = this.db.page(m.loc, probe);
      if (!page) send(s, { kind: "miss", anchor: m.loc[0] }, this.stats);
      else
        send(
          s,
          { kind: "page", ...page, head: brief(this.db.head) },
          this.stats,
        );
      return;
    }
    if (m.kind === "miss") {
      // Only a matching outstanding probe may trigger one full lookup.
      // No page has been received, so leave the ledger and saved hint intact.
      check(
        link.request?.probe && m.anchor === link.request.loc[0],
        "unexpected miss",
      );
      this.stats.probeMisses++;
      this.requestPage(link, m.anchor, true);
      return;
    }
    if (m.kind === "page") {
      const pending = link.request;
      link.request = null;
      check(
        pending &&
          pending.loc.includes(m.base) &&
          validHead(m.head) &&
          Array.isArray(m.blocks) &&
          m.blocks.length <= PAGE,
        "unexpected page",
      );
      this.stats.pages++;
      let anchor = m.base,
        changed = false;
      if (m.blocks.length)
        check(m.blocks[0]?.prev === anchor, "page continuity");
      const staged = this.db.stageSidePage(m.blocks);
      if (staged) {
        anchor = staged;
        this.stats.stagedPairs++;
        this.stats.received += m.blocks.length;
      } else {
        for (const b of m.blocks) {
          check(b.prev === anchor, "page continuity");
          const r = this.db.accept(b);
          anchor = r.id;
          this.accepted(r);
          changed ||= r.adopted;
          if (!r.known) this.stats.received++;
        }
      }
      if (pending.hint) {
        if (m.base === pending.hint) this.stats.branchResumes++;
        else this.stats.branchFallbacks++;
      }
      if (m.blocks.length) this.db.rememberPage(link.name, anchor);
      if (changed) {
        for (const l of this.links.values()) {
          l.bad.clear();
          l.retry.clear();
          l.gaps.clear();
          l.deferred.clear();
          l.exhausted.clear();
          l.recheckAt = Infinity;
        }
        this.broadcast();
      }
      if (
        anchor !== m.head.id &&
        better(m.head, this.db.head) &&
        !this.db.meta(m.head.id)
      ) {
        check(
          m.blocks.length > 0 && this.db.meta(anchor).height < m.head.height,
          "page progress",
        );
        // A page may trigger both a state update and a new request. Pace
        // small pages by message count and large pages by encoded bytes.
        const bytes = encode(m.blocks).length;
        const delay = Math.max(12, Math.ceil(bytes / (11 * 1024)));
        const refineBase =
          (pending.initial || pending.window) &&
          !changed &&
          m.blocks.length === PAGE
            ? m.base
            : null;
        link.request = { at: Date.now(), loc: [] };
        setTimeout(() => {
          if (this.stopFlag || s.destroyed) return;
          // If the source switched chains during the lookup, its next
          // matching page may land outside the sampled interval. Permit
          // one correction only, using the original live bounds.
          let search = pending.loc;
          let window;
          if (refineBase && pending.initial) {
            window = {
              tip: search[0],
              tail: search.slice(search.indexOf(refineBase)),
            };
          } else if (refineBase && pending.window) {
            const { tip, tail } = pending.window;
            if (refineBase === search[0]) search = [tip, refineBase, ...tail];
            else if (tail.includes(refineBase)) search = tail;
            else search = null;
          }
          const loc =
            refineBase && search
              ? this.db.refineLocator(
                  search,
                  refineBase,
                  anchor,
                  Boolean(pending.window),
                )
              : null;
          if (!loc) return this.requestPage(link, anchor);
          this.stats.refinements++;
          link.request = { loc, window, at: Date.now() };
          send(s, { kind: "get", loc }, this.stats);
        }, delay);
      }
      // A peer may have sent its only inventory while we were behind.
      // askPool requires the same tip and no in-flight page or payment batch.
      if (changed) {
        for (const other of this.links.values())
          if (other.ready && !other.socket.destroyed) this.askPool(other);
      } else this.askPool(link);
      return;
    }
    throw Error("protocol");
  }
  local(sock) {
    this.track(sock);
    sock.setTimeout(8000, () => sock.destroy());
    let used = false;
    listenFrames(
      sock,
      (m) => {
        if (used) throw Error("one local request");
        used = true;
        this.#respondLocal(sock, m);
      },
      (e) => this.fault(e),
    );
  }
  async #respondLocal(sock, m) {
    try {
      if (m.cmd === "backup") sock.setTimeout(120000);
      const value = await this.command(m);
      send(sock, { ok: true, value });
    } catch (e) {
      send(sock, { ok: false, error: String(e.message ?? e).slice(0, 180) });
    } finally {
      sock.end();
    }
  }
  async backup() {
    check(
      !this.stopFlag && !this.backupWorker,
      "Backup unavailable or already running / 备份不可用或正在进行",
    );
    const name = "backup-" + this.db.head.height + "-" + Date.now() + ".sqlite";
    const { stage, expected } = this.db.captureBackup(join(this.dir, name));
    try {
      // Only the staged copy is opened by the worker. The peer owns the
      // live database and is the only process allowed to publish the file.
      const worker = new Worker(
        new URL("./snapshot-worker.mjs", import.meta.url),
        {
          workerData: expected,
          execArgv: [],
        },
      );
      this.backupWorker = worker;
      const verified = await new Promise((resolve, reject) => {
        let result, failure;
        worker.once("message", (m) => (result = m));
        worker.once("error", (e) => (failure = e));
        worker.once("exit", (code) => {
          if (failure) reject(failure);
          else if (code !== 0 || !result)
            reject(Error("Backup verification stopped / 备份验证已停止"));
          else resolve(result);
        });
      });
      check(
        !this.stopFlag &&
          verified.height === expected.head.height &&
          verified.hash === expected.head.id &&
          hex(verified.sha256, 64),
        "Backup verification incomplete / 备份验证未完成",
      );
      stage.publish();
      return { ...verified, name };
    } finally {
      this.backupWorker = null;
      stage.discard();
    }
  }
  command(m) {
    switch (m.cmd) {
      case "backup-space":
        return {
          ...this.db.backupSpace(this.dir),
          verifying: !!this.backupWorker,
        };
      case "status":
        return { ...this.summary(), resources: this.resources() };
      case "inspect": {
        // This synchronous local command samples head, pool and history
        // without yielding to another commit in the node's event loop.
        const state = this.summary();
        return {
          ...state,
          resources: this.resources(),
          ids: this.db.inventory(),
          blocks: m.history === true ? this.db.recentHeaders() : [],
        };
      }
      case "state":
        return this.db.contractState(m.prefix, m.after);
      case "portfolio":
        return this.db.portfolio(m.address, m.cursor);
      case "balance":
        return this.db.account(m.address);
      case "receipt":
        return this.db.receipt(m.id);
      case "pool":
        return this.db.inventory();
      case "template":
        return this.db.template();
      case "checkpoint": {
        const height = m.height === undefined ? this.db.head.height : m.height;
        const hash =
          nat(height) && height <= this.db.head.height && this.db.at(height);
        check(
          hex(hash, 128),
          "Checkpoint height unavailable / 检查点高度不可用",
        );
        return { format: "QBX-checkpoint-1", network: CHAIN, height, hash };
      }
      case "export-page":
        return this.db.exportPage(m.after, m.height, m.hash);
      case "block": {
        const id = this.db.at(m.height);
        check(id && m.height > 0, "height unavailable");
        return this.db.row(id).body;
      }
      case "submit": {
        const r = this.db.submit(m.tx);
        if (r.added) this.scheduleInventory();
        return r;
      }
      case "publish": {
        check(m.block.prev === this.db.head.id, "tip changed");
        const r = this.db.accept(m.block);
        this.accepted(r);
        for (const l of this.links.values()) {
          l.bad.clear();
          l.retry.clear();
          l.gaps.clear();
          l.deferred.clear();
          l.exhausted.clear();
          l.recheckAt = Infinity;
        }
        this.broadcast();
        return r;
      }
      case "audit":
        return this.db.audit();
      case "backup":
        return this.backup();
      default:
        throw Error("invalid command");
    }
  }
}
export async function call(dir, command, ms = 12000) {
  const cfg = loadConfig(dir);
  const { port } = JSON.parse(readFileSync(controlPath(dir), "utf8"));
  check(nat(port) && port > 0 && port <= 65535, "local port");
  const sock = tls.connect({
    ...cfg.tls,
    port,
    host: "127.0.0.1",
    servername: cfg.id,
    checkServerIdentity: (n, cert) =>
      cert.fingerprint256 === cfg.peers[cfg.id].pin
        ? undefined
        : Error("local identity"),
  });
  const promise = new Promise((ok, no) => {
    sock.setTimeout(ms, () => sock.destroy(Error("control timeout")));
    sock.on("error", no);
    sock.once("close", () => no(Error("control disconnected")));
    listenFrames(sock, (r) => (r.ok ? ok(r.value) : no(Error(r.error))), no);
    sock.once("secureConnect", () => {
      if (!transportOK(sock, cfg, true)) return sock.destroy(Error("local transport profile mismatch"));
      send(sock, command);
    });
  });
  try {
    return await promise;
  } finally {
    sock.destroy();
  }
}
