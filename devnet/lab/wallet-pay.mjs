/** Core test payments prepared by the watch-only dashboard.
 * Secret input is confined to the existing TTY prompt. The offline signing
 * branch has no node client. The live branches have no wallet file. */
import { readFileSync, statSync } from "node:fs";
import { walletAddress, unlock } from "./identity.mjs";
import { CHAIN, CAP, V7, addr, check, checkedAddress, clock, encode, fields,
  hex, nat, payment, pubkey, readAddress, sha, txid, verifyTx } from "./protocol.mjs";
import { feeFor } from "./vm.mjs";

function read(path, limit) {
  const stat = statSync(path);
  check(stat.isFile() && stat.size <= limit, "Check the payment file / 请检查付款文件");
  const raw = readFileSync(path, "utf8");
  check(Buffer.byteLength(raw) <= limit, "Payment file too large / 付款文件过大");
  let value;
  try { value = JSON.parse(raw); }
  catch { throw Error("Invalid payment JSON / 付款文件格式无效"); }
  return value;
}

function checkTime(plan, now = clock()) {
  check(nat(plan.created) && plan.created <= now && now < plan.created + 3600,
    "Check the clock or prepare a new payment / 请检查时钟或重新准备付款");
}
export function review(plan) {
  fields(plan, ["format", "network", "sender", "recipient", "amount", "fee", "nonce", "height", "hash", "created"]);
  check(plan.format === "QBX-local-payment-1" && plan.network === CHAIN,
    "Wrong payment network or format / 付款网络或格式不匹配");
  const from = readAddress(plan.sender), to = readAddress(plan.recipient);
  check(plan.sender === checkedAddress(from) && plan.recipient === checkedAddress(to) && from !== to,
    "Use distinct checked addresses / 请使用两个不同的带校验地址");
  check(nat(plan.nonce) && nat(plan.height) && plan.height > 0 && hex(plan.hash, 128),
    "Invalid sequence or checkpoint / 序号或检查点无效");
  check(nat(plan.amount) && plan.amount > 0 && plan.amount <= CAP,
    "Invalid amount / 金额无效");
  const fee = V7 ? feeFor(["pay", to, plan.amount]) : 0;
  check(plan.fee === fee && plan.amount + fee <= CAP, "Invalid payment fee or total / 手续费或总额无效");
  checkTime(plan);
  const coins = n => (BigInt(n) / 100000000n) + "." + String(n % 100000000).padStart(8, "0");
  return { ...plan, amountQBX: coins(plan.amount), feeQBX: coins(fee),
    totalQBX: coins(plan.amount + fee), expiresUTC: new Date((plan.created + 3600)*1000).toISOString() };
}

// The local approval code also commits to the off-chain expiry and checkpoint.
// A normal Core transaction contains the payment only. Anyone holding its
// signature may submit it through a different client without these local guards.
const approval = (plan, id) => sha(encode(["QBX-local-approval-1", plan, id]));
export async function signPayment(wallet, path, output, prompt, writeNew) {
  const plan = read(path, 2048);
  const details = review(plan);
  const from = walletAddress(wallet);
  check(checkedAddress(from) === plan.sender, "Wrong sender wallet / 发送钱包不匹配");
  console.error("Verify the recipient, amount and network before entering the test passphrase. Ctrl+C cancels.\n请核对收款地址、金额和网络，再输入口令。按 Ctrl+C 取消。");
  console.error(JSON.stringify(details, null, 2));
  return writeNew(output, async line => {
    const key = unlock(wallet, await prompt());
    check(addr(pubkey(key)) === from, "Wallet changed / 钱包已更改");
    checkTime(plan);
    const tx = payment(key, readAddress(plan.recipient), plan.amount, plan.nonce);
    const id = txid(tx);
    line({ plan, tx });
    return { network: CHAIN, id, approval: approval(plan, id) };
  });
}

async function live(plan, rpc) {
  const details = review(plan);
  const address = readAddress(plan.sender);
  const { spendable, next } = await rpc("balance", { address });
  check(next === plan.nonce && spendable >= plan.amount + plan.fee,
    "Payment sequence or balance changed / 付款序号或余额已变化");
  const anchor = await rpc("checkpoint", { height: plan.height });
  check(anchor.network === CHAIN && anchor.hash === plan.hash && anchor.height === plan.height,
    "Checkpoint changed / 检查点已变化");
  checkTime(plan);
  return { ...details, spendable };
}

export const reviewPayment = (path, rpc) => live(read(path, 2048), rpc);

export async function relayPayment(path, expected, rpc) {
  const signed = read(path, 20000);
  fields(signed, ["plan", "tx"]);
  const { plan, tx } = signed;
  review(plan);
  const from = verifyTx(tx);
  const [type, to, amount] = V7 ? tx.action : ["pay", tx.to, tx.amount];
  check(type === "pay" && checkedAddress(from) === plan.sender &&
    checkedAddress(to) === plan.recipient && amount === plan.amount &&
    tx.nonce === plan.nonce && (tx.fee ?? 0) === plan.fee,
    "Signed payment mismatch / 已签名付款不匹配");
  const id = txid(tx);
  check(hex(expected, 64) && approval(plan, id) === expected,
    "Check the approval code from the signing terminal / 请核对签名终端上的确认码");
  await live(plan, rpc);
  const result = await rpc("submit", { tx });
  check(result.id === id, "Check the transaction ID / 请核对交易标识");
  return { network: CHAIN, id, added: result.added };
}
