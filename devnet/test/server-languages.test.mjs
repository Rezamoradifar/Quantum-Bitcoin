import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

// Execute the component in the actual page module using React's server renderer.
test("Linux launcher controls and instructions render in English and Simplified Chinese", () => {
  const tmp = mkdtempSync(join(tmpdir(), "qbx-render-"));
  try {
    const outfile = join(tmp, "view.cjs");
    buildSync({
      stdin: {
        contents:
          readFileSync("app/page.jsx", "utf8") +
          `
   import { Transaction, Latest } from "./LedgerView";
   export function review(zh){
      const t=(en,cn)=>zh?cn:en;
      const active={address:"a".repeat(64)},other={address:"b".repeat(64)};
      const tip={height:3,hash:"c".repeat(128),next:12};
      const feed={tip, account:{address:active.address, balance:25000000, nonce:0}};
      const row={time:15000000,height:3,hash:tip.hash,miner:active.address,sender:active.address,recipient:other.address,amount:25000000,txid:"d".repeat(64)};
      const block={height:3,prev:"e".repeat(128),miner:active.address,time:15000000,tx:{nonce:0},nonce:0,bits:12};
      return renderToStaticMarkup(<Context.Provider value={{t,zh,tip,feed,active,all:[active,other],explain:x=>x}}>
        <SecurityChecks/><WalletPage/><Explorer query=""/><BlockDetail row={row} block={block}/>
        <Latest t={t} tip={tip} rows={[row]} transfers={[row]}/>
        <Transaction t={t} tip={tip} row={row} block={block} CopyValue={CopyValue} Notice={Notice} save={save}/>
      </Context.Provider>);
   }` +
          '\nimport { renderToStaticMarkup } from "react-dom/server"; export function kit(lang){return renderToStaticMarkup(<ServerBundle t={(en,zh)=>lang==="zh-CN"?zh:en}/>)}',
        resolveDir: join(process.cwd(), "app"),
        loader: "jsx",
      },
      jsx: "automatic",
      platform: "node",
      bundle: true,
      format: "cjs",
      outfile,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    const { kit, review } = createRequire(import.meta.url)(outfile);
    const walletEN = review(false),
      walletZH = review(true);
    for (const word of [
      "Offline signing &amp; signed transfers", "Next nonce", "Test my backup",
      "Use a payment request",
      "Check proof &amp; signature",
      "Recipient history",
      "Address book",
      "Check a receiving address",
      "Receiving address with checksum",
      "Run checks",
      "Review transfer",
      "Latest transactions",
      "Transaction JSON",
      "Signature scheme",
      "1 confirmation",
      "Miners",
    ])
      assert.ok(walletEN.includes(word), word);
    for (const word of [
      "离线签名与已签名转账", "下一个交易序号", "测试备份",
      "使用收款请求",
      "验证工作量及签名",
      "收款方历史",
      "地址簿",
      "核对收款地址",
      "带校验码的收款地址",
      "运行检查",
      "核对转账",
      "最新交易",
      "交易 JSON",
      "签名算法",
      "1 次确认",
      "矿工",
    ])
      assert.ok(walletZH.includes(word), word);
    assert.doesNotMatch(walletEN, /1 confirmations|\p{Script=Han}/u);
    for (const page of [walletEN, walletZH]) {
      assert.match(page, /0.25/);
      assert.match(page, /qbx5:a{64}:[a-f0-9]{8}/);
      assert.match(page, /href="#explorer\/b{64}"/);
      assert.doesNotMatch(page, /\p{Script=Arabic}|dir="rtl"/u);
    }
    const en = kit("en"),
      zh = kit("zh-CN");
    assert.match(en, /Run the full Linux bundle/);
    assert.doesNotMatch(en, /\p{Script=Han}/u);
    assert.match(zh, /运行完整的 Linux 软件包/);
    assert.doesNotMatch(zh, /Save both files/);
    for (const html of [en, zh]) {
      assert.match(html, /href="\/QBX-Server.zip" download/);
      assert.match(html, /href="\/QBX-Server.sha256" download/);
      assert.match(
        html,
        /sha256sum -c QBX-Server.sha256\npython3 QBX-Server.zip --check\npython3 QBX-Server.zip/,
      );
      assert.match(html, /127.0.0.1:3005/);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
