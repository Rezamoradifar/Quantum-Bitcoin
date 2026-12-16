import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

// Use the actual browser components for both the hosted and standalone builds.
test("navigation, example topology, request QR and server guides render in both languages", () => {
  const temp = mkdtempSync(join(tmpdir(), "qbx-views-"));
  try {
    const outfile = join(temp, "render.cjs");
    buildSync({
      stdin: {
        contents: `
 import {Station, PeerDiagram, RequestCode, Contacts} from "./app/Station.jsx";
 import {example} from "./core/example.mjs";
 import {readReport} from "./core/station.mjs";
 import {renderToStaticMarkup} from "react-dom/server";
 export function render(zh,localBuild){
  const t=(en,cn)=>zh?cn:en;
  const props={t,zh,localBuild,Title:({title})=><h1>{title}</h1>,Notice:({children})=><span>{children}</span>,CopyValue:({value})=><code>{value}</code>};
  const sample=readReport(JSON.stringify(example));
  return renderToStaticMarkup(<>
    <Station {...props} query="guide"/>
    <Station {...props} query="peers"/>
    <PeerDiagram t={t} sample={sample}/>
    <RequestCode {...props} address={"a".repeat(64)} normalizeNumber={x=>x}/>
    <Contacts {...props} book={{entries:[],broken:false}}/>
  </>)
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
    const { render } = createRequire(import.meta.url)(outfile);
    for (const local of [false, true]) {
      const en = render(false, local),
        zh = render(true, local);
      assert.match(en, /View test example/);
      assert.match(en, /Peer connections/);
      assert.match(en, /Requested QBX/);
      assert.match(en, /Address book/);
      assert.doesNotMatch(en, /\p{Script=Han}/u);
      assert.match(zh, /查看测试示例/);
      assert.match(zh, /节点连接/);
      assert.match(zh, /请求金额/);
      assert.match(zh, /地址簿/);
      for (const html of [en, zh]) {
        assert.equal(html.includes('href="/QBX-Server.zip"'), !local);
        assert.equal(html.includes("QBX-Server.zip --report peers.json"), true);
        const diagram = html
          .split('<div class="topology">')[1]
          .split("</svg>")[0];
        assert.equal((diagram.match(/<line /g) || []).length, 2);
        assert.equal((diagram.match(/<circle /g) || []).length, 3);
        assert.doesNotMatch(html, /\p{Script=Arabic}|dir="rtl"/u);
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
