/* Stock value at cost (founder/owner only). Pure helpers; database RLS decides who receives cost rows. */
(function (root) {
  "use strict";
  const SLOW_MONTHS = 24;
  // items: [{id, model, code, dept, type, avg_month}], balanceOf(id) -> number, costs: [{item_id, unit_cost, as_of}]
  function summarize(items, balanceOf, costs, { slowMonths = SLOW_MONTHS } = {}) {
    const costById = new Map((costs || []).map(c => [c.item_id, c]));
    const rows = [], missing = [], byDept = new Map();
    let total = 0, slow = 0, asOf = "";
    for (const it of items || []) {
      const bal = Number(balanceOf(it.id)) || 0;
      if (bal <= 0) continue;
      const c = costById.get(it.id);
      if (!c) { missing.push({ item: it, bal }); continue; }
      const unit = Number(c.unit_cost) || 0, value = unit * bal, avg = Number(it.avg_month) || 0;
      const cover = avg > 0 ? bal / avg : null, isSlow = cover === null || cover > slowMonths;
      rows.push({ item: it, bal, unit, value, cover, slow: isSlow });
      total += value; if (isSlow) slow += value;
      const d = it.dept || "–"; byDept.set(d, (byDept.get(d) || 0) + value);
      if (c.as_of && String(c.as_of) > asOf) asOf = String(c.as_of).slice(0, 10);
    }
    return { total, slow, asOf, rows, missing, byDept: [...byDept.entries()].sort((a, b) => b[1] - a[1]) };
  }
  function filterRows(rows, { query = "", sort = "value" } = {}) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = rows.filter(r => words.every(w => [r.item.model, r.item.code, r.item.dept, r.item.type].some(v => String(v || "").toLowerCase().includes(w))));
    const coverKey = r => r.cover === null ? Infinity : r.cover;
    if (sort === "cover") out.sort((a, b) => coverKey(b) - coverKey(a) || b.value - a.value);
    else if (sort === "slow") out.sort((a, b) => (b.slow - a.slow) || b.value - a.value);
    else out.sort((a, b) => b.value - a.value);
    return out;
  }
  root.SWEEO_STOCK_VALUE = { SLOW_MONTHS, summarize, filterRows };
})(typeof window === "undefined" ? globalThis : window);
