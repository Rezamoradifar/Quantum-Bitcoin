// Web 0.5 only. These operations have no access to the node, persistent storage
// or a submission queue. A successful recovery retains only the encrypted file.
import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { checkVault, createVault, openVault, sign } from "../../core/vault.mjs";
import { NETWORK, CAP, address, checkTransfer, checkedAddress, readAddress, units, format, txid } from "../../core/network.mjs";
import { makeDraft, readDraft } from "./draft.js";

async function withKey(backup, password, fn) {
  if (typeof password !== "string" || password.length < 12 || password.length > 256)
    throw Error("Invalid password");
  const pair = await openVault(backup, password);
  try {
    return fn(pair);
  } finally {
    pair.secretKey.fill(0);
  }
}

export async function recoverBackup(file, password) {
  if (!file?.size || file.size > 3000) throw Error("Invalid backup");
  const body = await file.text();
  const backup = checkVault(JSON.parse(body));
  // Browser backup exports are compact JSON. Reject ambiguous duplicate keys.
  if (JSON.stringify(backup) !== body.trim()) throw Error("Invalid backup");
  return withKey(backup, password, () => Object.freeze(backup));
}

export async function reviewOffline(backup, file, nonce) {
  checkVault(backup);
  const draft = await readDraft(file);
  const target = draft.recipient;
  const to = readAddress(target.startsWith("qbx5:") ? target : target.slice(NETWORK.length + 1));
  if (to === backup.address) throw Error("Self transfer");
  if (typeof nonce !== "string" || !/^(0|[1-9][0-9]{0,15})$/.test(nonce) ||
      !Number.isSafeInteger(Number(nonce) + 1)) throw Error("Invalid nonce");
  return Object.freeze({
    from: backup.address, to, amount: units(draft.amount), nonce: Number(nonce),
    created: draft.created, expires: draft.expires,
  });
}

export async function signOffline(backup, password, review, current = () => true) {
  function checkReview() {
    const now = Date.now();
    if (!current() || !Object.isFrozen(review) || review.from !== backup.address ||
        now < review.created || now >= review.expires) throw Error("Review expired");
  }
  checkReview();
  return withKey(backup, password, pair => {
    checkReview();
    const tx = sign(pair, review.to, review.amount, review.nonce);
    // Verify the exact signature and wire format. Offline we do not know the
    // account balance or current nonce. Verify both online before submission.
    const sender = checkTransfer(tx, { nonce: review.nonce, balance: CAP });
    if (sender !== review.from) throw Error("Sender mismatch");
    return tx;
  });
}

// Independently reconstruct the expected Web 0.5 message after a JSON round trip.
// This deliberately does not call the signer's message encoder. Both paths use
// the same ML-DSA library. Only the one-atom rehearsal vector is valid here.
export function verifyPracticePayment(tx, sender, recipient) {
  if (tx.chain !== "QBX-testnet-v5" || tx.to !== recipient || tx.amount !== 1 || tx.nonce !== 0)
    throw Error("Unexpected practice payment");
  const pub = hexToBytes(tx.pub), signature = hexToBytes(tx.sig);
  const encode = amount => new TextEncoder().encode(JSON.stringify([
    "QBX-testnet-v5", "transfer", tx.pub, recipient, amount, 0,
  ]));
  if (address(pub) !== sender || !dsa.verify(signature, encode(1), pub))
    throw Error("Practice signature mismatch");
  if (dsa.verify(signature, encode(2), pub)) throw Error("Altered amount accepted");

  // Test the ledger verifier too. Both values fit the same simulated balance,
  // so an unrelated failure cannot satisfy the negative check.
  const account = { nonce: 0, balance: 2 };
  if (checkTransfer(tx, account) !== sender) throw Error("Practice sender mismatch");
  try {
    checkTransfer({ ...tx, amount: 2 }, account);
  } catch (error) {
    if (error.message === "Invalid signature") return true;
    throw error;
  }
  throw Error("Altered payment accepted");
}

// Use an isolated temporary wallet. No file input, download, or external ledger.
// The challenge remains separate from the disposable payment exercise.
export async function rehearseRecovery(current = () => true) {
  function check() {
    if (!current()) throw Error("Cancelled");
  }
  check();
  const random = crypto.getRandomValues(new Uint8Array(32));
  const password = bytesToHex(random);
  random.fill(0);
  const original = await createVault(password);
  check();
  const file = new Blob([JSON.stringify(original)], { type: "application/json" });
  const restored = await recoverBackup(file, password);
  check();
  if (restored.address !== original.address) throw Error("Address mismatch");
  await withKey(restored, password, pair => {
    check();
    const challenge = new TextEncoder().encode("QBX-RECOVERY-CHECK-v1/" + original.address);
    const signature = dsa.sign(challenge, pair.secretKey);
    if (!dsa.verify(signature, challenge, pair.publicKey)) throw Error("Signature mismatch");
  });
  check();
  const recipient = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const draft = await makeDraft(checkedAddress(recipient), "0.00000001");
  check();
  const review = await reviewOffline(restored, new Blob([JSON.stringify(draft)]), "0");
  check();
  const signed = await signOffline(restored, password, review, current);
  check();
  return verifyPracticePayment(JSON.parse(JSON.stringify(signed)), original.address, recipient);
}

const IDLE_MS = 120_000;
export function signerUI(get, view, t, doc) {
  let backup, draftFile, review, epoch = 0, url = "", problem = "";
  let timer, lastActivity, rehearsal = "", attempt = 0;
  const messages = {
    running: ["Checking a temporary wallet…", "正在检查临时钱包…"],
    pass: ["Recovery passed. ML-DSA-87 signatures verified for the challenge and test payment. The changed amount was rejected. Nothing was sent.", "恢复检查通过。挑战消息和测试付款的 ML-DSA-87 签名均验证成功。修改金额后验证失败。未发送任何数据。"],
    fail: ["Recovery check failed. Use a browser with Web Crypto and the original offline page. Keep all backups private.", "恢复检查失败。请使用支持 Web Crypto 的浏览器和原始离线页面。请妥善保管备份。"],
    interrupted: ["Check interrupted. Keep the page open and try again.", "检查已中断。请保持页面打开后重试。"],
  };
  const labels = {
    testTitle: ["Recovery check", "恢复检查"],
    testHelp: ["Restore a temporary wallet, sign a test payment and check that changing the amount invalidates it. This exercise runs in memory. It never opens your files, saves or sends a payment, or verifies your own backup.", "恢复临时钱包，为测试付款签名，并确认修改金额后签名失效。演练仅在内存中运行，不会打开您的文件、保存或发送付款，也无法验证您自己的备份。"],
    testReportLabel: ["Local check report", "本地检查报告"],
    testReportNote: ["This summary contains no wallet or device details. It only describes this local check.", "摘要不含钱包或设备信息，仅说明本次本地检查的结果。"],
    testRun: ["Run recovery check", "运行恢复检查"],
    lockNote: ["Signing locks when you leave this page or after 2 minutes of inactivity. Downloaded files remain on your device.", "离开此页面或 2 分钟无操作后，签名功能将锁定。已下载的文件仍保留在设备上。"],
    signTitle: ["Sign offline", "离线签名"],
    notice: ["Web 0.5 test wallets only. No live balance check. Use a disposable encrypted backup. Never enter a seed or private key.", "仅限网页版 0.5 测试钱包。无法查询实时余额。只使用临时加密备份。切勿输入助记词或私钥。"],
    fileLabel: ["Encrypted backup (.json)", "加密备份（.json）"],
    passLabel: ["Backup password", "备份密码"],
    recover: ["Restore in memory", "在内存中恢复"],
    forget: ["Forget wallet", "清除钱包"],
    verified: ["Backup verified. Compare the full address with your sender.", "备份验证成功。请核对完整的发送地址。"],
    nonceLabel: ["Next nonce from the connected wallet", "已联网钱包中的下一个交易序号"],
    enter: ["Prepare or open a draft above. Use the exact nonce from the same ledger. Never use one nonce for two payments.", "请先在上方生成或打开草稿。使用同一账本中的准确序号。请勿为两笔付款使用同一序号。"],
    inspect: ["Review payment", "核对付款"],
    risk: ["Check both addresses, amount and nonce. A signed file can authorize payment on compatible Web 0.5 ledgers. It has no expiry. Do not share it.", "核对双方地址、金额和序号。签名文件可在兼容的网页版 0.5 账本上授权付款，永不过期。请勿分享。"],
    confirmLabel: ["Re-enter backup password", "再次输入备份密码"],
    sign: ["Sign with ML-DSA-87", "使用 ML-DSA-87 签名"],
    signed: ["Download signed transfer", "下载已签名转账"],
    done: ["Verified offline. No payment sent. Review this file in the connected wallet before submitting.", "已离线验证，尚未付款。提交前请在联网钱包中核对此文件。"],
  };
  function showCheck() {
    const status = get("#testResult");
    status.textContent = rehearsal ? t(...messages[rehearsal]) : "";
    if (status.dataset) status.dataset.state = rehearsal;
    get("#testRun").disabled = rehearsal === "running";
    const panel = get("#testReportPanel");
    panel.hidden = rehearsal !== "pass";
    if (panel.hidden) panel.open = false;
    // Fixed fields only. Never serialize a wallet, draft, transaction or device data.
    get("#testReport").textContent = panel.hidden ? "" : JSON.stringify({
      format: "QBX-offline-check-1", network: NETWORK, scope: "temporary-wallet",
      backupRestored: true, challengeVerified: true, paymentVerified: true,
      alteredAmountRejected: true, paymentSent: false,
    }, null, 2);
  }
  function show() {
    showCheck();
    for (const [id, pair] of Object.entries(labels)) get("#" + id).textContent = t(...pair);
    if (review) {
      get("#check").textContent = [
        NETWORK, t("From","发送方") + "\n" + checkedAddress(review.from),
        t("To","收款方") + "\n" + checkedAddress(review.to),
        format(review.amount) + " QBX", t("Nonce","交易序号") + " " + review.nonce,
      ].join("\n");
    }
    get("#signStatus").textContent = problem === "locked"
      ? t("Signing locked. Reopen the backup to continue.", "签名已锁定。请重新打开备份以继续。")
      : problem === "backup"
      ? t("Check the encrypted Web 0.5 backup and password.", "请核对网页版 0.5 的加密备份和密码。")
      : problem === "review"
        ? t("Check the draft, recipient, time and nonce.", "请核对草稿、收款地址、时间和序号。")
        : problem === "sign"
          ? t("Check your password and review the draft again.", "请核对密码并重新检查草稿。") : "";
  }
  function invalidate() {
    epoch++;
    if (url) view.URL.revokeObjectURL(url);
    url = "";
    review = null;
    problem = "";
    get("#signStatus").textContent = "";
    get("#signed").removeAttribute("href");
    get("#confirm").value = "";
    get("#txid").textContent = "";
    get("#check").textContent = "";
    get("#review").hidden = get("#result").hidden = true;
    get("#approval").hidden = false;
    get("#inspect").disabled = get("#sign").disabled = get("#recover").disabled = false;
  }
  function forget(resetFile = true) {
    if (timer !== undefined) view.clearTimeout(timer);
    lastActivity = timer = undefined;
    invalidate();
    backup = null;
    if (resetFile) get("#backup").value = "";
    get("#pass").value = get("#sender").textContent = get("#nonce").value = "";
    get("#unlocked").hidden = true;
  }
  function hide() {
    if (rehearsal === "running") {
      attempt++;
      rehearsal = "interrupted";
      showCheck();
    }
    lock();
  }
  function lock() {
    if (!lastActivity && !backup && !get("#pass").value && !get("#backup").value) return;
    forget();
    problem = "locked";
    show();
  }
  // Timer callbacks may be delayed when a mobile browser suspends a tab.
  // Recheck both clocks before accepting activity or async signing results.
  function expired() {
    const elapsed = lastActivity && Date.now() - lastActivity.wall;
    if (doc.hidden || (lastActivity && (elapsed < 0 || elapsed >= IDLE_MS ||
        (view.performance?.now() ?? 0) - lastActivity.tick >= IDLE_MS))) {
      lock();
      return true;
    }
    return false;
  }
  function arm() {
    if (timer !== undefined) view.clearTimeout(timer);
    lastActivity = { wall: Date.now(), tick: view.performance?.now() ?? 0 };
    timer = view.setTimeout?.(lock, IDLE_MS);
  }
  const current = seq => seq === epoch && !expired();
  doc.addEventListener?.("visibilitychange", () => {
    if (doc.hidden) hide();
    else expired();
  });
  doc.addEventListener?.("freeze", hide);
  for (const kind of ["input", "pointerdown", "keydown", "click"]) {
    get("#signPanel").addEventListener(kind, event => {
      if (expired()) {
        event.preventDefault();
        event.stopPropagation();
      } else if (lastActivity || kind === "input") arm();
    }, true);
  }
  get("#testRun").addEventListener("click", async () => {
    if (doc.hidden || rehearsal === "running") return;
    const seq = ++attempt;
    rehearsal = "running";
    showCheck();
    try {
      await rehearseRecovery(() => seq === attempt && !doc.hidden);
      if (seq === attempt) rehearsal = "pass";
    } catch {
      if (seq === attempt) rehearsal = "fail";
    } finally {
      if (seq === attempt) showCheck();
    }
  });
  get("#backup").addEventListener("change", () => {
    forget(false);
    if (doc.hidden) lock();
    else arm();
  });
  get("#forget").addEventListener("click", () => forget());
  get("#nonce").addEventListener("input", invalidate);
  get("#recover").addEventListener("click", async () => {
    if (expired()) return;
    const file = get("#backup").files?.[0], password = get("#pass").value;
    forget();
    arm();
    const seq = epoch;
    get("#recover").disabled = true;
    try {
      const restored = await recoverBackup(file, password);
      if (!current(seq)) return;
      backup = restored;
      get("#unlocked").hidden = false;
      get("#sender").textContent = checkedAddress(backup.address);
    } catch {
      if (current(seq)) { problem = "backup"; show(); }
    } finally {
      if (current(seq)) get("#recover").disabled = false;
    }
  });
  get("#inspect").addEventListener("click", async () => {
    if (!backup || expired()) return;
    invalidate();
    const seq = epoch;
    get("#inspect").disabled = true;
    try {
      const result = await reviewOffline(backup, draftFile, get("#nonce").value);
      if (!current(seq)) return;
      review = result;
      get("#review").hidden = false;
      show();
    } catch {
      if (current(seq)) { problem = "review"; show(); }
    } finally {
      if (current(seq)) get("#inspect").disabled = false;
    }
  });
  get("#sign").addEventListener("click", async () => {
    if (!review || get("#sign").disabled || expired()) return;
    const seq = epoch, secret = get("#confirm").value;
    get("#confirm").value = "";
    get("#sign").disabled = true;
    try {
      const tx = await signOffline(backup, secret, review, () => current(seq));
      if (!current(seq)) return;
      const blob = new Blob([JSON.stringify(tx)], { type: "application/json" });
      url = view.URL.createObjectURL(blob);
      get("#signed").href = url;
      get("#txid").textContent = txid(tx);
      get("#result").hidden = false;
      get("#approval").hidden = true;
    } catch {
      if (current(seq)) { invalidate(); problem = "sign"; show(); }
    }
  });
  forget();
  return {
    show, hide,
    setDraft(file) {
      invalidate();
      draftFile = file;
    },
  };
}
