import { NETWORK } from "./network.mjs";
export const capabilities =
  "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
export function isChainWrite(request) {
  const { headers } = request;
  const type = headers.get("content-type") ?? "";
  const origin = headers.get("origin");
  const source = headers.get("sec-fetch-site");
  return (
    request.method === "POST" &&
    /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(
      type,
    ) &&
    headers.get("x-qbx-network") === NETWORK &&
    (origin === null || origin === new URL(request.url).origin) &&
    (source === null || source === "same-origin")
  );
}
export function protectResponse(result) {
  const type = result.headers.get("content-type") || "";
  const html = type.startsWith("text/html");
  if (
    !html &&
    !type.startsWith("application/json") &&
    !type.startsWith("text/x-component")
  )
    return result;
  const response = new Response(result.body, result);
  const h = response.headers;
  h.set("Referrer-Policy", "same-origin");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Cache-Control", "private, no-store");
  if (html) {
    h.set("Permissions-Policy", capabilities);
    // Keep platform and framework policies in force alongside these restrictions.
    h.append(
      "Content-Security-Policy",
      "base-uri 'self'; object-src 'none'; form-action 'self'; script-src-attr 'none'",
    );
  }
  return response;
}
