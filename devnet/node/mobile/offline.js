import { signerUI } from "./signer.js";
import { makeDraft, readDraft } from "./draft.js";

export function setupRecovery(doc, view) {
  const portable = doc.documentElement.hasAttribute?.("data-portable");
  const requested = new URLSearchParams(view.location.search).get("lang")?.toLowerCase();
  let zh = requested === "zh" || requested === "zh-cn";
  if (!portable && !zh && requested !== "en") {
    try { zh = view.localStorage.getItem("qbx.lang") === "zh-CN"; } catch {}
  }
  const get = selector => doc.querySelector(selector);
  const t = (en, cn) => zh ? cn : en;
  const signer = signerUI(get, view, t, doc);
  let revision = 0, url = "", failed = false;
  function show() {
    doc.documentElement.lang = zh ? "zh-CN" : "en";
    const title = portable ? t("Offline wallet", "离线钱包") : t("Local node offline", "本地节点离线");
    doc.title = "QBX • " + title;
    get("h1").textContent = title;
    get("#brand").textContent = t("QBX Testnet", "QBX 测试网");
    get("#language").lang = zh ? "en" : "zh-CN";
    get("#language").textContent = t("简体中文", "English");
    get("#explain").textContent = t("Balances are hidden. You can sign a test transfer offline. Nothing is queued or sent.", "余额已隐藏。可离线签署测试转账。此页面不会排队或发送转账。");
    get("#action").textContent = t("Restart the same QBX 0.5 node on this port, then reconnect.", "请在同一端口重新启动原 QBX 0.5 节点，然后重新连接。");
    get("#retry").hidden = get("#action").hidden = !!portable;
    get("#retry").textContent = t("Reconnect", "重新连接");
    get("summary").textContent = t("Prepare a transfer draft", "准备转账草稿");
    get("#help").textContent = t("Use a public test address or request only. Never enter a key. The plain JSON file contains the recipient and amount and expires in 24 hours.", "仅使用公开测试地址或收款请求。切勿输入密钥。明文 JSON 文件包含收款人及金额，24 小时后过期。");
    get("#draftLabel").textContent = t("Open a Web 0.5 draft (.json)", "打开网页版 0.5 草稿（.json）");
    get("#toLabel").textContent = t("Or enter a qbx5 address or v0.5 request", "或输入 qbx5 地址或 0.5 版收款请求");
    get("#amountLabel").textContent = t("QBX amount if missing from request", "金额（QBX），请求未指定时填写");
    get("#prepare").textContent = t("Prepare draft", "生成草稿");
    get("#clear").textContent = t("Clear", "清空");
    get("#save").textContent = t("Download draft", "下载草稿");
    get("#status").textContent = failed ? t("Check the network, recipient and amount. Use up to eight decimal places and match any amount in the request.", "请核对网络、收款人及金额。最多保留八位小数，金额需与收款请求一致。") : "";
    get("#next").textContent = t("Save the draft for later or choose Sign offline below. Check the recipient and amount independently. A draft checksum only detects file damage.", "保存草稿或选择下方的“离线签名”。请独立核实收款地址和金额。草稿校验和仅用于检测文件损坏。");
    signer.show();
  }
  function invalidate() {
    revision++;
    signer.setDraft(null);
    get("#draftFile").value = "";
    if (url) view.URL.revokeObjectURL(url);
    url = "";
    get("#save").removeAttribute("href");
    get("#prepared").hidden = true;
    get("#preview").textContent = "";
    failed = false;
    get("#status").textContent = "";
    get("#prepare").disabled = false;
  }
  function clear() {
    invalidate();
    get("#to").value = "";
    get("#amount").value = "";
  }
  get("#language").addEventListener("click", () => {
    zh = !zh;
    const here = new URL(view.location.href);
    here.searchParams.set("lang", zh ? "zh-CN" : "en");
    if (!portable) view.history.replaceState(null, "", here);
    show();
  });
  get("#retry").addEventListener("click", () => view.location.reload());
  get("#to").addEventListener("input", invalidate);
  get("#amount").addEventListener("input", invalidate);
  get("#clear").addEventListener("click", clear);
  view.addEventListener("pagehide", () => { clear(); signer.hide(); });
  function prepared(draft) {
    const file = new Blob([JSON.stringify(draft)], { type: "application/json" });
    url = view.URL.createObjectURL(file);
    get("#save").href = url;
    get("#preview").textContent = draft.amount + " QBX\n" + draft.recipient;
    get("#prepared").hidden = false;
    signer.setDraft(file);
  }
  get("#draftFile").addEventListener("change", async () => {
    const file = get("#draftFile").files?.[0];
    clear();
    const current = revision;
    try {
      const draft = await readDraft(file);
      if (current !== revision) return;
      get("#to").value = draft.recipient;
      get("#amount").value = draft.amount;
      prepared(draft);
    } catch {
      if (current === revision) { failed = true; show(); }
    }
  });
  get("#prepare").addEventListener("click", async () => {
    invalidate();
    const current = revision;
    get("#prepare").disabled = true;
    try {
      const draft = await makeDraft(get("#to").value, get("#amount").value);
      if (current !== revision) return;
      prepared(draft);
    } catch {
      if (current === revision) { failed = true; show(); }
    } finally {
      if (current === revision) get("#prepare").disabled = false;
    }
  });
  clear();
  show();
}
if (typeof document !== "undefined") setupRecovery(document, window);
