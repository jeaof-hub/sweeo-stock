/* Stock count rounds (migration 41). Pure helpers; the database enforces who may count, confirm and the stock lock. */
(function (root) {
  "use strict";
  const COUNTERS = ["counter", "warehouse", "admin", "owner", "founder"];   // counter = ผู้ตรวจนับ (migration 42)
  const MANAGERS = ["admin", "owner", "founder"];     // open a round, download CSV
  const CONFIRMERS = ["owner", "founder"];             // confirm (apply) or cancel a round (migration 45)
  const canCount = role => COUNTERS.includes(role);
  const canManage = role => MANAGERS.includes(role);
  const canConfirm = role => CONFIRMERS.includes(role);
  // Message for other devices when the open round disappears. round: the closed round if this user can still read it
  // (counters cannot), nameOf(id) -> display name, me: own user id. Returns null when this user closed it.
  function closedNotice(round, nameOf, me) {
    if (round && me && round.closed_by === me) return null;
    const who = round && nameOf(round.closed_by);
    if (round?.status === "applied") return who ? `${who} ยืนยันปรับยอดรอบนับแล้ว ปรับ ${Number(round.adjusted_items) || 0} รายการ` : `ยืนยันปรับยอดรอบนับแล้ว ปรับ ${Number(round.adjusted_items) || 0} รายการ`;
    if (round?.status === "cancelled") return who ? `${who} ยกเลิกรอบนับแล้ว` : "รอบนับถูกยกเลิกแล้ว";
    return "รอบนับถูกปิดแล้ว";
  }

  // items: active items [{id, model, code, ...}], balanceOf(id) -> number, lines: [{item_id, counted_qty, counted_by, counted_at, system_qty}]
  // For an applied round the stored system_qty is used, so the result shows what was adjusted at the time.
  function summarize(items, balanceOf, lines) {
    const byItem = new Map((lines || []).map(l => [l.item_id, l]));
    const rows = [];
    let counted = 0, diffItems = 0, plus = 0, minus = 0, erpMismatch = 0;
    for (const it of items || []) {
      const line = byItem.get(it.id) || null;
      const bal = line && line.system_qty != null ? Number(line.system_qty) : Number(balanceOf(it.id)) || 0;
      const qty = line ? Number(line.counted_qty) : null;
      const diff = line ? qty - bal : null;
      // ERP count list (migration 44): how far the ERP quantity is from the app's balance, to see what to count carefully.
      const erpDiff = it.erp_qty == null ? null : Number(it.erp_qty) - bal;
      if (erpDiff) erpMismatch++;
      if (line) {
        counted++;
        if (diff !== 0) { diffItems++; if (diff > 0) plus += diff; else minus -= diff; }
      }
      rows.push({ item: it, bal, counted: qty, diff, line, erpDiff });
    }
    return { rows, total: rows.length, counted, todo: rows.length - counted, diffItems, plus, minus, erpMismatch };
  }

  // Departments present among the items, most items first. Used for the department chips.
  function deptList(items) {
    const n = new Map();
    for (const it of items || []) { const d = String(it.dept || "").trim(); if (d) n.set(d, (n.get(d) || 0) + 1); }
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([dept, count]) => ({ dept, count }));
  }
  // depts: selected departments; empty or missing means every department.
  const inDepts = (item, depts) => !depts || !depts.length || depts.includes(String(item?.dept || "").trim());

  function filterRows(rows, { query = "", filter = "all", depts = [] } = {}) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter(r => {
      if (!inDepts(r.item, depts)) return false;
      if (filter === "todo" && r.line) return false;
      if (filter === "done" && !r.line) return false;
      if (filter === "diff" && !(r.line && r.diff !== 0)) return false;
      if (filter === "erpdiff" && !r.erpDiff) return false;
      return words.every(w => [r.item.model, r.item.code, r.item.spec, r.item.dept, r.item.type, r.item.loc, r.item.erp_code, r.item.erp_tags]
        .some(v => String(v || "").toLowerCase().includes(w)));
    });
  }

  // Integer >= 0, or null for an empty box (removes the count). Anything else is invalid (undefined).
  function parseQty(text) {
    const s = String(text ?? "").replace(/,/g, "").trim();
    if (s === "") return null;
    if (!/^\d+$/.test(s)) return undefined;
    const n = Number(s);
    return n <= 100000000 ? n : undefined;
  }

  const csvCell = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  function toCsv(rows, nameOf = id => id) {
    const erp = rows.some(r => r.item.erp_qty != null);   // round opened on the ERP count list (migration 44)
    const head = ["รหัส", "รุ่น", "แผนก", "ที่เก็บ", "ยอดในระบบ", "นับได้", "ส่วนต่าง", "ผู้นับ", "เวลานับ", ...(erp ? ["ใบนับ ERP", "ยอด ERP", "นับได้−ERP"] : [])];
    const body = rows.map(r => [r.item.code, r.item.model, r.item.dept, r.item.loc, r.bal, r.counted ?? "", r.diff ?? "",
      r.line ? nameOf(r.line.counted_by) : "", r.line ? String(r.line.counted_at || "").slice(0, 16).replace("T", " ") : "",
      ...(erp ? [r.item.erp_tags || "", r.item.erp_qty ?? "", r.counted != null && r.item.erp_qty != null ? r.counted - r.item.erp_qty : ""] : [])]);
    return "﻿" + [head, ...body].map(row => row.map(csvCell).join(",")).join("\r\n");
  }

  // Quantity the "✓ ตรง" button fills in: the system balance, only when it is a whole number 0 or more.
  const matchQty = bal => { const n = Number(bal); return Number.isInteger(n) && n >= 0 ? n : null; };

  root.SWEEO_STOCK_COUNT = { canCount, canManage, canConfirm, closedNotice, summarize, filterRows, parseQty, toCsv, matchQty, deptList, inDepts };
})(typeof window === "undefined" ? globalThis : window);
