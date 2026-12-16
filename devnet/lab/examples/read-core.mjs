#!/usr/bin/env node
/** Read-only example. The address and receipt ID must be public test data. */
import { createClient } from "../client.mjs";

function requireValue(ok, reason) {
  if (!ok) throw Error(reason);
}

// Retry one moving tip. Never combine partial pages from separate attempts.
export async function readCore(api, { version, profile, address, id }) {
  requireValue([6, 7].includes(version) && ["standard", "capacity", "rapid", "velocity"].includes(profile),
    "invalid_network");
  const expected = "QBX-devnet-v" + version + (profile === "standard" ? "" : "-" + profile);
  const check = value => {
    requireValue(value.network === expected, "network_mismatch");
    return value;
  };
  if (address != null)
    requireValue(/^(?:[a-f0-9]{64}|qbx[67][crv]?:[a-f0-9]{64}:[a-f0-9]{8})$/i.test(address), "invalid_address");
  if (id != null) requireValue(/^[a-f0-9]{64}$/.test(id), "invalid_id");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const status = check(await api.status());
      requireValue(status.profile === profile, "network_mismatch");
      const { network, node, head, pending } = status;
      const result = { network, node, head, pending };
      if (address != null) {
        const account = check(await api.balance(address));
        result.account = account;
        if (version === 7) {
          const holdings = { pages: 0, rows: 0, byKind: {} };
          let cursor = null;
          do {
            requireValue(holdings.pages < 128, "page_limit");
            const page = check(await api.portfolio(account.checked, cursor));
            requireValue(page.address === account.address, "address_mismatch");
            requireValue(page.hash === head.id && page.height === head.height, "tip_changed");
            requireValue(page.balance === account.balance && page.nonce === account.nonce, "account_changed");
            holdings.pages++;
            holdings.rows += page.entries.length;
            for (const { kind } of page.entries) {
              requireValue(["QBX-20", "QBX-20-offer", "QBX-721", "QBX-VM1"].includes(kind), "unknown_asset");
              holdings.byKind[kind] = (holdings.byKind[kind] ?? 0) + 1;
            }
            cursor = page.next;
          } while (cursor !== null);
          result.holdings = holdings;
        }
      }
      if (id != null) {
        const receipt = check(await api.receipt(id));
        requireValue(receipt.id === id, "receipt_mismatch");
        if (receipt.state === "confirmed") {
          const block = check(await api.block(receipt.height));
          requireValue(block.hash === receipt.block && block.height === receipt.height &&
            block.ids.includes(id) && receipt.confirmations === head.height - block.height + 1,
          "inclusion_changed");
        }
        result.receipt = receipt;
      }
      const tip = check(await api.tip());
      requireValue(tip.id === head.id && tip.height === head.height, "tip_changed");
      return result;
    } catch (error) {
      const moved = (error.status === 409 && error.message === "stale_cursor") ||
        (error.status === 404 && error.message === "unknown_height") ||
        ["tip_changed", "account_changed", "inclusion_changed"].includes(error.message);
      if (!moved || attempt) throw error;
    }
  }
}

if (import.meta.main) {
  const [port, version, profile, address, id] = process.argv.slice(2);
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 ||
      !/^[67]$/.test(version) || !profile || process.argv.length > 7) {
    console.error("Usage / 用法: node examples/read-core.mjs PORT 6|7 PROFILE [ADDRESS|-] [TXID]");
    process.exitCode = 1;
  } else {
    try {
      const api = createClient("http://127.0.0.1:" + port);
      const result = await readCore(api, {
        version: Number(version), profile, address: address === "-" ? undefined : address, id,
      });
      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      console.error("Read failed / 读取失败", error.status ?? "-", error.message);
      process.exitCode = 1;
    }
  }
}
