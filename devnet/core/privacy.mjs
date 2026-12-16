// Ephemeral browser input only. Stored encrypted wallets are never changed here.
export const IDLE_MS = 120000;
export function clearPasswords(root) {
  let cleared = false;
  for (const field of root.querySelectorAll('input[type="password"]')) {
    if (field.value) {
      field.value = "";
      cleared = true;
    }
  }
  return cleared;
}
export function watchPasswords(root, onClear, doc = document, view = window) {
  let timer;
  function clear() {
    view.clearTimeout(timer);
    if (clearPasswords(root)) onClear();
  }
  function arm() {
    view.clearTimeout(timer);
    if (doc.hidden) clear();
    else timer = view.setTimeout(clear, IDLE_MS);
  }
  function visibility() {
    if (doc.hidden) clear();
    else arm();
  }
  root.addEventListener("input", arm);
  root.addEventListener("change", arm);
  doc.addEventListener("visibilitychange", visibility);
  view.addEventListener("pagehide", clear);
  arm();
  return () => {
    view.clearTimeout(timer);
    root.removeEventListener("input", arm);
    root.removeEventListener("change", arm);
    doc.removeEventListener("visibilitychange", visibility);
    view.removeEventListener("pagehide", clear);
    clearPasswords(root);
  };
}

// A backgrounded tab cannot resume an unfinished local signing decision.
export function beginAction(doc = document, view = window) {
  let current = !doc.hidden;
  function cancel() {
    current = false;
  }
  function visibility() {
    if (doc.hidden) cancel();
  }
  doc.addEventListener("visibilitychange", visibility);
  view.addEventListener("pagehide", cancel);
  return {
    active: () => current && !doc.hidden,
    close() {
      cancel();
      doc.removeEventListener("visibilitychange", visibility);
      view.removeEventListener("pagehide", cancel);
    },
  };
}
