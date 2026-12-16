import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const text = (path) => readFileSync(path, "utf8");
test("Every bilingual UI message supplies an English and Simplified Chinese string", () => {
  let total = 0;
  for (const path of [
    "app/page.jsx",
    "app/Station.jsx",
    "app/LedgerView.jsx",
    "app/Downloads.jsx",
    "app/CorePaper.jsx",
    "app/DeveloperGuide.jsx",
    "app/Pulse.jsx",
    "app/Quantum.jsx",
    "app/CoreExplorer.jsx",
    "app/Domains.jsx",
  ]) {
    const file = ts.createSourceFile(
      path,
      text(path),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JSX,
    );
    let paired = 0;
    function check(node) {
      if (ts.isCallExpression(node) && node.expression.getText(file) === "t") {
        const [a, b] = node.arguments;
        assert.equal(node.arguments.length, 2);
        assert.ok(ts.isStringLiteral(a) && ts.isStringLiteral(b));
        const en = a.text,
          zh = b.text;
        assert.doesNotMatch(en, /\p{Script=Han}/u);
        if (
          /[A-Za-z]/.test(en) &&
          !["JSON", "/QBX-Protocol.txt"].includes(en)
        ) {
          assert.match(zh, /\p{Script=Han}/u, en);
          paired++;
        }
      }
      ts.forEachChild(node, check);
    }
    check(file);
    total += paired;
    assert.ok(
      paired >=
        (path === "app/Station.jsx"
          ? 90
          : path === "app/LedgerView.jsx"
            ? 75
            : path === "app/page.jsx" ? 160 : path === "app/Domains.jsx" ? 18 : path === "app/Quantum.jsx" ? 10 : 35),
      path + " " + paired,
    );
  }
  assert.ok(total >= 340);
});
test("Website, local UI, install guide and protocol expose only the supported written languages", () => {
  for (const name of [
    "app/page.jsx",
    "app/Station.jsx",
    "core/station.mjs",
    "app/LedgerView.jsx",
    "app/Downloads.jsx",
    "app/CorePaper.jsx",
    "app/DeveloperGuide.jsx",
    "app/Pulse.jsx",
    "app/CoreExplorer.jsx",
    "app/Domains.jsx",
    "core/explorer.mjs",
    "app/explorer.css",
    "app/pulse.css",
    "app/quantum.css",
    "app/Quantum.jsx",
    "app/core-explorer.css",
    "app/domains.css",
    "core/domains.mjs",
    "core/core-view.mjs",
    "core/pulse.mjs",
    "app/layout.tsx",
    "app/globals.css",
    "node/desktop.jsx",
    "node/README.md",
    "node/MINING.md",
    "public/QBX-Protocol.txt",
    "public/QBX-Protocol-zh-CN.txt",
  ]) {
    assert.doesNotMatch(
      text(name),
      /\p{Script=Arabic}|Vazirmatn|dir="rtl"/iu,
      name,
    );
  }
  assert.match(text("node/README.md"), /简体中文使用指南/);
  assert.match(text("public/QBX-Protocol-zh-CN.txt"), /工作量证明/);
  assert.match(text("app/layout.tsx"), /<html lang="en">/);
});

test("Non-ASCII protocol and test downloads declare UTF-8 for plain-text viewers", () => {
  for (const path of [
    "public/QBX-Protocol.txt",
    "public/QBX-Protocol-zh-CN.txt",
    "public/QBX-Core-0.6.0-tests.txt",
    "public/QBX-Private-Trials.txt",
    "public/QBX-Observer-Trials.txt",
    "public/QBX-Velocity-Trials.txt",
    "public/QBX-Recovery-Trials.txt",
    "public/QBX-Network-Rules.txt",
  ]) {
    const data = text(path);
    if (/[^\x00-\x7f]/.test(data))
      assert.equal(data.charCodeAt(0), 0xfeff, path);
    assert.doesNotMatch(data, /\ufffd|\p{Script=Arabic}/u);
  }
});
