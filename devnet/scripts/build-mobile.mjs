// Fixed local node module plus an independent, single-file phone wallet.
// No network or browser storage permission is needed by the standalone file.
import { buildSync } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("base64");

export function mobileFiles() {
  const bundle = (entry, format) => buildSync({
    absWorkingDir: root, entryPoints: ["node/mobile/" + entry], bundle: true,
    minify: true, platform: "browser", target: "es2022", format, write: false,
    legalComments: "inline", charset: "utf8", tsconfigRaw: { compilerOptions: { alwaysStrict: true } },
  }).outputFiles[0].text;
  const signer = bundle("signer.js", "esm");
  const code = bundle("offline.js", "iife").trimEnd();
  const page = readFileSync(join(root, "node/mobile/offline.html"), "utf8");
  const css = page.match(/<style>([\s\S]*?)<\/style>/)[1];
  if (/<\/script/i.test(code)) throw Error("Unexpected script end");
  const policy = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
    "script-src 'sha256-" + sha(code) + "'", "style-src 'sha256-" + sha(css) + "'",
  ].join("; ");
  const html = page
    .replace('<html lang="en"', '<html data-portable lang="en"')
    .replace('<meta charset="utf-8">', '$&\n  <meta http-equiv="Content-Security-Policy" content="' + policy + '">')
    .replace('<script type="module" src="/offline.js"></script>', "")
    .replace("</body>", () => "  <script>" + code + "</script>\n</body>");
  if (html.includes(" src=") || !html.includes("data-portable") || !html.includes(policy))
    throw Error("Unexpected portable wallet template");
  return { signer, html };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dest = resolve(process.argv[2]);
  const { signer, html } = mobileFiles();
  mkdirSync(join(dest, "web"), {recursive:true});
  writeFileSync(join(dest, "web/signer.js"), signer);
  writeFileSync(join(dest, "QBX-Offline-Wallet.html"), html);
}
