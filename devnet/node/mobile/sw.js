// The wallet, API, ledger, requests with user input and all writes stay online.
// Cache static code only. No backups, signatures, drafts or passwords.
const PREFIX = "qbx-v5-offline-";
const CACHE = PREFIX + "5";
const HELP = "/offline.html";
const SCRIPTS = ["/offline.js", "/draft.js", "/signer.js"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([HELP, ...SCRIPTS].map((path) =>
      new Request(path, { cache: "no-store", credentials: "omit", redirect: "error" })
    ));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/" && request.mode === "navigate") {
    // Preserve all server responses, including access denials and other errors.
    event.respondWith(fetch(request).catch(() =>
      caches.match(HELP, { cacheName: CACHE })
    ));
  } else if (SCRIPTS.includes(url.pathname) && !url.search && request.destination === "script") {
    event.respondWith(caches.match(url.pathname, { cacheName: CACHE }).then(
      (res) => res || fetch(request)
    ));
  }
});
