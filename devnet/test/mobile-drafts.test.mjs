import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkedAddress } from "../core/network.mjs";
import { makeRequest, reviewDraft } from "../core/station.mjs";
import { draftFields, makeDraft, readDraft } from "../node/mobile/draft.js";
import { setupRecovery } from "../node/mobile/offline.js";

const raw = "a".repeat(64), checked = checkedAddress(raw);
const request = makeRequest(raw, "1.25");
const file = obj => new Blob([JSON.stringify(obj)]);
const time = 1797000000000;

test("draft round trip with amount limits, eight decimal places, request and checked addresses", async () => {
  for (const amount of ["0.00000001", "1.25", "21000000"]) {
    for (const input of [checked, makeRequest(raw, ""), makeRequest(raw, amount)]) {
      const draft = await makeDraft(input, amount, time);
      const blob = file(draft);
      const copy = await readDraft(blob, draft.expires - 1);
      assert.deepEqual(copy, draft);
      assert.deepEqual(reviewDraft(copy, "b".repeat(64), time), { to: input === checked ? checked : raw, amount });
      assert.deepEqual(Object.keys(copy), ["format", "network", "recipient", "amount", "created", "expires", "sha256"]);
      assert.throws(() => reviewDraft(copy, raw, time), /Self transfer/);
    }
  }
  assert.equal(draftFields(checked, "１．２５００").amount, "1.25");
  assert.equal(draftFields(request, "").amount, "1.25");
  assert.throws(() => draftFields(request, "2"));
  for (const amount of ["", "0", "1e2", ".1", "1.", "-1", "0.000000001", "21000000.00000001", "1,23"]) {
    assert.throws(() => draftFields(checked, amount));
  }
  for (const text of [raw, "qbx7:" + raw, request + "&extra=1", "", "QBX-devnet-v6:" + raw]) {
    assert.throws(() => draftFields(text, "1"));
  }
});

test("reject altered, future or expired files, extra fields, duplicate keys and invalid checksums", async () => {
  const draft = await makeDraft(request, "", time);
  for (const edit of [{ network: "QBX-devnet-v7" }, { amount: "5" }, { recipient: checked },
    { expires: time + 90000000 }, { sender: raw }, { sha256: "" }, { format: "other" }]) {
    await assert.rejects(readDraft(file({ ...draft, ...edit }), time));
  }
  await assert.rejects(readDraft(new Blob(['{"amount":"5",', JSON.stringify(draft).slice(1)]), time));
  await assert.rejects(readDraft({ size: 513, text() { throw Error("oversize read"); } }, time), /Invalid draft/);
  await assert.rejects(readDraft(file(draft), time - 1));
  await assert.rejects(readDraft(file(draft), draft.expires));
  assert.throws(() => reviewDraft(draft, null, draft.expires));
  const bad = checked.slice(0, -1) + (checked.endsWith("f") ? "0" : "f");
  // The small offline page checks syntax only. The connected wallet enforces SHA3.
  const corrupted = await makeDraft(bad, "1", time);
  assert.throws(() => reviewDraft(corrupted, null, time), /checksum/);
});

function recovery(lang) {
  const source = readFileSync("node/mobile/offline.html", "utf8");
  const elements = new Map();
  function target() {
    const handlers = {};
    return {
      addEventListener(name, fn) { handlers[name] = fn; },
      call(name) { return handlers[name](); },
      removeAttribute(name) { delete this[name]; },
    };
  }
  const doc = { documentElement: {}, querySelector(selector) {
    assert.ok(source.includes(selector[0] === "#" ? 'id="' + selector.slice(1) + '"' : "<" + selector), selector);
    if (!elements.has(selector)) elements.set(selector, target());
    return elements.get(selector);
  } };
  const urls = new Map();
  let reloads = 0;
  const view = {
    ...target(),
    location: { href: "http://127.0.0.1:3005/#wallet", search: "", reload() { reloads++; } },
    history: { replaceState(a, b, url) { view.location.href = String(url); } },
    localStorage: { getItem(key) { assert.equal(key, "qbx.lang"); return lang; } },
    URL: {
      createObjectURL(blob) { urls.set("blob:temporary", blob); return "blob:temporary"; },
      revokeObjectURL(key) { assert.ok(urls.delete(key)); },
    },
  };
  setupRecovery(doc, view);
  return { doc, view, get: doc.querySelector, urls, reloads: () => reloads };
}

test("actual offline controls prepare a public file, preserve language and clear stale work", async () => {
  for (const lang of ["en", "zh-CN"]) {
    const { doc, view, get, urls, reloads } = recovery(lang);
    assert.equal(doc.documentElement.lang, lang);
    assert.equal(get("summary").textContent, lang === "en" ? "Prepare a transfer draft" : "准备转账草稿");
    get("#to").value = raw;
    await get("#prepare").call("click");
    assert.ok(get("#status").textContent);
    assert.equal(urls.size, 0);
    get("#to").value = request;
    await get("#prepare").call("click");
    assert.equal(get("#prepared").hidden, false);
    const draft = await readDraft(urls.get(get("#save").href));
    assert.deepEqual(reviewDraft(draft), { to: raw, amount: "1.25" });
    get("#language").call("click");
    assert.equal(get("#save").textContent, lang === "en" ? "下载草稿" : "Download draft");
    assert.equal(new URL(view.location.href).hash, "#wallet");
    assert.doesNotMatch(view.location.href, /aaaa|amount/);
    get("#amount").call("input");
    assert.equal(urls.size, 0);
    assert.equal(get("#save").href, undefined);
    const stale = get("#prepare").call("click");
    get("#clear").call("click");
    await stale;
    assert.equal(urls.size, 0);
    assert.equal(get("#prepared").hidden, true);
    assert.equal(get("#to").value, "");
    get("#to").value = request;
    await get("#prepare").call("click");
    view.call("pagehide");
    assert.equal(urls.size, 0);
    assert.equal(get("#to").value, "");
    assert.equal(reloads(), 0);
    get("#retry").call("click");
    assert.equal(reloads(), 1);
  }
});
