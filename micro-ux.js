/* Small interaction helpers (Dec 2026, from the "15 micro-interactions" list):
   - loading button: a button that its own click disables shows a spinner until it is enabled again
   - badge bump: tab badges (รออนุมัติ, INV) pop when their number goes up
   - hold to confirm: high-stakes buttons need a 1.5 s press instead of an easy-to-dismiss confirm()
   - pull to refresh: in the installed app (no browser reload there), pull down at the top to refresh */
(function (root) {
  "use strict";
  const doc = root.document;
  const reduceMotion = () => root.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  /* ---------- loading button ---------- */
  let lastPressed = null, lastPressedAt = 0;
  function watchBusyButtons(scope = doc) {
    scope.addEventListener("click", e => { const b = e.target.closest?.("button"); if (b) { lastPressed = b; lastPressedAt = Date.now(); } }, true);
    new MutationObserver(records => {
      for (const r of records) {
        const b = r.target;
        if (!(b instanceof root.HTMLButtonElement)) continue;
        if (b.disabled && b === lastPressed && Date.now() - lastPressedAt < 1500) { b.classList.add("busy"); b.setAttribute("aria-busy", "true"); }
        else if (!b.disabled && b.classList.contains("busy") && !b.dataset.keepBusy) { b.classList.remove("busy"); b.removeAttribute("aria-busy"); }
      }
    }).observe(scope.body || scope, { subtree: true, attributes: true, attributeFilter: ["disabled"] });
  }

  /* ---------- scroll lock while a dialog is open ---------- */
  // iPhone scrolls the page behind a modal dialog when the dialog content reaches its end; freeze the page instead.
  function lockScrollWhileDialogOpen() {
    const html = doc.documentElement;
    let locked = false, savedY = 0;
    const anyOpen = () => !!doc.querySelector("dialog[open]") || !!doc.querySelector(".delivery-note-overlay:not([hidden])");
    const sync = () => {
      const want = anyOpen();
      if (want && !locked) {
        savedY = root.scrollY; html.style.setProperty("--locked-top", `-${savedY}px`); html.classList.add("scroll-locked"); locked = true;
      } else if (!want && locked) {
        html.classList.remove("scroll-locked"); html.style.removeProperty("--locked-top"); locked = false;
        root.scrollTo(0, savedY);
      }
    };
    new MutationObserver(sync).observe(doc.body, { subtree: true, attributes: true, attributeFilter: ["open", "hidden"], childList: true });
    sync();
    return { sync, isLocked: () => locked };
  }

  /* ---------- badge bump ---------- */
  const numberIn = text => Number(String(text || "").replace(/[^\d]/g, "")) || 0;
  function bumpOnIncrease(el) {
    if (!el) return;
    let last = numberIn(el.textContent);
    new MutationObserver(() => {
      const now = numberIn(el.textContent);
      if (now > last && !reduceMotion()) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
      last = now;
    }).observe(el, { childList: true, characterData: true, subtree: true });
    el.addEventListener("animationend", () => el.classList.remove("bump"));
  }

  /* ---------- hold to confirm ---------- */
  // Pointer: hold for `ms`; the button fills up and onConfirm runs once. Keyboard (Enter/Space click) falls back to confirm().
  function holdToConfirm(button, { ms = 1500, onConfirm, keyboardConfirm, hint = "กดค้างไว้เพื่อยืนยัน" }) {
    let timer = null, started = 0, frame = 0;
    button.classList.add("hold-confirm");
    button.dataset.holdHint = hint;
    const stop = () => { clearTimeout(timer); cancelAnimationFrame(frame); timer = null; button.style.setProperty("--hold", "0"); button.classList.remove("holding"); };
    const tick = () => { button.style.setProperty("--hold", String(Math.min(1, (Date.now() - started) / ms))); if (timer) frame = requestAnimationFrame(tick); };
    button.addEventListener("pointerdown", e => {
      if (button.disabled || (e.button !== undefined && e.button !== 0)) return;
      e.preventDefault();
      started = Date.now(); button.classList.add("holding");
      try { button.setPointerCapture?.(e.pointerId); } catch (_) {}
      timer = setTimeout(() => { stop(); onConfirm(); }, ms);
      frame = requestAnimationFrame(tick);
    });
    for (const ev of ["pointerup", "pointercancel", "pointerleave", "lostpointercapture"]) button.addEventListener(ev, () => { if (timer) stop(); });
    button.addEventListener("contextmenu", e => e.preventDefault());
    button.addEventListener("click", e => {
      if (e.detail !== 0) return;            // a pointer press is handled by the hold above
      if (button.disabled) return;
      if (!keyboardConfirm || root.confirm(keyboardConfirm())) onConfirm();
    });
    return { cancel: stop };
  }

  // Replacement for window.confirm() on important deletes: a dialog whose confirm button must be held.
  // Resolves true when held (or pressed with the keyboard), false on cancel / Esc.
  function confirmHold(message, { title = "", confirmLabel = "ลบ", cancelLabel = "ยกเลิก", hint = "กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน", ms = 1500 } = {}) {
    const opener = doc.activeElement;   // the button that asked; it shows the spinner once the hold confirms
    return new Promise(resolve => {
      const dlg = doc.createElement("dialog");
      dlg.className = "hold-dialog";
      dlg.innerHTML = `<div class="dlg"><div class="dlg-head"><div><h2></h2></div></div><div class="dlg-body"><p class="hold-message"></p><p class="note hold-hint"></p></div><div class="dlg-foot"><button class="btn" type="button" data-hold-cancel></button><button class="btn danger" type="button" data-hold-ok></button></div></div>`;
      dlg.querySelector("h2").textContent = title; dlg.querySelector(".dlg-head").hidden = !title;
      dlg.querySelector(".hold-message").textContent = message;
      dlg.querySelector(".hold-hint").textContent = hint;
      const ok = dlg.querySelector("[data-hold-ok]"), cancel = dlg.querySelector("[data-hold-cancel]");
      ok.textContent = confirmLabel; cancel.textContent = cancelLabel;
      let result = false;
      holdToConfirm(ok, { ms, hint, onConfirm: () => { result = true; dlg.close(); } });
      cancel.addEventListener("click", () => dlg.close());
      dlg.addEventListener("close", () => {
        dlg.remove();
        if (result && opener instanceof root.HTMLButtonElement) { lastPressed = opener; lastPressedAt = Date.now(); }
        resolve(result);
      });
      doc.body.appendChild(dlg);
      dlg.showModal();
      cancel.focus();
    });
  }

  /* ---------- pull to refresh ---------- */
  const isStandalone = () => root.matchMedia?.("(display-mode: standalone)").matches || root.navigator?.standalone === true;
  function scrollableParentAtTop(el) {
    for (let n = el; n && n !== doc.body; n = n.parentElement) {
      const style = root.getComputedStyle(n);
      if (/(auto|scroll)/.test(style.overflowY) && n.scrollHeight > n.clientHeight + 1 && n.scrollTop > 0) return false;
    }
    return true;
  }
  function pullToRefresh({ onRefresh, threshold = 72, force = false }) {
    if (!force && !isStandalone()) return null;   // browsers already have their own pull-to-refresh
    const indicator = doc.createElement("div");
    indicator.className = "ptr"; indicator.setAttribute("aria-hidden", "true"); indicator.innerHTML = "<span>↻</span>";
    doc.body.appendChild(indicator);
    let startY = null, startX = 0, pull = 0, busy = false;
    const blocked = target => busy || root.scrollY > 0 || doc.querySelector("dialog[open], .delivery-note-overlay:not([hidden])") || !scrollableParentAtTop(target);
    const show = () => { indicator.style.setProperty("--pull", String(Math.min(1, pull / threshold))); indicator.style.transform = `translate(-50%, ${Math.min(pull, threshold * 1.4) - 48}px)`; indicator.classList.toggle("ready", pull >= threshold); };
    const reset = () => { startY = null; pull = 0; indicator.classList.remove("ready", "visible"); indicator.style.transform = ""; };
    doc.addEventListener("touchstart", e => { if (e.touches.length !== 1 || blocked(e.target)) return; startY = e.touches[0].clientY; startX = e.touches[0].clientX; pull = 0; }, { passive: true });
    doc.addEventListener("touchmove", e => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY, dx = Math.abs(e.touches[0].clientX - startX);
      if (dy <= 0 || dx > dy || root.scrollY > 0) { reset(); return; }
      pull = dy * 0.5; indicator.classList.add("visible"); show();
    }, { passive: true });
    doc.addEventListener("touchend", async () => {
      if (startY === null) return;
      const go = pull >= threshold; startY = null;
      if (!go) { reset(); return; }
      busy = true; indicator.classList.add("spinning");
      try { await onRefresh(); } finally { busy = false; indicator.classList.remove("spinning"); reset(); }
    });
    return indicator;
  }

  root.SWEEO_UX = { lockScrollWhileDialogOpen, watchBusyButtons, bumpOnIncrease, holdToConfirm, confirmHold, pullToRefresh, numberIn, isStandalone };
})(window);
