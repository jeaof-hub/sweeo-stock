import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
await import("../stock-count.js");
const SC = globalThis.SWEEO_STOCK_COUNT;

const items = [{ id: "A", model: "LKM-A", code: "1", loc: "R1" }, { id: "B", model: "LKM-B", code: "2" }, { id: "C", model: "Panel", code: "3", loc: "R2" }];
const bal = { A: 12, B: 7, C: 5 };
const lines = [{ item_id: "A", counted_qty: 14, counted_by: "u1", counted_at: "2026-12-12T07:00:00Z" }, { item_id: "B", counted_qty: 7, counted_by: "u2", counted_at: "2026-12-12T07:05:00Z" }];

test("roles", () => {
  for (const r of ["counter", "warehouse", "admin", "owner", "founder"]) assert.ok(SC.canCount(r));
  for (const r of ["auditor", "visitor", "", undefined]) assert.ok(!SC.canCount(r));
  assert.ok(!SC.canConfirm("warehouse")); assert.ok(!SC.canConfirm("counter")); for (const r of ["owner", "founder"]) assert.ok(SC.canConfirm(r));
  assert.ok(!SC.canConfirm("admin"), "admin may open and count but not confirm (migration 45)");
  for (const r of ["admin", "owner", "founder"]) assert.ok(SC.canManage(r));
  for (const r of ["warehouse", "counter", "auditor"]) assert.ok(!SC.canManage(r));
});

test("summarize counts, differences and the uncounted", () => {
  const s = SC.summarize(items, id => bal[id], lines);
  assert.equal(s.total, 3); assert.equal(s.counted, 2); assert.equal(s.todo, 1);
  assert.equal(s.diffItems, 1); assert.equal(s.plus, 2); assert.equal(s.minus, 0);
  const c = s.rows.find(r => r.item.id === "C"); assert.equal(c.counted, null); assert.equal(c.diff, null);
  const s2 = SC.summarize(items, id => bal[id], [...lines, { item_id: "C", counted_qty: 0 }]);
  assert.equal(s2.minus, 5); assert.equal(s2.diffItems, 2);
});

test("applied rounds use the stored system quantity", () => {
  const s = SC.summarize(items, () => 999, [{ item_id: "A", counted_qty: 14, system_qty: "12" }]);
  assert.equal(s.rows[0].bal, 12); assert.equal(s.rows[0].diff, 2);
});

test("filter rows", () => {
  const s = SC.summarize(items, id => bal[id], lines);
  assert.deepEqual(SC.filterRows(s.rows, { filter: "todo" }).map(r => r.item.id), ["C"]);
  assert.deepEqual(SC.filterRows(s.rows, { filter: "done" }).map(r => r.item.id), ["A", "B"]);
  assert.deepEqual(SC.filterRows(s.rows, { filter: "diff" }).map(r => r.item.id), ["A"]);
  assert.deepEqual(SC.filterRows(s.rows, { query: "r2" }).map(r => r.item.id), ["C"]);
  assert.deepEqual(SC.filterRows(s.rows, { query: "lkm 2" }).map(r => r.item.id), ["B"]);
});

test("parse quantities", () => {
  assert.equal(SC.parseQty(""), null); assert.equal(SC.parseQty("  "), null);
  assert.equal(SC.parseQty("0"), 0); assert.equal(SC.parseQty("1,250"), 1250); assert.equal(SC.parseQty(" 12 "), 12);
  for (const bad of ["-1", "1.5", "abc", "12a", "999999999999"]) assert.equal(SC.parseQty(bad), undefined, bad);
});

test("CSV export", () => {
  const s = SC.summarize(items, id => bal[id], lines);
  const csv = SC.toCsv(s.rows, id => ({ u1: "Somchai, W" })[id] || "");
  assert.ok(csv.startsWith("﻿รหัส,รุ่น"));
  const rows = csv.slice(1).split("\r\n");
  assert.equal(rows.length, 4);
  assert.equal(rows[1], '1,LKM-A,,R1,12,14,2,"Somchai, W",2026-12-12 07:00');
  assert.equal(rows[3], "3,Panel,,R2,5,,,,");
});

test("app wiring", async () => {
  const [app, html, sw, sql] = await Promise.all(["app.js", "index.html", "sw.js", "supabase/41_stock_count.sql"].map(f => readFile(new URL("../" + f, import.meta.url), "utf8")));
  assert.match(html, /<script src="stock-count\.js\?v=5"><\/script>[\s\S]*?<script src="app\.js/);
  assert.ok(sw.includes('"./stock-count.js?v=5"'));
  assert.match(app, /\$\("tabCount"\)\.hidden = !SC\.canCount\(currentRole\)/);
  for (const rpc of ["open_stock_count", "set_stock_count_line", "apply_stock_count", "cancel_stock_count"]) {
    assert.ok(app.includes(`sb.rpc("${rpc}"`), rpc);
    assert.match(sql, new RegExp(`grant execute on function public\\.${rpc}\\(`), rpc);
  }
  assert.match(sql, /create trigger movements_stock_count_lock before insert or update on public\.movements/);
  assert.match(sql, /create trigger items_stock_count_lock before insert or update of opening on public\.items/);
  assert.match(sql, /stock_counts_one_open on public\.stock_counts \(\(true\)\) where status = 'open'/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)/i);
});

test("tick fills the system quantity only when it is a whole number", () => {
  assert.equal(SC.matchQty(12), 12); assert.equal(SC.matchQty("0"), 0);
  assert.equal(SC.matchQty(2.5), null); assert.equal(SC.matchQty(-3), null); assert.equal(SC.matchQty("x"), null);
});

test("department chips: list, filter and scope", () => {
  const its = [{ id: "A", model: "LKM-A", dept: "Retail" }, { id: "B", model: "LKM-B", dept: "Project" }, { id: "C", model: "Spare", dept: "SPARE" }, { id: "D", model: "Bulb", dept: "Retail" }, { id: "E", model: "X", dept: "" }];
  assert.deepEqual(SC.deptList(its).map(d => d.dept), ["Retail", "Project", "SPARE"]);
  assert.equal(SC.deptList(its)[0].count, 2);
  assert.ok(SC.inDepts(its[2], [])); assert.ok(SC.inDepts(its[2])); assert.ok(!SC.inDepts(its[2], ["Retail", "Project"]));
  const s = SC.summarize(its, () => 1, [{ item_id: "A", counted_qty: 1 }, { item_id: "C", counted_qty: 3 }]);
  const both = ["Retail", "Project"];
  assert.deepEqual(SC.filterRows(s.rows, { depts: both }).map(r => r.item.id), ["A", "B", "D"]);
  assert.deepEqual(SC.filterRows(s.rows, { depts: both, filter: "todo" }).map(r => r.item.id), ["B", "D"]);
  assert.deepEqual(SC.filterRows(s.rows, { filter: "todo" }).map(r => r.item.id), ["B", "D", "E"]);
  const scoped = SC.summarize(its.filter(it => SC.inDepts(it, both)), () => 1, [{ item_id: "A", counted_qty: 1 }, { item_id: "C", counted_qty: 3 }]);
  assert.equal(scoped.total, 3); assert.equal(scoped.counted, 1); assert.equal(scoped.todo, 2); assert.equal(scoped.diffItems, 0);
});

test("department chips wiring: remembered per device, confirm dialog still covers every department", async () => {
  const [app, html] = await Promise.all(["app.js", "index.html"].map(f => readFile(new URL("../" + f, import.meta.url), "utf8")));
  assert.match(html, /<div class="chips" id="countDepts" role="group" aria-label="เลือกแผนกที่นับ" hidden><\/div>/);
  assert.ok(app.includes('localStorage.setItem("sweeo-count-depts"'));
  assert.match(app, /async function applyCount\(\) \{[\s\S]*?const s = countSummary\(\);/);
  assert.match(app, /UX\.holdToConfirm\(\$\("countApplyBtn"\), \{ onConfirm: applyCount, keyboardConfirm: \(\) => applyCountText\(countSummary\(\)\)/);
  assert.match(app, /function renderCountCards\(\) \{\s*if \(!stockCount\) return;\s*const s = countSummary\(true\);/);
});

test("ERP count list: mismatch, filter and CSV columns", () => {
  const list = [{ id: "A", model: "LKM-A", code: "599A", erp_code: "599A", erp_qty: 15, erp_tags: "000003" }, { id: "B", model: "LKM-B", code: "599B", erp_qty: 7, erp_tags: "000004–000005" }];
  const s = SC.summarize(list, id => ({ A: 12, B: 7 })[id], [{ item_id: "A", counted_qty: 15, counted_by: "u1", counted_at: "2026-12-20T03:00:00Z" }]);
  assert.equal(s.erpMismatch, 1); assert.equal(s.rows[0].erpDiff, 3); assert.equal(s.rows[1].erpDiff, 0);
  assert.deepEqual(SC.filterRows(s.rows, { filter: "erpdiff" }).map(r => r.item.id), ["A"]);
  assert.deepEqual(SC.filterRows(s.rows, { query: "000005" }).map(r => r.item.id), ["B"]);
  const csv = SC.toCsv(s.rows, () => "W").slice(1).split("\r\n");
  assert.match(csv[0], /ใบนับ ERP,ยอด ERP,นับได้−ERP$/);
  assert.equal(csv[1], "599A,LKM-A,,,12,15,3,W,2026-12-20 03:00,000003,15,0");
  assert.equal(csv[2], "599B,LKM-B,,,7,,,,,000004–000005,7,");
  assert.equal(SC.summarize([{ id: "Z" }], () => 1, []).erpMismatch, 0);
});

test("closedNotice says who closed the round on other devices", () => {
  const names = id => ({ u1: "Aui", u2: "Aof" })[id];
  assert.equal(SC.closedNotice({ status: "applied", closed_by: "u1", adjusted_items: 8 }, names, "u2"), "Aui ยืนยันปรับยอดรอบนับแล้ว ปรับ 8 รายการ");
  assert.equal(SC.closedNotice({ status: "applied", closed_by: "u1", adjusted_items: 8 }, names, "u1"), null);
  assert.equal(SC.closedNotice({ status: "applied", closed_by: "x", adjusted_items: 0 }, names, "u2"), "ยืนยันปรับยอดรอบนับแล้ว ปรับ 0 รายการ");
  assert.equal(SC.closedNotice({ status: "cancelled", closed_by: "u2" }, names, "u1"), "Aof ยกเลิกรอบนับแล้ว");
  assert.equal(SC.closedNotice(undefined, names, "u1"), "รอบนับถูกปิดแล้ว");
});

test("only owner/founder see the confirm bar; others see who confirms", () => {
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8"), html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(app, /\$\("countConfirmBar"\)\.hidden = !open \|\| !confirmer/);
  assert.match(app, /\$\("countOpenBox"\)\.hidden = !!open \|\| !manager/);
  assert.ok(html.includes('id="countClosedNote"') && html.includes('id="countConfirmNote"'));
});
