import test from "node:test";
import assert from "node:assert/strict";
import { beginAction, watchPasswords, IDLE_MS } from "../core/privacy.mjs";
import { protectResponse, isChainWrite } from "../core/webpolicy.mjs";
import { NETWORK } from "../core/network.mjs";

function tab() {
  const root = new EventTarget(),
    doc = new EventTarget(),
    view = new EventTarget();
  const fixture = [{ value: "temporary input" }, { value: "second entry" }];
  doc.hidden = false;
  let notice = 0,
    id = 0;
  const jobs = new Map();
  root.querySelectorAll = (selector) => {
    assert.equal(selector, 'input[type="password"]');
    return fixture;
  };
  view.clearTimeout = (n) => jobs.delete(n);
  view.setTimeout = (fn, ms) => {
    assert.equal(ms, 120000);
    jobs.set(++id, fn);
    return id;
  };
  const release = watchPasswords(root, () => notice++, doc, view);
  return { root, doc, view, jobs, fixture, release, count: () => notice };
}
test("a single two-minute idle timer clears both password fields and detaches cleanly", () => {
  const t = tab();
  assert.equal(IDLE_MS, 120000);
  t.root.dispatchEvent(new Event("input"));
  t.root.dispatchEvent(new Event("change"));
  assert.equal(t.jobs.size, 1);
  assert.equal(t.count(), 0);
  [...t.jobs.values()][0]();
  assert.equal(t.count(), 1);
  assert.ok(t.fixture.every((field) => !field.value));
  t.release();
  t.root.dispatchEvent(new Event("input"));
  assert.equal(t.jobs.size, 0);
});
test("leaving the page clears inputs and a suspended operation stays cancelled after return", () => {
  const t = tab();
  const action = beginAction(t.doc, t.view);
  assert.ok(action.active());
  t.doc.hidden = true;
  t.doc.dispatchEvent(new Event("visibilitychange"));
  assert.ok(t.fixture.every((f) => f.value === ""));
  t.doc.hidden = false;
  t.doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(action.active(), false);
  action.close();
  const another = beginAction(t.doc, t.view);
  assert.ok(another.active());
  t.fixture[1].value = "fixture";
  t.view.dispatchEvent(new Event("pagehide"));
  assert.equal(another.active(), false);
  assert.equal(t.count(), 2);
  another.close();
  t.release();
});
test("only v5 JSON writes with a compatible request context are processed", () => {
  const url = "https://test.invalid/api/chain";
  const request = (overrides = {}) =>
    new Request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=utf-8",
        "x-qbx-network": NETWORK,
        ...overrides,
      },
    });
  assert.equal(isChainWrite(request()), true);
  assert.equal(
    isChainWrite(
      request({
        origin: "https://test.invalid",
        "sec-fetch-site": "same-origin",
      }),
    ),
    true,
  );
  assert.equal(
    isChainWrite(request({ origin: "https://another.invalid" })),
    false,
  );
  assert.equal(
    isChainWrite(request({ "sec-fetch-site": "cross-site" })),
    false,
  );
  assert.equal(
    isChainWrite(request({ "x-qbx-network": "QBX-devnet-v6" })),
    false,
  );
  assert.equal(isChainWrite(request({ "content-type": "text/plain" })), false);
  assert.equal(
    isChainWrite(request({ "content-type": "application/json" })),
    true,
  );
  assert.equal(
    isChainWrite(
      request({
        "content-type": "application/json; charset=utf-8, text/plain",
      }),
    ),
    false,
  );
});
test("hosted HTML and JSON responses keep content and status with private caching and capability limits", async () => {
  const html = protectResponse(
    new Response("<main>QBX</main>", {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'self'",
      },
    }),
  );
  assert.match(
    html.headers.get("content-security-policy"),
    /default-src 'self'/,
  );
  assert.match(
    html.headers.get("content-security-policy"),
    /form-action 'self'/,
  );
  assert.match(html.headers.get("permissions-policy"), /camera=\(\)/);
  assert.equal(html.headers.get("referrer-policy"), "same-origin");
  assert.equal(html.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await html.text(), "<main>QBX</main>");
  const data = protectResponse(
    Response.json({ network: NETWORK }, { status: 201 }),
  );
  assert.equal(data.status, 201);
  assert.equal(data.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await data.json(), { network: NETWORK });
  const file = new Response("asset", {
    headers: { "Content-Type": "image/webp" },
  });
  assert.equal(protectResponse(file), file);
});
