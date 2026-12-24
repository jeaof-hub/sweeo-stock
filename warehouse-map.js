/* Warehouse floor plan: pure rules (no DOM, no 3D). One slot = one place on a 26 x 28 grid. */
(function (root) {
  "use strict";
  const COLS = 26, ROWS = 28, EDITORS = ["founder", "owner", "admin"];
  const colName = x => String.fromCharCode(65 + x);
  // Row names follow the old layout sheet: 1-8, then 10-29 (there was no row 9).
  const rowName = y => String(y < 8 ? y + 1 : y + 2);
  const cellName = (x, y) => colName(x) + rowName(y);
  const canEdit = role => EDITORS.includes(role);
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
  const inside = s => s.x >= 0 && s.y >= 0 && s.x + s.w <= COLS && s.y + s.d <= ROWS;
  const slotAt = (slots, x, y) => slots.find(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.d) || null;
  // Storage codes of an item: "AQ, AR" is two, "HB3 1 pcs." is HB3.
  const locCodes = loc => String(loc || "").split(",").map(p => p.trim().replace(/\s+\d+\s*pcs\.?$/i, "").toUpperCase()).filter(Boolean);

  // Splits each item's live balance over its pallets, in proportion to the quantities on the plan.
  // An unknown quantity counts as the average of the known ones. Whole numbers that add up exactly to the balance.
  function allocate(slots, balanceOf) {
    const places = new Map(), out = new Map();
    for (const s of slots) if (s.kind === "pallet") for (const l of s.lines || []) {
      if (!places.has(l.item)) places.set(l.item, []);
      places.get(l.item).push({ slot: s.id, qty: l.qty == null ? null : Number(l.qty) });
    }
    for (const [item, list] of places) {
      const known = list.filter(p => p.qty != null), sum = known.reduce((a, p) => a + p.qty, 0);
      const fallback = known.length && sum > 0 ? sum / known.length : 1;
      const weights = list.map(p => p.qty == null || !(sum > 0) ? fallback : p.qty), total = weights.reduce((a, b) => a + b, 0) || 1;
      const balance = Math.max(0, Math.round(Number(balanceOf(item)) || 0)), exact = weights.map(w => balance * w / total), qty = exact.map(Math.floor);
      let rest = balance - qty.reduce((a, b) => a + b, 0);
      exact.map((v, i) => [v - qty[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (rest > 0) { qty[i]++; rest--; } });
      const max = Math.max(...weights);
      list.forEach((p, i) => {
        if (!out.has(p.slot)) out.set(p.slot, new Map());
        out.get(p.slot).set(item, { qty: qty[i], full: max > 0 ? Math.min(1, qty[i] / max) : 0, places: list.length, exact: list.length === 1 || (known.length === list.length && sum === balance) });
      });
    }
    return out;
  }
  // Setting the real quantity of one pallet: the other pallets of that item share what is left.
  // Returns { changes: Map(slotId -> qty) } or { error }.
  function rebalance(slots, item, slotId, qty, balanceOf) {
    const balance = Math.max(0, Math.round(Number(balanceOf(item)) || 0)), now = allocate(slots, balanceOf);
    const others = slots.filter(s => s.kind === "pallet" && s.id !== slotId && (s.lines || []).some(l => l.item === item));
    if (qty > balance) return { error: "over", balance };
    if (!others.length) return qty === balance ? { changes: new Map([[slotId, qty]]) } : { error: "single", balance };
    const left = balance - qty, share = others.map(s => now.get(s.id)?.get(item)?.qty || 0), sum = share.reduce((a, b) => a + b, 0);
    const virtual = others.map((s, i) => ({ id: s.id, kind: "pallet", lines: [{ item, qty: sum ? share[i] : 1 }] })), split = allocate(virtual, () => left);
    const changes = new Map(others.map(s => [s.id, split.get(s.id).get(item).qty])); changes.set(slotId, qty);
    return { changes };
  }
  // Moving a slot. Empty floor: move. One slot of the same size in the way: swap. Otherwise refuse.
  function planMove(slots, id, x, y) {
    const slot = slots.find(s => s.id === id); if (!slot) return { error: "missing" };
    const target = { ...slot, x, y };
    if (!inside(target)) return { error: "outside" };
    if (x === slot.x && y === slot.y) return { slots: [] };
    const hit = slots.filter(s => s.id !== id && overlaps(s, target));
    if (!hit.length) return { slots: [target] };
    if (hit.length === 1 && hit[0].w === slot.w && hit[0].d === slot.d && hit[0].x === x && hit[0].y === y) return { slots: [target, { ...hit[0], x: slot.x, y: slot.y }], swap: hit[0] };
    return { error: "occupied" };
  }
  const itemsInZone = (slot, items) => { const code = String(slot.label || "").trim().toUpperCase(); return code ? items.filter(it => locCodes(it.loc).includes(code)) : []; };
  // Where an item stands: pallets that carry it, else the zone of its storage code.
  function placesOf(slots, item) {
    if (!item) return [];
    const pallets = slots.filter(s => s.kind === "pallet" && (s.lines || []).some(l => l.item === item.id));
    const codes = locCodes(item.loc), zones = slots.filter(s => s.kind === "zone" && codes.includes(String(s.label).trim().toUpperCase()));
    return [...pallets, ...zones].sort((a, b) => a.x - b.x || a.y - b.y);
  }
  // Items with stock that stand nowhere on the plan.
  const unplaced = (slots, items, balanceOf) => items.filter(it => Number(balanceOf(it.id)) > 0 && !placesOf(slots, it).length);
  // "5991300496T" → "496T", as written on the old plan.
  const shortCode = it => { const m = /(\d{3,4})T$/.exec(String(it?.code || "").trim()); return m ? `${m[1].replace(/^0(?=\d{3}$)/, /^59911/.test(it.code) ? "0" : "")}T` : String(it?.model || it?.spec || "").slice(0, 14); };
  root.SWEEO_WAREHOUSE_MAP = { COLS, ROWS, cellName, colName, rowName, canEdit, overlaps, inside, slotAt, locCodes, allocate, rebalance, planMove, itemsInZone, placesOf, unplaced, shortCode };
})(typeof window === "undefined" ? globalThis : window);
