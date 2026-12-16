import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "../app/globals.css";
import "../app/explorer.css";
import "../app/pulse.css";
import "../app/core-explorer.css";
import "../app/domains.css";
import "../app/quantum.css";
import App from "../app/page.jsx";
createRoot(document.getElementById("root")).render(<App />);

// Only the portable node build has an installable, same-device web app.
if (["127.0.0.1", "localhost"].includes(location.hostname)) {
  const updateMetadata = () => {
    const zh = document.documentElement.lang === "zh-CN";
    document.querySelector('link[rel="manifest"]').href =
      zh ? "/manifest-zh-CN.webmanifest" : "/manifest.webmanifest";
    document.querySelector('meta[name="apple-mobile-web-app-title"]').content =
      zh ? "QBX 测试网" : "QBX Testnet";
  };
  new MutationObserver(updateMetadata).observe(document.documentElement, {
    attributeFilter: ["lang"],
  });
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .catch(() => console.warn("QBX offline page unavailable / QBX 离线页面不可用"));
  }
}
