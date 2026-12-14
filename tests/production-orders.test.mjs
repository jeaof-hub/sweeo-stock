import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
await import("../production-orders.js");
const PO = globalThis.SWEEO_PRODUCTION_ORDERS;

const orders = [{ id: "o27", lot: "LOT 27", order_date: "2026-08-20" }, { id: "o28", lot: "LOT 28", order_date: "2026-11-06" }];
const lines = [
  { id: "a", order_id: "o28", item_id: "A", qty: 500 },
  { id: "b", order_id: "o28", item_id: null, item_label: "T8 no box", qty: 1000 },
  { id: "c", order_id: "o27", item_id: "A", qty: 600 },
  { id: "d", order_id: "o28", item_id: "B", qty: 300 },
];
const mv = (item_id, date, qty, extra = {}) => ({ item_id, date, qty, kind: "in", customer: "STOCK IN", ...extra });

test("roles", () => {
  for (const r of ["admin", "owner", "founder"]) assert.ok(PO.canManage(r));
  for (const r of ["warehouse", "auditor", "counter", undefined]) assert.ok(!PO.canManage(r));
});

test("nothing arrived: lines wait, item on order", () => {
  const ev = PO.evaluate(orders, lines, [], "2026-12-14");
  const a = ev.find(l => l.id === "a");
  assert.equal(a.status, "waiting"); assert.equal(a.received, 0); assert.equal(a.days, 38); assert.ok(a.open);
  assert.equal(ev.find(l => l.id === "b").status, "waiting");
  const map = PO.openByItem(ev);
  assert.deepEqual(map.get("A"), { remaining: 1100, lots: ["LOT 27", "LOT 28"], since: "2026-08-20" });
  assert.ok(!map.has(null));
});

test("stock-ins fill the oldest order first and only count on/after the order date", () => {
  const ev = PO.evaluate(orders, lines, [mv("A", "2026-08-01", 999), mv("A", "2026-11-05", 600), mv("A", "2026-12-01", 200), mv("B", "2026-12-02", 300)], "2026-12-14");
  const c = ev.find(l => l.id === "c"), a = ev.find(l => l.id === "a"), d = ev.find(l => l.id === "d");
  assert.equal(c.status, "received"); assert.equal(c.received, 600); assert.equal(c.receivedDate, "2026-11-05");
  assert.equal(a.status, "partial"); assert.equal(a.received, 200); assert.equal(a.remaining, 300); assert.ok(a.open);
  assert.equal(d.status, "received"); assert.ok(!d.open);
  assert.deepEqual(PO.openByItem(ev).get("A").remaining, 300);
  assert.ok(!PO.openByItem(ev).has("B"));
});

test("only STOCK IN counts (not returns, rework or adjustments, not deleted)", () => {
  const ev = PO.evaluate(orders, lines, [
    mv("B", "2026-12-01", 100, { customer: "Return Rework items" }), mv("B", "2026-12-01", 100, { customer: "ปรับยอดตามการตรวจนับ" }),
    mv("B", "2026-12-01", 100, { kind: "out" }), mv("B", "2026-12-01", 100, { deleted_at: "2026-12-02" }), mv("B", "2026-12-03", 50, { customer: " stock in " }),
  ], "2026-12-14");
  assert.equal(ev.find(l => l.id === "d").received, 50);
});

test("closed and long-overdue lines are no longer on order", () => {
  const ev = PO.evaluate(orders, [{ ...lines[0], closed_at: "2026-12-10", close_note: "factory cancelled" }, lines[2]], [], "2027-03-01");
  assert.equal(ev.find(l => l.id === "a").status, "closed");
  const c = ev.find(l => l.id === "c"); assert.equal(c.status, "revised"); assert.ok(c.days > PO.REVISED_DAYS);
  assert.equal(PO.openByItem(ev).size, 0);
});

test("next lot and item matching", () => {
  assert.equal(PO.nextLot(orders), "LOT 29"); assert.equal(PO.nextLot([]), "LOT 01"); assert.equal(PO.nextLot([{ lot: "lot 7" }, { lot: "X" }]), "LOT 08");
  const items = [{ id: "A", model: "LKM-A", code: "599A" }, { id: "B", model: "LKM-B", code: "599B" }, { id: "C", model: "DUP", code: "1" }, { id: "D", model: "DUP", code: "2" }];
  assert.deepEqual(PO.resolveItem("lkm-a", items), { item_id: "A" });
  assert.deepEqual(PO.resolveItem("599B", items), { item_id: "B" });
  assert.deepEqual(PO.resolveItem("LKM-B · 599B", items), { item_id: "B" });
  assert.deepEqual(PO.resolveItem("DUP", items), { label: "DUP" });
  assert.deepEqual(PO.resolveItem("T8 18W no box", items), { label: "T8 18W no box" });
  assert.equal(PO.resolveItem("  ", items), null);
});

test("app wiring", async () => {
  const [app, html, sw, sql] = await Promise.all(["app.js", "index.html", "sw.js", "supabase/43_production_orders.sql"].map(f => readFile(new URL("../" + f, import.meta.url), "utf8")));
  assert.match(html, /<script src="production-orders\.js\?v=1"><\/script>[\s\S]*?<script src="app\.js/);
  assert.ok(sw.includes('"./production-orders.js?v=1"'));
  for (const rpc of ["create_production_order", "close_production_order_line"]) {
    assert.ok(app.includes(`sb.rpc("${rpc}"`), rpc);
    assert.match(sql, new RegExp(`grant execute on function public\\.${rpc}\\(`), rpc);
  }
  assert.match(app, /filter\(x => !onOrder\.has\(x\.id\)\)/, "dashboard reorder list drops items already ordered");
  assert.doesNotMatch(sql, /grant (insert|update|delete)/i);
  assert.match(sql, /using \(public\.is_reader\(\)\)/);
});
