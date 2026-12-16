"use strict";
(() => {
  const get = id => document.getElementById(id);
  const zh = document.documentElement.lang === "zh-CN";
  const label = (en, cn) => zh ? cn : en;
  const tip = get("latest"), status = get("fresh"), hash = get("livehash");
  const explorer = "https://explorer.qbxchain.org/" + (zh ? "?lang=zh-CN" : "");
  let expiry, timer, loading = false;
  function clear() {
    hash.textContent = "";
    tip.href = explorer;
    tip.textContent = label("Open explorer", "打开区块浏览器");
    status.textContent = label("Fresh consensus data unavailable.", "暂时无法取得最新一致数据。");
  }
  async function poll() {
    if (loading || document.hidden) return;
    loading = true;
    clearTimeout(timer);
    try {
      const r = await fetch("/chain.json", {mode:"same-origin", credentials:"omit", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(7000)});
      if (!r.ok) throw Error();
      const d = await r.json(), b = d.blocks[0];
      const age = Date.parse(r.headers.get("Date")) - Date.parse(d.capturedAt);
      if (d.network !== "QBX-devnet-v7" || !d.synced || !Number.isFinite(age) || age < -5000 || age > 25000 ||
          !Number.isSafeInteger(b.height) || b.height < 1 || !/^[0-9a-f]{128}$/.test(b.hash) ||
          !Array.isArray(b.transactions) || d.nodes.length !== 3 ||
          new Set(d.nodes.map(n => n.node)).size !== 3 ||
          !d.nodes.every(n => n.online && n.peers === 2 && n.hash === b.hash && n.height === b.height)) throw Error();
      const stamp = new Date(b.timestamp).toISOString().slice(0,19).replace("T"," ");
      hash.textContent = b.hash;
      tip.href = explorer + "#block-" + b.height;
      tip.textContent = "#" + b.height + " ↗";
      status.textContent = stamp+" UTC  ·  "+b.transactions.length+" TX  ·  "+label("3 peers agree", "三个节点一致");
      clearTimeout(expiry);
      expiry = setTimeout(clear, 30000 - Math.max(0,age));
    } catch { clear(); }
    finally { loading = false; timer = setTimeout(poll, 8000); }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { clear(); poll(); } });
  poll();
  const whole=get("coins"), small=get("qit"), msg=get("convertError");
  const scale=100000000n;
  function convert(source,target) {
    const s=source.value.trim();
    target.value=""; msg.textContent="";
    if (!s) return;
    const valid=source===whole ? /^\d{1,8}(?:\.\d{0,8})?$/.test(s) : /^\d{1,16}$/.test(s);
    const [a,b=""]=s.split(".");
    const n=valid ? (source===whole ? BigInt(a)*scale+BigInt(b.padEnd(8,"0")) : BigInt(s)) : 0n;
    if (!valid || n>21000000n*scale) {
      msg.textContent=label("Use whole Qit or up to 8 QBX decimal places, within the 21 million QBX cap.","请填写整数 Qit 或最多八位小数的 QBX，数值不能超过 2,100 万 QBX。");return;
    }
    const tail=String(n%scale).padStart(8,"0").replace(/0+$/,"");
    target.value=source===whole ? String(n) : String(n/scale)+(tail?"."+tail:"");
  }
  whole.oninput=()=>convert(whole,small);
  small.oninput=()=>convert(small,whole);
})();
