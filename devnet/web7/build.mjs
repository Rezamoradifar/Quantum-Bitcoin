import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { resolve, join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
const base = resolve(import.meta.dirname, "..");
const dst = resolve(process.argv[2] || join(base, "dist/web7"));
const str = (f) => readFileSync(join(base, f), "utf8");
mkdirSync(dst, { recursive: true });
for (const [src, file] of [
  ["site.jsx", "site.js"],
  ["proof.mjs", "proof.js"],
  ["site.css", "site.css"],
]) {
  await build({
    absWorkingDir: base,
    entryPoints: ["web7/" + src],
    outfile: join(dst, file),
    bundle: true,
    minify: true,
    jsx: "automatic",
    external: src.endsWith("css") ? ["/*"] : [],
    legalComments: "inline",
    target: "es2022",
  });
}
for (const [s, d] of [
  ["app/type/qbx-signal.woff", "qbx-signal.woff"],
  ["app/type/dm-mono.woff2", "dm-mono.woff2"],
  [
    "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2",
    "manrope.woff2",
  ],
  ...[
    "favicon.svg",
    "qbx-medallion.webp",
    "QBX-Core-0.7.0.zip",
    "QBX-Core-0.7.0.sha256",
    "QBX-Studio.html",
  ].map((n) => ["public/" + n, n]),
]) {
  copyFileSync(join(base, s), join(dst, d));
}
copyFileSync(join(base, "web7/portal.html"), join(dst, "portal.html"));
const studio = join(dst, "QBX-Studio.html");
writeFileSync(
  studio,
  readFileSync(studio, "utf8")
    .replaceAll("demo/node", "sandbox7/node")
    .replaceAll("sandbox demo", "sandbox sandbox7"),
);
let notes = [
  "@noble/hashes",
  "@noble/post-quantum",
  "@noble/curves",
  "react",
  "react-dom",
  "scheduler",
  "lucide-react",
  "qrcode.react",
  "@fontsource-variable/manrope",
].map((name) => name + "\n" + str("node_modules/" + name + "/LICENSE"));
notes.push(str("app/type/DM-Mono-OFL.txt"));
writeFileSync(join(dst, "NOTICE.txt"), notes.join("\n\n").replace(/ \(https:\/\/(?:www\.)?github\.com\/googlefonts\/[\w-]+\)/g, ""));
const integrity = (f) =>
  "sha384-" +
  createHash("sha384")
    .update(readFileSync(join(dst, f)))
    .digest("base64");
writeFileSync(
  join(dst, "index.html"),
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#090a09"><meta name="referrer" content="no-referrer"><meta name="description" content="Quantum Bitcoin · Core 0.7 testnet. Track blocks and network status."><title>QBX · Quantum Bitcoin</title><link rel="icon" href="/favicon.svg"><link rel="preload" as="font" type="font/woff2" crossorigin href="/manrope.woff2"><link rel="stylesheet" href="/site.css" integrity="' +
    integrity("site.css") +
    '"></head><body><div id="root"></div><noscript>Enable JavaScript to view QBX. 请启用 JavaScript。</noscript><script src="/site.js" integrity="' +
    integrity("site.js") +
    '" defer></script></body></html>',
);

execFileSync("python3", [join(base, "web7/paper/paper.py"), dst]);
execFileSync(process.execPath, [join(base, "web7/search/render.mjs"), dst]);
