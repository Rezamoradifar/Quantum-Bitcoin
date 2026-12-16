import { isChainWrite } from "../../../core/webpolicy.mjs";
import { env } from "cloudflare:workers";
import { commit, read } from "../../../core/store.mjs";
export const dynamic = "force-dynamic";
const json = (obj: unknown, status = 200) =>
  Response.json(obj, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
function failure(e: unknown) {
  const msg = e instanceof Error ? e.message : "";
  if (
    /^(Invalid (block|schema|transfer|height|search|amount|address|difficulty|timestamp|proof|signature)|Self transfer|Wrong nonce|Insufficient balance|Stale block|Limit exceeded)$/.test(
      msg,
    )
  )
    return json({ error: msg }, msg === "Stale block" ? 409 : 400);
  return json({ error: "Node unavailable" }, 503);
}
export async function GET(req: Request) {
  try {
    return json(await read(env.DB, new URL(req.url).searchParams));
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  if (!isChainWrite(req)) return json({ error: "Invalid request" }, 403);
  if (Number(req.headers.get("content-length")) > 20000 || !req.body)
    return json({ error: "Invalid block" }, 413);
  let b;
  try {
    const reader = req.body.getReader(),
      decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0,
      raw = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 20000) {
        await reader.cancel();
        return json({ error: "Invalid block" }, 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    b = JSON.parse(raw + decoder.decode());
  } catch {
    return json({ error: "Invalid block" }, 400);
  }
  try {
    return json(await commit(env.DB, b), 201);
  } catch (e) {
    return failure(e);
  }
}
