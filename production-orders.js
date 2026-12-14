/* Production orders "สั่งแล้ว รอของ" (migration 43). Pure helpers: arrival is matched against STOCK IN movements. */
(function (root) {
  "use strict";
  const REVISED_DAYS = 182;   // same rule as the Plan Order file: no STOCK IN for 6 months = presumed cancelled/changed
  const MANAGERS = ["admin", "owner", "founder"];
  const canManage = role => MANAGERS.includes(role);
  const day = s => String(s || "").slice(0, 10);
  const isStockIn = m => m && m.kind === "in" && !m.deleted_at && String(m.customer || "").trim().toUpperCase() === "STOCK IN";
  const daysBetween = (from, to) => Math.floor((Date.parse(day(to) + "T00:00:00Z") - Date.parse(day(from) + "T00:00:00Z")) / 86400000);

  // orders [{id, lot, order_date}], lines [{id, order_id, item_id, item_label, qty, closed_at, close_note}],
  // entries = movements; today = "YYYY-MM-DD". Each STOCK IN on/after the order date fills the oldest order of that item first.
  function evaluate(orders, lines, entries, today) {
    const byOrder = new Map((orders || []).map(o => [o.id, o]));
    const pools = new Map();
    for (const m of entries || []) {
      if (!isStockIn(m)) continue;
      if (!pools.has(m.item_id)) pools.set(m.item_id, []);
      pools.get(m.item_id).push({ date: day(m.date), left: Number(m.qty) || 0 });
    }
    pools.forEach(p => p.sort((a, b) => a.date.localeCompare(b.date)));
    const sorted = (lines || []).map(l => ({ ...l, order: byOrder.get(l.order_id) })).filter(l => l.order)
      .sort((a, b) => day(a.order.order_date).localeCompare(day(b.order.order_date)) || String(a.order.lot).localeCompare(String(b.order.lot)) || String(a.id).localeCompare(String(b.id)));
    return sorted.map(l => {
      const qty = Number(l.qty) || 0, from = day(l.order.order_date);
      let received = 0, receivedDate = null;
      for (const p of l.item_id ? pools.get(l.item_id) || [] : []) {
        if (received >= qty) break;
        if (p.date < from || p.left <= 0) continue;
        const take = Math.min(p.left, qty - received);
        p.left -= take; received += take; receivedDate = p.date;
      }
      const days = daysBetween(from, today);
      const status = l.closed_at ? "closed" : received >= qty ? "received"
        : received > 0 ? "partial" : days > REVISED_DAYS ? "revised" : "waiting";
      return { ...l, qty, received, receivedDate, remaining: Math.max(0, qty - received), days, status, open: status === "waiting" || status === "partial" };
    });
  }

  // item_id -> {remaining, lots:[...], since} for lines still waiting (used to move items out of "ต้องสั่งผลิต").
  function openByItem(evaluated) {
    const map = new Map();
    for (const l of evaluated || []) {
      if (!l.open || !l.item_id) continue;
      const cur = map.get(l.item_id) || { remaining: 0, lots: [], since: day(l.order.order_date) };
      cur.remaining += l.remaining;
      if (!cur.lots.includes(l.order.lot)) cur.lots.push(l.order.lot);
      if (day(l.order.order_date) < cur.since) cur.since = day(l.order.order_date);
      map.set(l.item_id, cur);
    }
    return map;
  }

  // Next lot label after the highest "LOT NN" (keeps the two-digit style of the Plan Order file).
  function nextLot(orders) {
    const nums = (orders || []).map(o => /^\s*LOT\s*(\d+)\s*$/i.exec(o.lot)).filter(Boolean).map(m => Number(m[1]));
    const n = nums.length ? Math.max(...nums) + 1 : 1;
    return "LOT " + String(n).padStart(2, "0");
  }

  // Free text from the order dialog -> {item_id} when it names exactly one item by model or code, else {label}.
  function resolveItem(text, items) {
    const s = String(text || "").trim(); if (!s) return null;
    const key = s.toLowerCase().split(" · ")[0].trim();
    const hits = [...(items || [])].filter(it => [it.model, it.code].some(v => String(v || "").trim().toLowerCase() === key));
    return hits.length === 1 ? { item_id: hits[0].id } : { label: s };
  }

  root.SWEEO_PRODUCTION_ORDERS = { REVISED_DAYS, canManage, isStockIn, evaluate, openByItem, nextLot, resolveItem };
})(typeof window === "undefined" ? globalThis : window);
