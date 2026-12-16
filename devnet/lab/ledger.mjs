import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  fsyncSync,
  linkSync,
  lstatSync,
  readdirSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  statfsSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import {
  V7,
  checkedAddress,
  sha,
  cost,
  actionDelta,
  GENESIS,
  CHAIN,
  MAX_BLOCK,
  MAX_POOL,
  MAX_TX,
  header,
  transition,
  check,
  hex,
  nat,
  empty,
  addr,
  QueueVerifier,
  verifyTx,
  txid,
  better,
} from "./protocol.mjs";
import { Revert } from "./vm.mjs";
const J = JSON.stringify,
  parse = JSON.parse;
export const PAGE = 2;
// Reserve 64 KiB of the 1 MiB frame for its wrapper. Keep two-block sync
// on short histories, but never send two full capacity blocks together.
const PAGE_BYTES = 960 * 1024;
function readPage(rows, exporting = false) {
  const blocks = [];
  let bytes = 0;
  for (const { body } of rows) {
    const size = Buffer.byteLength(body);
    check(size <= MAX_BLOCK, "block limit");
    if (bytes + size > PAGE_BYTES) break;
    blocks.push(parse(body));
    bytes += size;
    // Keep the original standard export cut-off, including newlines.
    if (exporting && bytes + blocks.length >= MAX_BLOCK) break;
  }
  return blocks;
}
const safe = (h) => {
  check(nat(h), "invalid height");
  return h;
};
// Derived only from the current contract rows. SQLite updates the index in
// the same transaction on apply, rollback and branch changes. Token offers
// hold units outside balances. A listed NFT stays on its owner's NFT row.
const holdingsOwner = `CASE substr(k, 1, instr(k, ':') - 1)
  WHEN '@units' THEN substr(k, -64)
  WHEN '@nft' THEN json_extract(body, '$.data.owner')
  WHEN '@offer' THEN CASE WHEN json_extract(body, '$.data.kind')='QBX-20'
    THEN json_extract(body, '$.data.seller') END
  WHEN '@asset' THEN CASE WHEN json_extract(body, '$.data.kind')='QBX-VM1'
    THEN json_extract(body, '$.data.issuer') END
END`;
const holdingsLimit = 24;
function pageCursor(address, hash, key) {
  // Public checksum for accidental mixing, never an authorization token.
  const sum = sha(Buffer.from(J([CHAIN, address, hash, key])));
  return Buffer.from(hash + sum + key).toString("base64url");
}
function previousKey(cursor, address, current) {
  if (cursor === null) return "";
  check(typeof cursor === "string" && /^[A-Za-z0-9_-]{1,480}$/.test(cursor), "invalid_cursor");
  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const hash = decoded.slice(0, 128), key = decoded.slice(192);
  check(hex(hash, 128) && /^@[a-z0-9:]{1,150}$/.test(key) &&
    cursor === pageCursor(address, hash, key), "invalid_cursor");
  check(current === hash, "stale_cursor");
  return key;
}

// Queue replay needs the original signed ID and debit/action fields only.
// Own all arrays, including a deployed program. Do not retain signatures,
// public keys or references to a caller's mutable transaction.
function compactPending(t, sender) {
  const { nonce } = t;
  if (!V7) return Object.freeze({ sender, nonce, amount: t.amount });
  const action = [...t.action];
  if (action[0] === "deploy") action[2] = Object.freeze([...action[2]]);
  return Object.freeze({ sender, nonce, fee: t.fee, action: Object.freeze(action) });
}

export class Ledger {
  #queueFacts;
  #verifier;
  constructor(file, readOnly = false) {
    this.db = new DatabaseSync(file, { readOnly });
    this.cache = new Map();
    try {
      const verifyGenesis = () =>
        check(
          this.stmt("SELECT genesis FROM config WHERE id=1").get()?.genesis ===
            GENESIS.id,
          "wrong database",
        );
      if (!readOnly) {
        // Check an existing ledger before changing its journal or schema.
        if (this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' LIMIT 1").get())
          verifyGenesis();
        this.db.exec(`
    PRAGMA busy_timeout=1000;
    PRAGMA locking_mode=EXCLUSIVE;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,genesis TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS blocks(id TEXT PRIMARY KEY,parent TEXT NOT NULL,height INTEGER NOT NULL,head TEXT NOT NULL,body TEXT NOT NULL,delta TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS branch_progress(peer TEXT PRIMARY KEY,anchor TEXT NOT NULL REFERENCES blocks(id));
    CREATE TABLE IF NOT EXISTS live(height INTEGER PRIMARY KEY,id TEXT UNIQUE REFERENCES blocks(id));
    CREATE TABLE IF NOT EXISTS accounts(a TEXT PRIMARY KEY,balance INTEGER NOT NULL CHECK(balance>=0),nonce INTEGER NOT NULL CHECK(nonce>=0));
    CREATE TABLE IF NOT EXISTS transfers(id TEXT PRIMARY KEY,height INTEGER NOT NULL,idx INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS transfers_at ON transfers(height);
    CREATE TABLE IF NOT EXISTS pool(seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,sender TEXT NOT NULL,n INTEGER NOT NULL,body TEXT NOT NULL,UNIQUE(sender,n));
   `);
        if (V7)
          this.db.exec(
            `CREATE TABLE IF NOT EXISTS contract_state(k TEXT PRIMARY KEY, body TEXT NOT NULL);
             CREATE INDEX IF NOT EXISTS holdings_by_owner ON contract_state((${holdingsOwner}), k)
               WHERE (${holdingsOwner}) IS NOT NULL`,
          );
        this.stmt("INSERT OR IGNORE INTO config VALUES(1,?)").run(GENESIS.id);
      }
      verifyGenesis();
      this.head = this.tip();
      const facts = readOnly ? undefined : new Map();
      const audit = this.#audit(facts);
      this.#queueFacts = facts;
      if (!readOnly) this.#verifier = new QueueVerifier();
      if (readOnly) this.verifiedAtOpen = audit;
    } catch (e) {
      this.db.close();
      throw e;
    }
  }
  stmt(sql) {
    if (!this.cache.has(sql)) this.cache.set(sql, this.db.prepare(sql));
    return this.cache.get(sql);
  }
  atomic(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  close() {
    this.db.close();
    this.#verifier = undefined;
  }
  tip() {
    const r = this.stmt(
      "SELECT head FROM live JOIN blocks USING(id) ORDER BY live.height DESC LIMIT 1",
    ).get();
    return r ? parse(r.head) : GENESIS;
  }
  meta(id) {
    if (id === GENESIS.id) return GENESIS;
    const r = this.stmt("SELECT head FROM blocks WHERE id=?").get(id);
    return r ? parse(r.head) : null;
  }
  row(id) {
    const r = this.stmt("SELECT * FROM blocks WHERE id=?").get(id);
    check(r, "unknown block");
    return {
      id,
      parent: r.parent,
      h: r.height,
      body: parse(r.body),
      head: parse(r.head),
      delta: parse(r.delta),
    };
  }
  at(h) {
    return h === 0
      ? GENESIS.id
      : this.stmt("SELECT id FROM live WHERE height=?").get(safe(h))?.id;
  }
  entry(a) {
    if (V7 && a.startsWith("@")) {
      const r = this.stmt("SELECT body FROM contract_state WHERE k=?").get(a);
      return r ? parse(r.body) : empty();
    }
    return this.balance(a);
  }
  contractState(prefix = "", after = "") {
    check(
      V7 &&
        [prefix, after].every(
          (s) => typeof s === "string" && /^[a-z0-9:]{0,230}$/.test(s),
        ),
      "state key",
    );
    const rows = this.stmt(
      "SELECT k,body FROM contract_state WHERE k>? AND k>=? AND k<? ORDER BY k LIMIT 65",
    ).all("@" + after, "@" + prefix, "@" + prefix + "~");
    const entries = rows
      .slice(0, 64)
      .map((r) => ({ key: r.k.slice(1), ...parse(r.body) }));
    return {
      network: CHAIN,
      height: this.head.height,
      hash: this.head.id,
      entries,
      next: rows.length > 64 ? entries.at(-1).key : null,
    };
  }
  // One synchronous read of confirmed state. Exclude allowances, delegates
  // acting for someone else, pending operations and unrelated registry rows.
  portfolio(address, cursor = null) {
    check(V7, "Core 0.7 required");
    check(hex(address, 64), "address");
    const { height, id: hash } = this.head;
    const after = previousKey(cursor, address, hash);
    const rows = this.stmt(`SELECT k,body FROM contract_state
      WHERE (${holdingsOwner}) IS NOT NULL AND (${holdingsOwner})=? AND k>?
      ORDER BY k LIMIT ${holdingsLimit + 1}`).all(address, after);
    const page = rows.slice(0, holdingsLimit);
    const entries = page.map(({ k, body }) => {
      const [type, key, serial] = k.slice(1).split(":");
      const { data, balance } = parse(body);
      if (type === "asset") {
        const { name, kind, calls, slots } = data;
        return { kind, id: key, name, calls, slots, funds: balance };
      }
      const id = type === "offer" ? data.asset : key;
      const { kind, name, symbol, decimals } = this.entry("@asset:" + id).data;
      if (type === "nft") {
        const { digest, listing, delegate } = data;
        return { kind, id, name, symbol, serial: Number(serial), digest, listing, delegate };
      }
      if (type === "offer") {
        return { kind: "QBX-20-offer", id, name, symbol, decimals,
          units: data.units, listing: key, price: data.price };
      }
      return { kind, id, name, symbol, decimals, units: data };
    });
    return { network: CHAIN, address, checked: checkedAddress(address), ...this.balance(address),
      height, hash, entries, next: rows.length > holdingsLimit
        ? pageCursor(address, hash, page.at(-1).k) : null };
  }
  balance(a) {
    check(hex(a, 64), "address");
    const r = this.stmt("SELECT balance,nonce FROM accounts WHERE a=?").get(a);
    return r ? { ...r } : empty();
  }
  *#queued() {
    // Decode one row at a time. Avoid holding a second copy of every
    // public key and signature while rebuilding the projection.
    for (const r of this.stmt("SELECT body FROM pool ORDER BY seq").iterate())
      yield parse(r.body);
  }
  pool() {
    return Array.from(this.#queued());
  }
  #tailTip;
  // No network messages, raw transactions or account balances in this view.
  // Cache only the current tail, by hash so a reorg at the same height is safe.
  recentHeaders() {
    // Headers and their ID lists are frozen. Only the outer array is mutable.
    if (this.#tailTip === this.head.id) return Array.from(this.tailCache.values());
    const current = new Map(),
      tail = [];
    for (
      let h = this.head.height;
      h > Math.max(0, this.head.height - 16);
      h--
    ) {
      const hash = this.at(h);
      let header = this.tailCache?.get(hash);
      if (!header) {
        const { prev, height, time, bits, miner, root, nonce } = parse(
          this.stmt("SELECT body FROM blocks WHERE id=?").get(hash).body,
        );
        const ids = this.stmt(
          "SELECT id FROM transfers WHERE height=? ORDER BY idx",
        )
          .all(h)
          .map((r) => r.id);
        header = Object.freeze({
          hash,
          prev,
          height,
          time,
          bits,
          miner,
          root,
          nonce,
          ids: Object.freeze(ids),
        });
      }
      current.set(hash, header);
      tail.push(header);
    }
    this.tailCache = current;
    this.#tailTip = this.head.id;
    return tail;
  }
  // The writer's verified summaries are already in committed queue order.
  // Read-only ledgers continue to query SQLite. Always return a fresh array.
  inventory() {
    if (this.#queueFacts) return Array.from(this.#queueFacts.keys());
    return this.stmt("SELECT id FROM pool ORDER BY seq")
      .all()
      .map((r) => r.id);
  }
  pendingCount() {
    return this.#queueFacts?.size ?? this.stmt("SELECT COUNT(*) AS n FROM pool").get().n;
  }
  hasTx(id) {
    if (this.#queueFacts)
      return this.#queueFacts.has(id) ||
        !!this.stmt("SELECT 1 FROM transfers WHERE id=?").get(id);
    return !!this.stmt(
      "SELECT 1 FROM pool WHERE id=? UNION ALL SELECT 1 FROM transfers WHERE id=? LIMIT 1",
    ).get(id, id);
  }
  pending(id) {
    const r = this.stmt("SELECT body FROM pool WHERE id=?").get(id);
    return r ? parse(r.body) : null;
  }
  #receiptPage;
  receipt(id) {
    check(hex(id, 64), "transaction id");
    const x = this.stmt("SELECT height,idx FROM transfers WHERE id=?").get(id);
    if (!x) {
      const queued = this.stmt("SELECT 1 FROM pool WHERE id=?").get(id);
      return { id, state: queued ? "pending" : "unknown" };
    }
    // Always resolve the live index and confirmations. Only the immutable
    // transactions of one block are reused, keyed by hash rather than height.
    // Copy nested VM actions before returning them to a caller.
    const block = this.at(x.height);
    let tx;
    if (!this.#receiptPage || this.#receiptPage.block !== block) {
      // For a random lookup, move one signed transaction across the SQLite
      // boundary. Load the block only on a second lookup in the same block.
      const row = this.stmt("SELECT json_extract(body,?) AS tx FROM blocks WHERE id=?")
        .get(`$.txs[${x.idx}]`, block);
      check(row?.tx, "unknown transaction");
      tx = parse(row.tx);
      this.#receiptPage = { block };
    } else {
      if (!this.#receiptPage.txs) {
        const row = this.stmt("SELECT body FROM blocks WHERE id=?").get(block);
        check(row, "unknown block");
        this.#receiptPage.txs = parse(row.body).txs;
      }
      tx = structuredClone(this.#receiptPage.txs[x.idx]);
    }
    return {
      id,
      state: "confirmed",
      height: x.height,
      confirmations: this.head.height - x.height + 1,
      block,
      tx,
    };
  }
  // Only nonempty pending senders can occupy this map. The exclusive
  // writer appends to the queue and discards all reservations on adoption.
  #reservations = new Map();
  account(a) {
    const result = this.balance(a);
    const reservation = this.#reservations.get(a);
    if (reservation) return { ...result, ...reservation };
    let spendable = result.balance,
      next = result.nonce;
    for (const r of this.stmt(
      "SELECT body FROM pool WHERE sender=? ORDER BY n",
    ).iterate(a)) {
      spendable -= cost(parse(r.body));
      next++;
    }
    if (next !== result.nonce && !this.verifiedAtOpen)
      this.#reservations.set(a, { spendable, next });
    return { ...result, spendable, next };
  }
  // The exclusive writer tracks at most MAX_POOL verified summaries. Always
  // follow the committed row order, including a candidate block's deletions.
  *#queueRows() {
    for (const { id, sender, n } of this.stmt(
      "SELECT id,sender,n FROM pool ORDER BY seq",
    ).iterate()) {
      const tx = this.#queueFacts?.get(id);
      check(tx && tx.sender === sender && tx.nonce === n, "pending index mismatch");
      yield { id, sender, tx };
    }
  }
  #stageAction(t, overlay, height, from, id) {
    const changes = actionDelta(
      t,
      from,
      height,
      (a) => overlay.get(a) ?? this.entry(a),
      id,
    );
    for (const [a, v] of changes) overlay.set(a, v);
  }
  // Only the exclusive writer appends to this queue. Keep one bounded,
  // in-memory projection of those appends. Never use it to validate a block,
  // reconcile a fork, replay history or audit the database.
  #projection;
  // Same-tip relay hints only. A tip change discards all versions.
  contractRevision(keys) {
    let latest = 0;
    for (const key of keys)
      latest = Math.max(latest, this.#projection?.versions.get(key) ?? 0);
    return latest;
  }
  submit(t) {
    const from = this.#verifier ? this.#verifier.verify(t) : verifyTx(t),
      id = txid(t);
    if (this.hasTx(id)) return { id, added: false };
    const state = this.#reservations.get(from) ?? this.account(from);
    check(t.nonce === state.next, "pending nonce");
    check(cost(t) <= state.spendable, "pending balance");
    check(this.pendingCount() < MAX_POOL, "pool full");
    let projection, changes, reads;
    if (V7) {
      projection = this.#projection;
      if (!projection) {
        projection = {
          overlay: new Map(),
          versions: new Map(),
          serial: 0,
        };
        for (const { tx, sender, id } of this.#queueRows())
          this.#stageAction(tx, projection.overlay, this.head.height + 1, sender, id);
      }
      reads = new Map();
      try {
        changes = actionDelta(t, from, this.head.height + 1, (key) => {
          const current = projection.overlay.get(key) ?? this.entry(key);
          if (key.startsWith("@")) reads.set(key, current);
          return current;
        }, id);
      } catch (e) {
        // Only a signed action that reached execution can wait on state.
        if (e instanceof Revert && reads.size)
          e.contractReads = [...reads.keys()];
        throw e;
      }
      // A caller can retain its original instruction array after submission.
      if (t.action[0] === "deploy") changes = structuredClone(changes);
    }
    const fact = compactPending(t, from);
    this.stmt("INSERT INTO pool(id,sender,n,body) VALUES(?,?,?,?)").run(
      id,
      from,
      t.nonce,
      J(t),
    );
    this.#queueFacts.set(id, fact);
    if (V7) {
      // Publish changes only after the insert commits. Do not retain signatures.
      // Touched keys include read-only entries. Only real changes wake peers.
      projection.serial++;
      for (const [key, before] of reads)
        if (!isDeepStrictEqual(before, changes.get(key)))
          projection.versions.set(key, projection.serial);
      for (const [a, value] of changes) projection.overlay.set(a, value);
      this.#projection = projection;
    }
    // Reserve outgoing debits only after a committed insert. Incoming
    // payments must never increase the pending spending allowance.
    this.#reservations.set(from, {
      spendable: state.spendable - cost(t),
      next: state.next + 1,
    });
    return { id, added: true };
  }
  template() {
    return {
      parent: this.head,
      txs: Array.from(
        this.stmt("SELECT body FROM pool ORDER BY seq LIMIT ?").iterate(MAX_TX),
        (r) => parse(r.body),
      ),
    };
  }
  // An entry changes each participating account once, even when it also mines.
  patch(delta, undo = false) {
    for (const { a, before, after } of delta) {
      const expected = undo ? after : before,
        target = undo ? before : after;
      check(isDeepStrictEqual(this.entry(a), expected), "state mismatch");
      if (V7 && a.startsWith("@")) {
        if (target.data == null)
          this.stmt("DELETE FROM contract_state WHERE k=?").run(a);
        else
          this.stmt(
            "INSERT INTO contract_state(k,body) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET body=excluded.body",
          ).run(a, J(target));
        continue;
      }
      if (target.balance === 0 && target.nonce === 0)
        this.stmt("DELETE FROM accounts WHERE a=?").run(a);
      else
        this.stmt(
          "INSERT INTO accounts VALUES(?,?,?) ON CONFLICT(a) DO UPDATE SET balance=excluded.balance,nonce=excluded.nonce",
        ).run(a, target.balance, target.nonce);
    }
  }
  connect(row) {
    this.patch(row.delta);
    this.stmt("INSERT INTO live VALUES(?,?)").run(row.h, row.id);
    for (const [i, t] of row.body.txs.entries())
      this.stmt("INSERT INTO transfers VALUES(?,?,?)").run(txid(t), row.h, i);
  }
  // Reconstruct the validated parent state inside a write transaction.
  pivot(parent) {
    const forward = [],
      detached = [];
    let cursor = parent;
    while (cursor.id !== this.at(cursor.height)) {
      // Keep IDs only. A competing branch can contain many large signatures.
      forward.push(cursor.id);
      const parentId = this.stmt("SELECT parent FROM blocks WHERE id=?").get(
        cursor.id,
      )?.parent;
      const previous = parentId && this.meta(parentId);
      check(
        previous &&
          previous.id === parentId &&
          previous.height + 1 === cursor.height,
        "missing parent",
      );
      cursor = previous;
    }
    for (let n = this.head.height; n > cursor.height; n--) {
      // A losing candidate needs only the undo data, never the active bodies.
      const id = this.at(n);
      const saved = this.stmt("SELECT delta FROM blocks WHERE id=?").get(id);
      check(saved, "missing active block");
      detached.push(id);
      this.patch(parse(saved.delta), true);
      this.stmt("DELETE FROM live WHERE height=?").run(n);
      this.stmt("DELETE FROM transfers WHERE height=?").run(n);
    }
    for (const id of forward.reverse()) {
      const r = this.row(id);
      check(r.h === cursor.height + 1 && r.parent === cursor.id, "stored link");
      const head = header(r.body, cursor);
      check(
        isDeepStrictEqual(head, r.head) && head.id === r.id,
        "stored header",
      );
      check(
        isDeepStrictEqual(
          transition(r.body, (a) => this.entry(a)),
          r.delta,
        ),
        "stored delta",
      );
      this.connect(r);
      cursor = head;
    }
    return detached.reverse();
  }
  #reconcile(detached) {
    if (!detached.length) {
      // A winning branch can include a different payment at the same nonce.
      this.stmt(
        "DELETE FROM pool WHERE id IN (SELECT id FROM transfers WHERE height=?)",
      ).run(this.tip().height);
    }
    const bySender = new Map();
    let sequence = 0;
    function add(from, item) {
      if (V7) item.sequence = sequence++;
      if (!bySender.has(from)) bySender.set(from, []);
      bySender.get(from).push(item);
    }
    let pending = 0;
    for (const { id, sender, tx } of this.#queueRows())
      add(sender, { nonce: tx.nonce, amount: cost(tx), tx, poolId: id, position: pending++ });
    // Preserve the original sender and nonce order without retaining signatures
    // for the whole displaced branch. Only selected payments need a second read.
    for (const id of detached) {
      const r = this.row(id);
      check(header(r.body, this.meta(r.parent)).id === id, "detached header");
      for (const [index, t] of r.body.txs.entries())
        add(addr(t.pub), { nonce: t.nonce, amount: cost(t), id, index });
    }
    // Rebuild reservations from the candidate's confirmed balances only.
    // The existing pending queue and projection still describe the old tip.
    // Old pending payments win same-nonce conflicts if still valid.
    const groups = [...bySender].map(([from, g]) => {
      const { balance, nonce } = this.balance(from);
      return {
        from,
        st: { spendable: balance, next: nonce },
        items: g.sort((a, b) => a.nonce - b.nonce),
      };
    });
    // Inspect at most one extra block of candidates for a v7 fork.
    const limit = MAX_POOL + (V7 && detached.length ? MAX_TX : 0);
    const selected = [],
      reload = new Map();
    for (let i = 0; groups.length && selected.length < limit; i++) {
      for (let j = 0; j < groups.length && selected.length < limit; j++) {
        const { from, st, items } = groups[j];
        const item = items[i];
        if (!item) {
          groups.splice(j--, 1);
          continue;
        }
        if (item.nonce === st.next && item.amount <= st.spendable) {
          selected.push({ from, item });
          if (item.id) {
            if (!reload.has(item.id)) reload.set(item.id, []);
            reload.get(item.id).push(item);
          }
          st.next++;
          st.spendable -= item.amount;
        }
      }
    }
    for (const [id, items] of reload) {
      const txs = this.row(id).body.txs;
      for (const item of items) item.tx = txs[item.index];
    }
    for (const { from, item } of selected)
      if (item.id) check(verifyTx(item.tx) === from, "detached sender");

    let queue = selected;
    if (V7) {
      // Select across senders, then replay displaced blocks oldest first
      // followed by the old pending queue. Keep each valid sender's place
      // if an omitted prerequisite leaves holes in the first pass.
      const height = this.tip().height + 1;
      const replay = (candidates, retained = new Set()) => {
        const overlay = new Map(),
          valid = [];
        let spare = MAX_POOL - retained.size;
        candidates.sort(
          ({ item: a }, { item: b }) =>
            Number(!!b.id) - Number(!!a.id) || a.sequence - b.sequence,
        );
        for (const candidate of candidates) {
          const reserved = retained.has(candidate);
          if (!reserved && !spare) continue;
          try {
            this.#stageAction(
              candidate.item.tx,
              overlay,
              height,
              candidate.from,
              candidate.item.poolId,
            );
          } catch (e) {
            if (!(e instanceof Revert)) throw e;
            if (reserved) spare++;
            continue;
          }
          if (!reserved) spare--;
          valid.push(candidate);
        }
        return valid;
      };
      queue = replay(selected.slice(0, MAX_POOL));
      // One fresh projection only. Never append a missing prerequisite
      // out of order or reuse speculative changes from the first pass.
      if (selected.length > MAX_POOL && queue.length < MAX_POOL)
        queue = replay(selected, new Set(queue));
    }
    // Always replay against the new tip. Publish the surviving summaries
    // only after COMMIT. Detached transactions have been reverified above.
    const facts = new Map();
    for (const { from, item } of queue) {
      if (item.poolId) facts.set(item.poolId, item.tx);
      else {
        item.poolId = txid(item.tx);
        facts.set(item.poolId, compactPending(item.tx, from));
      }
    }
    if (queue.length === pending &&
        queue.every(({ item }, i) => item.position === i)) return facts;
    // A displaced transaction has no position. Load original signed rows
    // only if the resulting queue must be rewritten, before deleting them.
    for (const { item } of queue)
      if (item.position !== undefined) item.tx = this.pending(item.poolId);
    this.db.exec("DELETE FROM pool");
    for (const { from, item } of queue) {
      this.stmt("INSERT INTO pool(id,sender,n,body) VALUES(?,?,?,?)").run(
        item.poolId,
        from,
        item.nonce,
        J(item.tx),
      );
    }
    return facts;
  }
  storeBlock(h, b, delta) {
    this.stmt("INSERT INTO blocks VALUES(?,?,?,?,?,?)").run(
      h.id,
      b.prev,
      h.height,
      J(h),
      J(b),
      J(delta),
    );
  }
  // Two new losing blocks can share one reconstruction of their common
  // starting state. Neither may affect the live chain or the pending queue.
  // Leave known blocks, possible winners and other page sizes to accept().
  stageSidePage(blocks) {
    if (blocks.length !== 2) return false;
    const [first, second] = blocks;
    if (!hex(first?.prev, 128) || first.prev === this.head.id) return false;
    const parent = this.meta(first.prev);
    if (!parent) return false;
    const a = header(first, parent);
    if (better(a, this.head) || this.meta(a.id)) return false;
    const b = header(second, a);
    if (better(b, this.head) || this.meta(b.id)) return false;
    this.atomic(() => {
      this.db.exec("SAVEPOINT side_page");
      this.pivot(parent);
      const deltaA = transition(first, (key) => this.entry(key));
      this.patch(deltaA);
      const deltaB = transition(second, (key) => this.entry(key));
      this.db.exec("ROLLBACK TO side_page");
      this.db.exec("RELEASE side_page");
      this.storeBlock(a, first, deltaA);
      this.storeBlock(b, second, deltaB);
    });
    return b.id;
  }
  accept(b) {
    check(b && hex(b.prev, 128), "parent");
    const parent = this.meta(b.prev);
    check(parent, "unknown parent");
    const h = header(b, parent);
    if (this.meta(h.id))
      return { id: h.id, known: true, adopted: false, detached: 0 };
    const win = better(h, this.head);
    let facts = this.#queueFacts;
    const event = this.atomic(() => {
      this.db.exec("SAVEPOINT candidate");
      const old = this.pivot(parent);
      const delta = transition(b, (a) => this.entry(a));
      if (!win) this.db.exec("ROLLBACK TO candidate");
      this.db.exec("RELEASE candidate");
      this.storeBlock(h, b, delta);
      if (win) {
        this.connect({ id: h.id, h: h.height, delta, body: b });
        if (V7 || old.length || b.txs.length || parent.id !== this.head.id)
          facts = this.#reconcile(old);
      }
      return { id: h.id, adopted: win, detached: win ? old.length : 0 };
    });
    if (win) {
      this.head = h;
      this.#queueFacts = facts;
      this.#projection = undefined;
      this.#reservations.clear();
    }
    return event;
  }
  // Only fully accepted side pages need a hint. Active-chain sync already
  // resumes from the live head. The hint never participates in chain choice.
  branchHint(peer) {
    return this.stmt(
      "SELECT anchor FROM branch_progress JOIN blocks ON blocks.id=anchor WHERE peer=? AND NOT EXISTS (SELECT 1 FROM live WHERE id=anchor)",
    ).get(peer)?.anchor;
  }
  rememberPage(peer, anchor) {
    if (
      anchor !== this.head.id &&
      anchor !== GENESIS.id &&
      !this.stmt("SELECT 1 FROM live WHERE id=?").get(anchor)
    ) {
      this.stmt(
        "INSERT INTO branch_progress(peer,anchor) VALUES(?,?) ON CONFLICT(peer) DO UPDATE SET anchor=excluded.anchor WHERE anchor<>excluded.anchor",
      ).run(peer, anchor);
    } else if (
      this.stmt("SELECT 1 FROM branch_progress WHERE peer=?").get(peer)
    ) {
      this.stmt("DELETE FROM branch_progress WHERE peer=?").run(peer);
    }
  }
  // Offer earlier side-branch hashes when resuming or continuing a fork. A remote tip can
  // change while the validated prefix of its previous branch remains useful.
  // Read parent links only, with bounded work independent of ledger length.
  resumeLocator(hint) {
    const live = this.locator();
    const ancestors = this.stmt(
      `
      WITH RECURSIVE path(id,depth) AS (
        SELECT ?,0
        UNION ALL
        SELECT b.parent,p.depth+1 FROM path p JOIN blocks b ON b.id=p.id
        WHERE p.depth<128 AND NOT EXISTS (SELECT 1 FROM live WHERE id=b.parent)
      )
      SELECT id FROM path WHERE depth IN (1,2,3,4,6,8,12,16,24,32,48,64,96,128)
      ORDER BY depth
    `,
    ).all(hint);
    const ids = new Set([
      hint,
      live[0],
      ...ancestors.map((r) => r.id),
      ...live,
    ]);
    ids.delete(GENESIS.id);
    return [...Array.from(ids).slice(0, 63), GENESIS.id];
  }
  // A sparse initial locator can match far below the actual fork. If a
  // whole page is already on our chain, sample the remaining interval.
  // Keep the older fallbacks in case the serving chain changes again.
  refineLocator(loc, base, anchor, cover = false) {
    const index = loc.indexOf(base);
    if (index <= 0) return null;
    const tail = loc.slice(index);
    const budget = Math.min(32, 64 - tail.length - 1);
    if (budget <= 0) return null;
    const upper = this.meta(loc[index - 1])?.height;
    const lower = this.meta(anchor)?.height;
    if (
      upper === undefined ||
      lower === undefined ||
      upper - lower < 16 ||
      this.at(upper) !== loc[index - 1] ||
      this.at(lower) !== anchor
    )
      return null;
    const stride = Math.ceil((upper - lower) / (budget + 1));
    const samples = [];
    for (let h = lower + stride; h < upper; h += stride) samples.push(h);
    samples.reverse();
    if (!cover) return [...samples.map((h) => this.at(h)), anchor, ...tail];

    // The last correction has no further retries. Preserve its focused
    // samples and fill spare slots across the chain in case the source
    // reverses direction again. Bound all work by the 64-hash wire limit.
    const heights = [...samples, lower];
    for (const id of tail) {
      const h = this.meta(id)?.height;
      if (h === undefined || h >= heights.at(-1) || this.at(h) !== id)
        return null;
      heights.push(h);
    }
    if (heights.length < 64) heights.unshift(this.head.height);
    // Once every gap spans at most five heights, at most four blocks
    // separate a fork from its preceding sample.
    while (heights.length < 64) {
      let gap = 5,
        split = 0;
      for (let i = 1; i < heights.length; i++) {
        const distance = heights[i - 1] - heights[i];
        if (distance > gap) {
          gap = distance;
          split = i;
        }
      }
      if (!split) break;
      heights.splice(split, 0, heights[split] + Math.floor(gap / 2));
    }
    if (heights.length < 64 && heights.at(-1) === 0)
      this.addTransferSamples(heights);
    return heights.map((h) => this.at(h));
  }
  addTransferSamples(heights) {
    // All gaps are <= 5, so a non-full list spans at most 62 * 5 heights.
    // Read only the live transfer index, never block bodies or pool entries.
    // One repeated signed transfer costs much more than a locator hash.
    const tip = heights[0];
    if (tip > 310 || heights.length >= 64) return;
    const rows = this.stmt(
      "SELECT height FROM transfers WHERE height BETWEEN 1 AND ? GROUP BY height ORDER BY COUNT(*) DESC, height DESC",
    ).all(tip);
    const sampled = new Set(heights);
    for (const { height } of rows) {
      if (sampled.has(height)) continue;
      heights.push(height);
      if (heights.length === 64) break;
    }
    heights.sort((a, b) => b - a);
  }
  locator(start = this.head.id) {
    const loc = [];
    let cursor = this.meta(start) ?? this.head,
      step = 1;
    while (cursor.height > 0 && loc.length < 63) {
      loc.push(cursor.id);
      if (this.at(cursor.height) !== cursor.id) {
        // Include the last downloaded side tip before falling back to our live locator.
        cursor = this.head;
        continue;
      }
      const h = Math.max(0, cursor.height - step);
      cursor = this.meta(this.at(h));
      if (loc.length > 8) step *= 2;
    }
    loc.push(GENESIS.id);
    return loc;
  }
  // Local exports only. Read one bounded slice on the selected branch
  // without holding a SQLite cursor across control connections.
  exportPage(after, height, hash) {
    check(
      nat(after) && nat(height) && after < height && hex(hash, 128),
      "Invalid export range / 导出范围无效",
    );
    check(
      this.at(height) === hash,
      "Chain changed during export / 导出期间主链已切换",
    );
    const rows = this.stmt(
      "SELECT body FROM live JOIN blocks USING(id) WHERE live.height>? AND live.height<=? ORDER BY live.height LIMIT 64",
    ).iterate(after, height);
    return readPage(rows, true);
  }
  page(loc, probe = false) {
    check(
      Array.isArray(loc) &&
        loc.length > 0 &&
        loc.length <= 64 &&
        loc.every((x) => hex(x, 128)),
      "locator",
    );
    let ancestor = null;
    for (const id of loc) {
      if (id === GENESIS.id) {
        ancestor = GENESIS;
        break;
      }
      const r = this.stmt("SELECT height FROM live WHERE id=?").get(id);
      if (r) {
        ancestor = this.meta(id);
        break;
      }
    }
    if (!ancestor && probe && loc.length === 1) return null;
    check(ancestor, "no common block");
    const rows = this.stmt(
      "SELECT body FROM live JOIN blocks USING(id) WHERE live.height>? ORDER BY live.height LIMIT ?",
    ).iterate(ancestor.height, PAGE);
    return { base: ancestor.id, blocks: readPage(rows) };
  }
  audit() {
    return this.#audit();
  }
  #audit(openingFacts) {
    check(
      this.stmt("PRAGMA quick_check").get().quick_check === "ok",
      "database integrity",
    );
    let head = GENESIS,
      total = 0;
    const balances = new Map();
    for (const { height, id } of this.stmt(
      "SELECT height,id FROM live ORDER BY height",
    ).iterate()) {
      const r = this.row(id);
      const next = header(r.body, head);
      check(
        r.h === height &&
          height === next.height &&
          id === next.id &&
          r.parent === head.id &&
          isDeepStrictEqual(next, r.head),
        "stored chain",
      );
      const delta = transition(r.body, (a) => balances.get(a) ?? empty());
      check(isDeepStrictEqual(delta, r.delta), "transition mismatch");
      for (const c of delta) {
        if (c.a.startsWith("@") && c.after.data == null) balances.delete(c.a);
        else balances.set(c.a, c.after);
      }
      for (const [i, t] of r.body.txs.entries()) {
        const x = this.stmt("SELECT height,idx FROM transfers WHERE id=?").get(
          txid(t),
        );
        check(x && x.height === height && x.idx === i, "index");
        total++;
      }
      head = next;
    }
    check(isDeepStrictEqual(head, this.head), "tip mismatch");
    check(
      this.stmt("SELECT COUNT(*) AS n FROM transfers").get().n === total,
      "index size",
    );
    check(
      this.stmt("SELECT COUNT(*) AS n FROM accounts").get().n +
        (V7
          ? this.stmt("SELECT COUNT(*) AS n FROM contract_state").get().n
          : 0) ===
        balances.size,
      "account count",
    );
    let supply = 0;
    for (const [a, s] of balances) {
      check(isDeepStrictEqual(this.entry(a), s), "account mismatch");
      supply += s.balance;
    }
    check(supply === head.supply, "conservation");
    const overlay = new Map();
    let pending = 0;
    for (const r of this.stmt("SELECT * FROM pool ORDER BY seq").iterate()) {
      const t = parse(r.body),
        from = verifyTx(t),
        s = balances.get(from);
      check(
        from === r.sender &&
          r.id === txid(t) &&
          r.n === t.nonce &&
          s &&
          s.balance >= cost(t) &&
          s.nonce === t.nonce,
        "pool mismatch",
      );
      if (V7) this.#stageAction(t, overlay, head.height + 1, from);
      openingFacts?.set(r.id, compactPending(t, from));
      s.balance -= cost(t);
      s.nonce++;
      pending++;
    }
    check(pending <= MAX_POOL, "pool limit");
    return {
      chain: CHAIN,
      head,
      accounts: balances.size,
      transactions: total,
      pending,
    };
  }
  // Logical page count includes committed changes still in the WAL.
  snapshotBytes() {
    return (
      BigInt(this.stmt("PRAGMA page_count").get().page_count) *
      BigInt(this.stmt("PRAGMA page_size").get().page_size)
    );
  }
  backupSpace(dir) {
    const report = snapshotSpace(dir, this.snapshotBytes());
    const stages = readdirSync(dir, { withFileTypes: true }).filter(
      (entry) =>
        entry.isDirectory() &&
        /^\.qbx-(?:backup|restore)-[a-zA-Z0-9]{6}$/.test(entry.name),
    ).length;
    return { ...report, stages };
  }
  // Capture the active branch and queue without yielding to another commit.
  // Verification only needs the isolated SQLite file and these two values.
  captureBackup(file) {
    const stage = stageSnapshot(file, ".qbx-backup-", this.snapshotBytes());
    try {
      const expected = {
        file: stage.tmp,
        head: this.head,
        ids: this.inventory(),
      };
      this.stmt("VACUUM INTO ?").run(stage.tmp);
      return { stage, expected };
    } catch (error) {
      stage.discard();
      throw error;
    }
  }
  backup(file) {
    const { stage, expected } = this.captureBackup(file);
    try {
      const result = verifyCopy(expected);
      stage.publish();
      return result;
    } finally {
      stage.discard();
    }
  }
}

export function verifyCopy({ file, head, ids }) {
  const copy = new Ledger(file, true);
  try {
    check(
      isDeepStrictEqual(copy.head, head) &&
        isDeepStrictEqual(copy.inventory(), ids),
      "Snapshot mismatch / 快照不一致",
    );
    return { height: head.height, hash: head.id, sha256: fileDigest(file) };
  } finally {
    copy.close();
  }
}

const sidecars = ["-shm", "-wal", "-journal"];
const present = (path) => !!lstatSync(path, { throwIfNoEntry: false });
function standalone(file) {
  check(
    lstatSync(file).isFile() &&
      !file.endsWith(".partial") &&
      sidecars.every((suffix) => !present(file + suffix)),
    "Completed standalone backup required / 需要完整的独立备份文件",
  );
}

function fileDigest(file) {
  const digest = createHash("sha256"),
    buffer = Buffer.alloc(64 * 1024);
  const fd = openSync(file, "r");
  try {
    let count;
    while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0)
      digest.update(buffer.subarray(0, count));
    return digest.digest("hex");
  } finally {
    closeSync(fd);
  }
}

function flush(path) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// This is an admission check, not a reservation. Report exact byte counts
// as decimal strings, including on filesystems larger than 2^53 bytes.
function snapshotSpace(dir, copyBytes) {
  const stat = statfsSync(dir, { bigint: true });
  const unit = stat.frsize || stat.bsize;
  check(
    unit > 0n && stat.bavail >= 0n,
    "Storage capacity unavailable / 无法获取存储容量",
  );
  const available = unit * stat.bavail;
  const reserve = 16n * 1024n * 1024n;
  const required = ((copyBytes + unit - 1n) / unit) * unit + reserve;
  return {
    availableBytes: String(available),
    copyBytes: String(copyBytes),
    reserveBytes: String(reserve),
    requiredBytes: String(required),
    enoughSpace: available >= required,
  };
}

function requireSpace(parent, bytes) {
  const report = snapshotSpace(parent, bytes);
  check(
    report.enoughSpace,
    "Insufficient disk space / 磁盘空间不足 (" +
      report.availableBytes +
      " < " +
      report.requiredBytes +
      " B)",
  );
}

// The staging directory lives on the target filesystem. Never reuse an
// interrupted writer's directory or remove any pre-existing ledger files.
function stageSnapshot(target, prefix, copyBytes) {
  const parent = dirname(target);
  const vacant = () =>
    check(
      ["", ...sidecars].every((s) => !present(target + s)),
      "destination must be empty / 目标位置必须为空",
    );
  vacant();
  requireSpace(parent, copyBytes);
  const stage = mkdtempSync(join(parent, prefix));
  const tmp = join(stage, "snapshot.partial");
  const discard = () => rmSync(stage, { recursive: true, force: true });
  try {
    flush(parent);
  } catch (error) {
    discard();
    throw error;
  }
  return {
    tmp,
    discard,
    publish() {
      chmodSync(tmp, 0o600);
      flush(tmp);
      vacant();
      requireSpace(parent, 0n);
      linkSync(tmp, target);
      flush(parent);
    },
  };
}

function verifySnapshot(file, expected) {
  if (expected !== undefined) {
    check(
      hex(expected, 64) && fileDigest(file) === expected,
      "Backup SHA-256 mismatch / 备份 SHA-256 不匹配",
    );
  }
  const db = new Ledger(file, true);
  try {
    return db.verifiedAtOpen;
  } finally {
    db.close();
  }
}

export function checkBackup(file, expected) {
  standalone(file);
  return verifySnapshot(file, expected);
}

export function restoreLedger(dir, file, expected) {
  standalone(file);
  const stage = stageSnapshot(
    join(dir, "ledger.sqlite"),
    restorePrefix,
    lstatSync(file, { bigint: true }).size,
  );
  try {
    copyFileSync(file, stage.tmp, constants.COPYFILE_EXCL);
    const result = verifySnapshot(stage.tmp, expected);
    stage.publish();
    return result;
  } finally {
    stage.discard();
  }
}

const restorePrefix = ".qbx-restore-";
export function openNodeLedger(dir) {
  const file = join(dir, "ledger.sqlite");
  if (!present(file)) {
    check(
      !readdirSync(dir).some((name) => name.startsWith(restorePrefix)),
      "Interrupted restore. Retry restore before starting / 恢复已中断，请先重新恢复再启动",
    );
    check(
      sidecars.every((s) => !present(file + s)),
      "Missing ledger with SQLite side files / 存在 SQLite 辅助文件但缺少账本",
    );
  }
  return new Ledger(file);
}
