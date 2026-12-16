import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildSync } from "esbuild";
import { defaultRoute, entryRoute, services } from "../core/domains.mjs";

const expected = new Map([
  ["qbxchain.org", "home"],
  ["explorer.qbxchain.org", "live"],
  ["wallet.qbxchain.org", "wallet"],
  ["mine.qbxchain.org", "mining"],
  ["docs.qbxchain.org", "network/guide"],
  ["testnet.qbxchain.org", "network"],
  ["qbx.network", "network/peers"],
]);

test("all seven domain roots have exact entry routes and the local node always opens the live view", () => {
  assert.deepEqual(
    services.map(({ host, route }) => [host, route]),
    [...expected],
  );
  for (const [host, route] of expected) {
    const url = new URL("https://" + host + "/?lang=zh-CN");
    assert.equal(entryRoute(url), route);
    assert.equal(defaultRoute(host.toUpperCase() + "."), route);
    assert.equal(entryRoute(url, true), "live");
    assert.equal(entryRoute({ hostname: host, hash: "#%ZZ" }), route);
  }
  for (const name of [
    "qbx-testnet.example.invalid",
    "localhost",
    "127.0.0.1",
    "other.example",
    "qbxchain.com",
    "wallet.qbxchain.org.example",
    "myqbxchain.org",
    "sub.docs.qbxchain.org",
  ])
    assert.equal(defaultRoute(name), "live");
});

test("domain entry leaves receipts, deep links, locale selection and the Core explorer intact", () => {
  for (const [host] of expected)
    for (const path of [
      "live/core",
      "network/guide",
      "domains",
      "explorer/12",
      "wallet",
      "downloads/server",
    ]) {
      const url = new URL(
        "https://" + host + "/?lang=en#" + encodeURIComponent(path),
      );
      for (const local of [false, true])
        assert.equal(entryRoute(url, local), path);
      assert.equal(url.search, "?lang=en");
    }
});

test("the English and Simplified Chinese directories route within the current site and never link to an unverified origin", () => {
  const tmp = mkdtempSync(join(tmpdir(), "qbx-directory-"));
  try {
    const outfile = join(tmp, "build.cjs");
    buildSync({
      stdin: {
        contents: `
        import {Domains} from "./app/Domains.jsx";
        import {renderToStaticMarkup} from "react-dom/server";
        export function view(zh,standalone){
          return renderToStaticMarkup(<Domains t={(a,b)=>zh?b:a} standalone={standalone} />);
        }`,
        loader: "jsx",
        resolveDir: process.cwd(),
      },
      platform: "node",
      bundle: true,
      jsx: "automatic",
      format: "cjs",
      outfile,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    const { view } = createRequire(import.meta.url)(outfile);
    for (const zh of [false, true])
      for (const standalone of [false, true]) {
        const html = view(zh, standalone);
        assert.ok(html.includes(zh ? "QBX 域名" : "QBX domains"));
        assert.ok(html.includes(zh ? "尚待验证" : "awaiting verification"));
        assert.ok(html.includes(standalone ? "<h1" : "<h2"));
        assert.doesNotMatch(
          html,
          /href="(?!#)|qbxchain\.com|target=|dir="rtl"/,
        );
        const links = Array.from(
          html.matchAll(
            /<a href="#([^"]+)"[^>]*>.*?<bdi dir="ltr">([^<]+)<\/bdi>/g,
          ),
          (m) => [m[2], m[1]],
        );
        assert.deepEqual(links, [...expected]);
      }
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
});
