import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import {
  periods,
  forecasts,
  graphData,
  distribution,
  checkZip,
} from "../core/pulse.mjs";
import { UNIT, PERIOD, WINDOW } from "../core/network.mjs";

const rows = Array.from({ length: 65 }, (_, i) => ({
  height: 65 - i,
  bits: 12,
  time: 1000 - i * 10,
  miner: String(i % 8).repeat(64),
  amount: i === 0 ? 1 : null,
  hash: String(i).padStart(128, "0"),
}));
const stems = {
  miner: "QBX-Miner-0.5.0",
  node: "QBX-Node-0.5.0",
  core: "QBX-Core-0.6.0",
  contracts: "QBX-Core-0.7.0",
  server: "QBX-Server",
  lab: "QBX-Lab",
};

test("reward previews respect the last block of each epoch", () => {
  assert.equal(periods(0).difficulty.left, WINDOW);
  assert.equal(periods(WINDOW - 1).difficulty.left, 1);
  assert.equal(periods(WINDOW).difficulty.at, 2 * WINDOW);
  assert.equal(periods(PERIOD - 1).halving.at, PERIOD);
  assert.equal(periods(PERIOD).halving.done, 0);
  assert.deepEqual(
    forecasts(PERIOD - 1, 2).map((row) => row.subsidy),
    [50 * UNIT, 25 * UNIT],
  );
  const schedule = graphData([], "supply", 16);
  assert.equal(schedule[1].value, 10500000);
  assert.equal(schedule.at(-1).value, 20999999.9769);
  assert.equal(forecasts(schedule.at(-1).height, 1)[0].subsidy, 0);
});
test("charts handle genesis, sparse transfers, 64 intervals and grouped miners", () => {
  assert.deepEqual(graphData([], "volume", 16), []);
  assert.deepEqual(distribution([], 64), []);
  assert.deepEqual(graphData(rows.slice(0, 1), "interval", 16), []);
  assert.equal(graphData(rows, "volume", 16).at(-1).value, 1e-8);
  const points = graphData(rows, "interval", 64);
  assert.equal(points.length, 64);
  assert.equal(points[0].height, 2);
  assert.ok(points.every((p) => p.value === 10));
  const slices = distribution(rows, 32);
  assert.equal(slices.length, 5);
  assert.equal(slices.at(-1).address, null);
  assert.equal(slices.at(-1).blocks, 16);
  assert.equal(
    slices.reduce((sum, s) => sum + s.share, 0),
    100,
  );
  assert.throws(
    () => graphData([rows[0], rows[2]], "interval", 32),
    /Chain mismatch/,
  );
});
test("browser checksum comparison accepts every release and rejects modified bytes", async () => {
  for (const stem of Object.values(stems)) {
    const bytes = readFileSync("public/" + stem + ".zip");
    const [sha, name] = readFileSync("public/" + stem + ".sha256", "utf8")
      .trim()
      .split(/\s+/);
    assert.equal(name, stem + ".zip");
    assert.ok(bytes.length < 8000000);
    assert.ok(await checkZip(bytes, sha));
    bytes[10] ^= 1;
    assert.equal(await checkZip(bytes, sha), false);
  }
});
test("hosted and portable live dashboards and all download paths render in en and zh-CN", () => {
  const tmp = mkdtempSync(join(tmpdir(), "qbx-pulse-"));
  try {
    const outfile = join(tmp, "views.cjs");
    buildSync({
      stdin: {
        contents: `
      import {Pulse} from "./app/Pulse.jsx";
      export { fingerprint, camera } from "./app/Quantum.jsx";
      import App from "./app/page.jsx";
      export const initial = () => renderToStaticMarkup(<App/>);
      import {Downloads} from "./app/Downloads.jsx";
      export {guide} from "./app/Downloads.jsx";
      import {renderToStaticMarkup} from "react-dom/server";
      export function render(zh, localBuild, query, rows=[]){
        const props={zh,localBuild,t:(en,cn)=>zh?cn:en};
        const feed={tip:{height:rows[0]?.height||0,next:12,hash:rows[0]?.hash||"0".repeat(128)},rows,checkedAt:1,overview:{transfers:12345,blocksDay:0,transfersDay:0,dayVolume:"0",addresses:0,latest:[]}};
        return renderToStaticMarkup(query
        ? <Downloads {...props} query={query}/>
        : <Pulse {...props} feed={feed} online={true}/>)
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
    const { render, initial, fingerprint, camera, guide } = createRequire(import.meta.url)(outfile);
    verifyObserverCommands(guide);
    for (const degrees of [-36, 0, 36]) {
      const project = camera(degrees);
      assert.deepEqual(project(380,190,0), [380,190]);
      for (const x of [0,380,760]) for (const z of [-212,0,212])
        assert.ok(project(x,230,z).every(Number.isFinite));
    }
    assert.ok(camera(-36)(380,190,100)[0] < 380);
    assert.ok(camera(36)(380,190,100)[0] > 380);
    assert.deepEqual(camera(90)(490,120,90), camera(36)(490,120,90));
    const hash = Array.from({length:64}, (_, i) => (255-i).toString(16)).join("");
    assert.deepEqual(fingerprint(hash), Array.from({length:64}, (_, i) => 255-i));
    assert.deepEqual(fingerprint("0".repeat(128)), Array(64).fill(0));
    for (const invalid of ["123", null, undefined, "g".repeat(128), hash+"ff"])
      assert.equal(fingerprint(invalid), null);
    const shell = initial();
    assert.doesNotMatch(shell, /class="q-hash"/);
    assert.match(shell, /Dashboard/);
    assert.match(shell, /id="quantum-title"/);
    assert.match(shell, /class="q-lookup lx"/);
    assert.doesNotMatch(shell.split("<main").at(-1), /NaN|undefined|\p{Script=Han}/u);
    assert.equal(shell.match(/<strong[^>]*>—<\/strong>/g)?.length, 4);
    for (const zh of [false, true])
      for (const local of [false, true]) {
        const live = render(zh, local);
        assert.ok(live.includes(zh ? "等待第 1 个区块" : "Ready for block #1"));
        assert.ok(live.includes(zh ? "预计区块奖励" : "Projected rewards"));
        assert.match(live, /ML-DSA-87/);
        assert.ok(live.includes(zh ? "旋转区块指纹" : "Rotate block fingerprint"));
        assert.ok(live.includes(zh ? "重置视角" : "Reset view"));
        assert.ok(live.includes(zh ? "私有测试网浏览器" : "Private testnet explorer"));
        assert.ok(live.includes(zh ? "区块高度" : "Block height"));
        assert.match(live, /href="#explorer\/blocks"/);
        assert.match(live, /12,345/);
        assert.match(live, /class="q-hash" href="#protocol"/);
        const full = render(zh, local, null, rows);
        assert.match(full, /class="q-hash" href="#explorer\/65"/);
        assert.ok(full.includes(zh ? "最新区块" : "Latest blocks"));
        const dev = render(zh, local, "developers");
        for (const name of ["QBX-OpenAPI.json", "QBX-Recovery-Trials.txt", "QBX-Network-Rules.txt"])
          assert.equal(dev.includes('href="/' + name + '"'), !local);
        if (!local) {
          assert.ok(dev.includes(zh ? "本机接口" : "Local API"));
          assert.equal(dev.match(/<span>GET<\/span>/g)?.length, 7);
          assert.ok(dev.includes('dir="ltr"'));
          if (!zh) assert.doesNotMatch(dev, /\p{Script=Han}/u);
        }
        const paper = render(zh, local, "paper");
        assert.equal(paper.includes("20,999,999.9769"),!local);
        if (!local) {
          assert.ok(paper.includes(zh ? "发行计划" : "Issuance"));
          if (!zh) assert.doesNotMatch(paper,/\p{Script=Han}/u);
        }
        const browser = render(zh, local, "browser");
        const language = zh ? "zh-CN" : "en";
        assert.equal(
          browser.includes('href="/QBX-Studio.html?lang=' + language + '"'),
          !local,
        );
        assert.equal(browser.includes(zh ? "打开工作台" : "Open Studio"), !local);
        assert.ok(
          browser.includes(zh ? "核对收款地址" : "Check the destination"),
        );
        assert.match(browser, /href="#mining"/);
        for (const [id, stem] of Object.entries(stems)) {
          const html = render(zh, local, id);
          assert.equal(html.includes('href="/' + stem + '.zip"'), !local);
          assert.equal(html.includes('href="/' + stem + '.sha256"'), !local);
          const kit = !local && ["core","contracts"].includes(id);
          assert.equal(html.includes('href="/QBX-Private-Trials.txt"'), kit);
          assert.equal(html.includes('href="/QBX-Observer-Trials.txt"'), kit);
          assert.equal(html.includes('href="/QBX-Velocity-Trials.txt"'), kit);
          assert.equal(html.includes('href="/QBX-Recovery-Trials.txt"'), kit);
          assert.equal(html.includes('href="#downloads/paper"'), !local);
          if (!local && id === "lab") {
            assert.ok(html.includes("python3 QBX-Lab.zip"));
            assert.ok(html.includes("--trial cycles --dir ./cycles-7"));
            assert.ok(html.includes("python3 QBX-Lab.zip --verify"));
            assert.ok(html.includes("--trial-status ./cycles-7"));
            assert.ok(html.includes(zh?"测试结果与限制":"Test results and limits"));
            assert.ok(html.includes('href="/QBX-Lab-Trials.txt"'));
            assert.ok(html.includes(zh?"一键实验室":"One-command lab"));
            assert.ok(html.includes("http://127.0.0.1:48100/"));
          }
          if (!local && id === "server") for (const cmd of ["--preflight", "--setup", "--status"])
            assert.ok(html.includes("QBX-Server.zip " + cmd));
          if (kit) {
            assert.ok(html.includes(zh ? "极速模式" : "Velocity"));
            assert.ok(html.includes(zh ? "快速模式" : "Rapid"));
            assert.ok(html.includes(zh ? "测试回执一致性" : "Test receipt agreement"));
            assert.ok(html.includes("QBX_TRANSPORT=hybrid node qbx-observer.mjs --lab-test " + (id === "contracts" ? 7 : 6)));
            assert.ok(html.includes("QBX_OBSERVER=./observer-"));
            assert.ok(html.includes(zh ? "容量测试" : "Capacity test"));
            assert.ok(html.includes(zh ? "本机节点" : "Local nodes"));
            assert.ok(html.includes("QBX_TRANSPORT=hybrid node qbx"));
            assert.ok(html.includes(id==="contracts" ? "node api.mjs 7 demo/node1" : "node api.mjs 6 cluster/node1"));
          }
          if (!zh) assert.doesNotMatch(html, /\p{Script=Han}/u);
          if (!local)
            assert.ok(html.includes(zh ? "校验压缩包" : "Verify your ZIP"));
          if (local) assert.doesNotMatch(html, /href="\/QBX-[^"]+\.zip"/);
        }
      }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the field is rendered on-device without a download or a continuous animation loop", () => {
  const component = readFileSync("app/Quantum.jsx", "utf8");
  assert.match(component, /<canvas/);
  assert.doesNotMatch(component, /<img|<video|requestAnimationFrame|setInterval|fetch\(/);
  assert.match(component, /resize\.disconnect\(\)/);
  assert.doesNotMatch(readFileSync("scripts/release.py", "utf8"), /qbx-field/);
});

// Exercise both translations for every profile, transport and kit without running shell snippets.
function verifyObserverCommands(guide) {
  for (const [id, version] of [["core", 6], ["contracts", 7]]) {
    for (const profile of ["standard", "capacity", "rapid", "velocity"]) for (const hybrid of [true,false]) {
      const prefix = profile === "standard" ? "" : "QBX_PROFILE=" + profile + " ";
      const init = prefix + (hybrid ? "QBX_TRANSPORT=hybrid " : "");
      const network = "QBX-devnet-v" + version + (profile === "standard" ? "" : "-" + profile);
      const dir = version === 7 ? "demo" : profile === "standard" ? "cluster" : profile + "6";
      const file = "observer-" + version + "-" + profile + (hybrid ? "-hybrid" : "") + ".json";
      const commands = zh => guide((en,cn) => zh ? cn : en, id, false, profile, hybrid)
        .flatMap(([title, desc, command]) => {
          assert.equal(/\p{Script=Han}/u.test(title), zh);
          assert.equal(/\p{Script=Han}/u.test(desc), zh);
          return command;
        });
      const lines = commands(false);
      assert.deepEqual(lines, commands(true));
      assert.ok(lines.includes(prefix + "node monitor.mjs " + version + " " + dir + " 3 1000"));
      assert.equal(lines.some(s => s.includes(prefix + "node contract-kit.mjs demo capped")), version===7);
      assert.equal(lines.some(s => s.includes(prefix + "node portfolio.mjs demo/node1")), version===7);
      assert.ok(lines.includes(init + "node qbx-observer.mjs --lab-test " + version));
      const save = lines.find(text => text.includes("writeFileSync"));
      assert.ok(save.includes("'" + file + "'") && save.includes("flag:'wx'"));
      assert.deepEqual(JSON.parse(save.split("'").at(-2)), {
        network, requireHybrid:hybrid, members:[1,2,3].map(i => ({node:"node"+i, port:48100+i}))
      });
      const offset = lines.indexOf(save) + 1;
      assert.deepEqual(lines.slice(offset, offset+3), [2,3,1].map(n =>
        prefix + (n === 1 ? "QBX_OBSERVER=./" + file + " " : "") +
        "node api.mjs " + version + " " + dir + "/node" + n + " " + (48100+n)));
    }
  }
}
