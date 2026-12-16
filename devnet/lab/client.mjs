// The same read-only client runs in Node and in a same-origin local dashboard.
export function createClient(origin = globalThis.location?.origin) {
  const match = typeof origin === "string" && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin);
  if (!match || Number(match[1]) > 65535) throw Error("local_origin_required");
  async function get(path) {
    const response = await fetch(origin + "/v1/" + path, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      mode: "same-origin",
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error), { status: response.status });
    return data;
  }
  function lookup(route, value, suffix = "") {
    if (typeof value !== "string" || !/^[a-zA-Z0-9:]{1,100}$/.test(value))
      throw Error("invalid_identifier");
    return get(route + "/" + value + suffix);
  }
  return Object.freeze({
    status: () => get("status"),
    tip: () => get("tip"),
    overview: () => get("overview"),
    block(height) {
      if (!Number.isSafeInteger(height) || height < 1) throw Error("invalid_height");
      return get("blocks/" + height);
    },
    receipt: (id) => lookup("receipts", id),
    balance: (address) => lookup("balances", address),
    portfolio(address, cursor = null) {
      if (cursor !== null && (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,480}$/.test(cursor)))
        throw Error("invalid_cursor");
      return lookup("portfolio", address, cursor === null ? "" : "?cursor=" + cursor);
    },
  });
}
