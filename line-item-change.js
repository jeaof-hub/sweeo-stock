/* Changing the item on an approved delivery-note line (migration 46): who may, and how the typed item is found. */
(function (root) {
  "use strict";
  const ROLES = ["owner", "founder"];
  const canChangeRole = role => ROLES.includes(role);
  // Same conditions the database checks, so the button only shows where the change can succeed.
  function canChange({ role, request, line, returned = 0, countOpen = false }) {
    return canChangeRole(role) && request?.status === "approved" && !!line && !line.voided_at && !!line.movement_id
      && line.qty_change_status !== "pending" && !(Number(returned) > 0) && !countOpen;
  }
  // Option text shown in the item list; the code after " · " makes duplicate model names distinct.
  const optionText = it => [it.model || "", it.code || ""].filter(Boolean).join(" · ");
  function options(items, excludeId) {
    return [...(items || [])].filter(it => it.id !== excludeId && it.active !== false && (it.model || it.code))
      .sort((a, b) => String(a.model || a.code).localeCompare(String(b.model || b.code)))
      .map(it => ({ id: it.id, value: optionText(it), label: [it.spec, it.dept].filter(Boolean).join(" · ") }));
  }
  // Typed text → one item, or null. Accepts "model · code", a code, or a model name that only one item has.
  function resolve(text, items) {
    const s = String(text || "").trim().toLowerCase(); if (!s) return null;
    const list = [...(items || [])].filter(it => it.active !== false);
    const norm = v => String(v || "").trim().toLowerCase();
    const exact = list.filter(it => norm(optionText(it)) === s);
    if (exact.length === 1) return exact[0];
    const byCode = list.filter(it => norm(it.code) && norm(it.code) === s);
    if (byCode.length === 1) return byCode[0];
    const byModel = list.filter(it => norm(it.model) && norm(it.model) === s);
    return byModel.length === 1 ? byModel[0] : null;
  }
  root.SWEEO_LINE_ITEM_CHANGE = { ROLES, canChangeRole, canChange, optionText, options, resolve };
})(typeof window === "undefined" ? globalThis : window);
