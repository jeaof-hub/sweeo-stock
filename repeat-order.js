// "สั่งเหมือนครั้งก่อน": find a customer's recent delivery notes and turn one into form lines.
(function (root) {
  const USABLE = new Set(["approved", "pending"]);

  // requests: dispatch_requests rows; keyOf(name) -> normalised customer key.
  // Newest first by document date, then creation time. Cancelled / rejected notes are skipped.
  function recentNotes(requests, keyOf, customer, limit = 3) {
    const key = keyOf(customer);
    if (!key) return [];
    return requests
      .filter(r => USABLE.has(r.status) && keyOf(r.customer) === key)
      .sort((a, b) => String(b.document_date || "").localeCompare(String(a.document_date || "")) || String(b.created_at || "").localeCompare(String(a.created_at || "")))
      .slice(0, limit);
  }

  // lines: the note's dispatch_request_lines; itemsById: Map of items.
  // Returns { rows, skipped }: rows to put in the form (voided lines dropped; quantity = approved, else requested),
  // skipped = names of lines whose item is gone or no longer active.
  function repeatLines(lines, itemsById) {
    const rows = [], skipped = [];
    for (const l of lines) {
      if (l.voided_at) continue;
      const qty = Number(l.approved_qty ?? l.requested_qty);
      const item = itemsById.get(l.item_id);
      if (!item || item.active === false) { skipped.push(l.model || l.code || l.item_id); continue; }
      if (!Number.isFinite(qty) || qty < 1) continue;
      rows.push({ item_id: l.item_id, qty, purpose: l.purpose || "sale", return_required: !!l.return_required, line_note: l.line_note || "" });
    }
    return { rows, skipped };
  }

  const api = { recentNotes, repeatLines };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SWEEO_REPEAT = api;
})(typeof window !== "undefined" ? window : globalThis);
