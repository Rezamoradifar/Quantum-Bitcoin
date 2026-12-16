import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const asset = (filename) => readFileSync(new URL("../node/mobile/" + filename, import.meta.url));

test("local app manifests share an identity and use only packaged bilingual assets", () => {
  for (const lang of ["en", "zh-CN"]) {
    const file = lang === "en" ? "manifest.webmanifest" : "manifest-zh-CN.webmanifest";
    const manifest = JSON.parse(asset(file));
    assert.equal(manifest.lang, lang);
    assert.equal(manifest.dir, "ltr");
    assert.equal(manifest.display, "standalone");
    assert.deepEqual([manifest.id, manifest.scope, manifest.start_url], ["/", "/", "/"]);
    assert.deepEqual(manifest.shortcuts.map((entry) => entry.url), ["/#wallet", "/#explorer"]);
    assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ["192x192", "512x512", "512x512"]);
    assert.equal(manifest.icons.at(-1).purpose, "maskable");
    for (const icon of manifest.icons) {
      assert.match(icon.src, /^\/[a-z0-9-]+\.png$/);
      const png = asset(icon.src.slice(1));
      assert.equal(png.toString("ascii", 1, 4), "PNG");
      assert.equal(png.readUInt32BE(16) + "x" + png.readUInt32BE(20), icon.sizes);
    }
    assert.doesNotMatch(JSON.stringify(manifest), /\p{Script=Arabic}|https?:/u);
  }
  for (const file of ["offline.html", "offline.js", "draft.js", "signer.js"]) {
    assert.doesNotMatch(asset(file).toString(), /\p{Script=Arabic}|https?:|dir="rtl"/u);
  }
});

test("only fixed offline help assets enter the cache, no API or transaction is intercepted", async () => {
  const events = {}, stored = [], origin = "http://127.0.0.1:3005";
  let online = true;
  runInNewContext(asset("sw.js").toString(), {
    self: {
      location: { origin },
      addEventListener(type, cb) { events[type] = cb; },
    },
    URL,
    Request: class extends Request {
      constructor(path, options) { super(new URL(path, origin), options); }
    },
    caches: {
      async open() { return { addAll(requests) { stored.push(...requests); } }; },
      async match(path) {
        assert.equal(path, "/offline.html");
        return "offline guide";
      },
    },
    async fetch() {
      if (!online) throw Error("offline");
      return new Response("denied", { status: 403 });
    },
  });
  let work;
  events.install({ waitUntil(task) { work = task; } });
  await work;
  assert.deepEqual(stored.map((r) => r.url), [origin + "/offline.html", origin + "/offline.js", origin + "/draft.js", origin + "/signer.js"]);
  for (const request of stored) {
    assert.equal(request.credentials, "omit");
    assert.equal(request.redirect, "error");
  }
  function visit(path, method = "GET", mode = "navigate") {
    let result;
    events.fetch({
      request: { url: new URL(path, origin).href, mode, method },
      respondWith(task) { result = task; },
    });
    return result;
  }
  assert.equal((await visit("/")).status, 403);
  online = false;
  assert.equal(await visit("/?lang=zh-CN"), "offline guide");
  for (const path of ["/api/chain?account=test", "/api/core-view", "/api/peer-status",
    "/balance/test", "/chain", "/block", "/status", "/app.js", "http://localhost:3006/"]) {
    for (const mode of ["navigate", "cors"]) {
      assert.equal(visit(path, "GET", mode), undefined);
      assert.equal(visit(path, "POST", mode), undefined);
    }
  }
  assert.equal(visit("/", "POST"), undefined);
  assert.equal(visit("/", "GET", "cors"), undefined);
  assert.equal(stored.length, 4);
});

test("service worker upgrade keeps unrelated caches and serves offline modules through node restart", async () => {
  const events = {}, names = new Map([["qbx-v5-offline-1", new Map()], ["qbx-v5-offline-3", new Map()], ["qbx-v5-offline-4", new Map()], ["other", new Map()]]);
  const origin = "http://127.0.0.1:3005";
  let claimed = 0, up = true, requests = 0;
  runInNewContext(asset("sw.js").toString(), {
    self: {
      location: { origin }, clients: { async claim() { claimed++; } },
      addEventListener(type, cb) { events[type] = cb; },
    },
    URL,
    Request: class extends Request {
      constructor(path, options) { super(new URL(path, origin), options); }
    },
    caches: {
      async keys() { return Array.from(names.keys()); },
      async delete(key) { return names.delete(key); },
      async open(key) {
        const cache = new Map();
        names.set(key, cache);
        return { addAll(items) {
          for (const item of items) {
            const path = new URL(item.url).pathname;
            cache.set(path, asset(path.slice(1)).toString());
          }
        } };
      },
      async match(path, { cacheName }) { return names.get(cacheName).get(path); },
    },
    async fetch() { requests++; if (!up) throw Error("offline"); return "online"; },
  });
  const lifecycle = (name) => {
    let promise;
    events[name]({ waitUntil(task) { promise = task; } });
    return promise;
  };
  await lifecycle("install");
  await lifecycle("activate");
  assert.equal(claimed, 1);
  assert.deepEqual([...names.keys()], ["other", "qbx-v5-offline-5"]);
  const visit = (path, destination = "document", method = "GET") => {
    let result;
    events.fetch({
      request: { url: new URL(path, origin).href, mode: destination === "document" ? "navigate" : "cors", destination, method },
      respondWith(task) { result = task; },
    });
    return result;
  };
  assert.equal(await visit("/"), "online");
  up = false;
  assert.equal(await visit("/?lang=zh-CN"), asset("offline.html").toString());
  for (const path of ["/offline.js", "/draft.js", "/signer.js"]) {
    assert.equal(await visit(path, "script"), asset(path.slice(1)).toString());
    assert.equal(visit(path + "?private=1", "script"), undefined);
    assert.equal(visit(path, "script", "POST"), undefined);
    assert.equal(visit(path), undefined);
  }
  assert.equal(visit("/api/chain", "script"), undefined);
  up = true;
  assert.equal(await visit("/"), "online");
  assert.equal(requests, 3);
  assert.equal(names.get("qbx-v5-offline-5").size, 4);
});
