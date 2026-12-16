import {
  apply,
  blank,
  genesis,
  NETWORK,
  nextBits,
  parties,
  requireRule,
  validAddress,
  WINDOW,
} from "./network.mjs";
const summary =
  "height,hash,time,bits,work,supply,miner,txid,sender,recipient,amount";
export async function head(db) {
  const r = await db
    .prepare(
      "SELECT height,hash,time,bits,work,supply FROM blocks ORDER BY height DESC LIMIT 1",
    )
    .first();
  if (!r) return genesis();
  const first =
    r.height % WINDOW === 0
      ? await db
          .prepare("SELECT time FROM blocks WHERE height=?")
          .bind(r.height - WINDOW + 1)
          .first()
      : null;
  return { ...r, next: nextBits(r.height, r, first?.time) };
}
export async function commit(db, b) {
  requireRule(b && typeof b === "object" && !Array.isArray(b), "Invalid block");
  const tip = await head(db);
  const addresses = parties(b);
  const sql =
    "SELECT address,balance,nonce FROM accounts WHERE address IN (" +
    addresses.map(() => "?").join(",") +
    ")";
  const { results } = await db
    .prepare(sql)
    .bind(...addresses)
    .all();
  const {
    head: h,
    changed,
    sender,
    id,
  } = apply(
    b,
    tip,
    new Map(
      results.map((r) => [r.address, { balance: r.balance, nonce: r.nonce }]),
    ),
  );
  // A unique height is the compare-and-swap guard. D1 rolls back the entire batch on a race.
  const statements = [
    db
      .prepare(
        "INSERT INTO blocks (" +
          summary +
          ",body) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        h.height,
        h.hash,
        h.time,
        h.bits,
        h.work,
        h.supply,
        b.miner,
        id,
        sender,
        b.tx?.to ?? null,
        b.tx?.amount ?? null,
        JSON.stringify(b),
      ),
  ];
  for (const [a, s] of changed)
    statements.push(
      db
        .prepare(
          "INSERT INTO accounts(address,balance,nonce) VALUES(?,?,?) ON CONFLICT(address) DO UPDATE SET balance=excluded.balance,nonce=excluded.nonce",
        )
        .bind(a, s.balance, s.nonce),
    );
  try {
    await db.batch(statements);
  } catch (e) {
    if ((await head(db)).height >= h.height) throw Error("Stale block");
    throw e;
  }
  return { hash: h.hash, height: h.height, txid: id };
}
// Explorer volume can exceed the supply as units circulate. Split each amount
// before aggregation to keep both columns exact in SQLite and the JS driver.
const exactSum = (name, where = "1") =>
  "COALESCE(SUM(CASE WHEN " +
  where +
  " THEN amount/100000000 END),0) AS " +
  name +
  "Whole, " +
  "COALESCE(SUM(CASE WHEN " +
  where +
  " THEN amount%100000000 END),0) AS " +
  name +
  "Rest";
function total(row, name) {
  const high = row[name + "Whole"],
    low = row[name + "Rest"];
  requireRule(
    Number.isSafeInteger(high) && Number.isSafeInteger(low),
    "Limit exceeded",
  );
  return String(BigInt(high) * 100000000n + BigInt(low));
}
async function addressSummary(db, a, tip) {
  const r = await db
    .prepare(
      "SELECT COUNT(*) AS events,MIN(height) AS earliest,MAX(height) AS latest," +
        "COUNT(CASE WHEN miner=?1 THEN 1 END) AS mined,COUNT(CASE WHEN recipient=?1 THEN 1 END) AS incoming," +
        "COUNT(CASE WHEN sender=?1 THEN 1 END) AS outgoing," +
        exactSum("sent", "sender=?1") +
        ", " +
        exactSum("received", "recipient=?1") +
        " FROM blocks WHERE height<=?2 AND (miner=?1 OR sender=?1 OR recipient=?1)",
    )
    .bind(a, tip.height)
    .first();
  return {
    events: r.events,
    earliest: r.earliest,
    latest: r.latest,
    mined: r.mined,
    incoming: r.incoming,
    outgoing: r.outgoing,
    sent: total(r, "sent"),
    received: total(r, "received"),
  };
}
const windowStart = () => Math.floor(Date.now() / 1000) - 86400;
// A single completed, immutable snapshot per database binding. Always read
// the canonical tip first. Never share an in-flight query across requests.
const liveCache = new WeakMap();
async function dashboard(db, tip, cutoff = windowStart()) {
  const r = await db
    .prepare(
      "SELECT COUNT(txid) AS transfers,COUNT(CASE WHEN time>?1 THEN 1 END) AS blocksDay, COUNT(CASE WHEN txid IS NOT NULL AND time>?1 THEN 1 END) AS transfersDay, " +
        exactSum("day", "time>?1") +
        " FROM blocks WHERE height<=?2",
    )
    .bind(cutoff, tip.height)
    .first();
  // A commit can land between reading the tip and reading accounts. Count
  // distinct participants at the selected height only on that uncommon path.
  const accounts = await db
    .prepare(
      "SELECT CASE WHEN COALESCE((SELECT MAX(height) FROM blocks),0)=?1 " +
        "THEN (SELECT COUNT(*) FROM accounts) ELSE (SELECT COUNT(*) FROM (" +
        "SELECT miner FROM blocks WHERE height<=?1 UNION " +
        "SELECT recipient FROM blocks WHERE height<=?1 AND recipient IS NOT NULL UNION " +
        "SELECT sender FROM blocks WHERE height<=?1 AND sender IS NOT NULL)) END AS n",
    )
    .bind(tip.height)
    .first();
  const latest = await db
    .prepare(
      "SELECT " +
        summary +
        " FROM blocks WHERE height<=? AND txid IS NOT NULL ORDER BY height DESC LIMIT 6",
    )
    .bind(tip.height)
    .all();
  return {
    transfers: r.transfers,
    blocksDay: r.blocksDay,
    transfersDay: r.transfersDay,
    dayVolume: total(r, "day"),
    addresses: accounts.n,
    latest: latest.results,
  };
}

export async function read(db, q) {
  const tip = await head(db);
  const out = { network: NETWORK, tip };
  if (q.get("view") === "live") {
    // Reuse a matching tip for five-second checks. The UI requests a full
    // snapshot at least once per minute for the rolling time window.
    if (q.get("known") === tip.hash) return { ...out, unchanged: true };
    const cutoff = windowStart();
    const previous = liveCache.get(db);
    if (previous?.hash === tip.hash && previous.height === tip.height &&
        previous.cutoff === cutoff) {
      return { ...out, ...JSON.parse(previous.body) };
    }
    const overview = await dashboard(db, tip, cutoff);
    const { results } = await db
      .prepare(
        "SELECT " +
          summary +
          " FROM blocks WHERE height<=? ORDER BY height DESC LIMIT 65",
      )
      .bind(tip.height)
      .all();
    const body = JSON.stringify({ overview, rows: results });
    liveCache.set(db, { height: tip.height, hash: tip.hash, cutoff, body });
    return { ...out, ...JSON.parse(body) };
  }
  if (q.has("after")) {
    const after = Number(q.get("after"));
    requireRule(Number.isSafeInteger(after) && after >= 0, "Invalid height");
    const page = (
      await db
        .prepare(
          "SELECT body FROM blocks WHERE height>? AND height<=? ORDER BY height LIMIT 24",
        )
        .bind(after, tip.height)
        .all()
    ).results;
    return { ...out, blocks: page.map((r) => JSON.parse(r.body)) };
  }
  if (q.get("view") === "metrics") {
    const { results } = await db
      .prepare(
        "SELECT height,time,bits,amount FROM blocks WHERE height<=? ORDER BY height DESC LIMIT 65",
      )
      .bind(tip.height)
      .all();
    return { ...out, samples: results };
  }
  if (q.get("view") === "leaders") {
    const miners = await db
      .prepare(
        "SELECT miner AS address, COUNT(*) AS blocks, MAX(height) AS latest FROM blocks WHERE height<=? GROUP BY miner ORDER BY blocks DESC,miner LIMIT 20",
      )
      .bind(tip.height)
      .all();
    const accounts = await db
      .prepare(
        "SELECT address,balance,nonce FROM accounts ORDER BY balance DESC,address LIMIT 20",
      )
      .all();
    return { ...out, miners: miners.results, accounts: accounts.results };
  }
  if (q.get("view") === "overview") out.overview = await dashboard(db, tip);
  const wallet = q.get("account"),
    query = (q.get("q") || "").trim().toLowerCase(),
    before = Number(q.get("before") || tip.height + 1);
  requireRule(Number.isSafeInteger(before) && before >= 0, "Invalid height");
  async function balance(a) {
    requireRule(validAddress(a), "Invalid address");
    return (
      (await db
        .prepare("SELECT balance,nonce FROM accounts WHERE address=?")
        .bind(a)
        .first()) ?? blank()
    );
  }
  if (wallet) out.account = { address: wallet, ...(await balance(wallet)) };
  let filter = "",
    values = [Math.min(before, tip.height + 1)];
  if (query) {
    if (/^[0-9]{1,14}$/.test(query)) {
      filter = " AND height=?";
      values.push(Number(query));
    } else if (validAddress(query)) {
      const tx =
        q.get("kind") === "address"
          ? null
          : await db
              .prepare("SELECT height FROM blocks WHERE txid=?")
              .bind(query)
              .first();
      if (tx) {
        filter = " AND height=?";
        values.push(tx.height);
      } else if (q.get("kind") === "tx") {
        return { ...out, rows: [], more: false };
      } else {
        out.lookup = {
          address: query,
          ...(await balance(query)),
          ...(q.get("summary") === "1"
            ? { stats: await addressSummary(db, query, tip) }
            : {}),
        };
        switch (q.get("role")) {
          case "sent":
            filter = " AND sender=?";
            values.push(query);
            break;
          case "received":
            filter = " AND recipient=?";
            values.push(query);
            break;
          case "mined":
            filter = " AND miner=?";
            values.push(query);
            break;
          default:
            filter = " AND (miner=? OR sender=? OR recipient=?)";
            values.push(query, query, query);
        }
      }
    } else if (/^[a-f0-9]{128}$/.test(query)) {
      filter = " AND hash=?";
      values.push(query);
    } else throw Error("Invalid search");
  } else if (q.get("view") === "transfers") {
    filter = " AND txid IS NOT NULL";
  }
  const { results } = await db
    .prepare(
      "SELECT " +
        summary +
        " FROM blocks WHERE height<?" +
        filter +
        " ORDER BY height DESC LIMIT 11",
    )
    .bind(...values)
    .all();
  out.rows = results.slice(0, 10);
  out.more = results.length > 10;
  if (query && results.length === 1 && !out.lookup) {
    out.block = JSON.parse(
      (
        await db
          .prepare("SELECT body FROM blocks WHERE height=?")
          .bind(results[0].height)
          .first()
      ).body,
    );
  }
  return out;
}
