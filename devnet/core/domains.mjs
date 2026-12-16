// Exact entry points only. This table neither registers domains nor configures
// DNS, wallet storage, RPC origins or peer discovery.
export const services = Object.freeze(
  [
    ["home", "qbxchain.org", "home"],
    ["explorer", "explorer.qbxchain.org", "live"],
    ["wallet", "wallet.qbxchain.org", "wallet"],
    ["mining", "mine.qbxchain.org", "mining"],
    ["docs", "docs.qbxchain.org", "network/guide"],
    ["testnet", "testnet.qbxchain.org", "network"],
    ["infrastructure", "qbx.network", "network/peers"],
  ].map(([key, host, route]) => Object.freeze({ key, host, route })),
);

export function defaultRoute(hostname, localBuild = false) {
  if (localBuild || typeof hostname !== "string") return "live";
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return services.find((service) => service.host === host)?.route ?? "live";
}

// An explicit fragment always wins, including existing deep links and receipts.
// Navigation stays on the current origin so it cannot change the active wallet.
export function entryRoute({ hostname, hash }, localBuild = false) {
  const fallback = defaultRoute(hostname, localBuild);
  try {
    return decodeURIComponent(hash.slice(1)) || fallback;
  } catch {
    return fallback;
  }
}
