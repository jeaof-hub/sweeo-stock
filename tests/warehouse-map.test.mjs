import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
await import("../warehouse-map.js"); const M = globalThis.SWEEO_WAREHOUSE_MAP;
const p = (id, x, y, lines, more = {}) => ({ id, x, y, w: 1, d: 1, kind: "pallet", label: "", lines, ...more });
const sum = (split, item) => [...split.values()].reduce((a, m) => a + (m.get(item)?.qty || 0), 0);

test("cell names follow the layout sheet, which has no row 9", () => { assert.equal(M.cellName(0, 0), "A1"); assert.equal(M.cellName(1, 7), "B8"); assert.equal(M.cellName(1, 8), "B10"); assert.equal(M.cellName(25, 27), "Z29"); });
test("pallet quantities always add up to the live balance", () => {
  const slots = [p("a", 0, 0, [{ item: "i", qty: 300 }]), p("b", 1, 0, [{ item: "i", qty: 200 }]), p("c", 2, 0, [{ item: "i", qty: null }])];
  for (const bal of [0, 1, 2, 7, 100, 499, 500, 1001]) assert.equal(sum(M.allocate(slots, () => bal), "i"), bal);
  assert.equal(sum(M.allocate(slots, () => -5), "i"), 0, "a negative balance shows as empty");
  assert.equal(M.allocate(slots, () => 500).get("a").get("i").exact, false);
  assert.equal(M.allocate(slots.slice(0, 2), () => 500).get("a").get("i").exact, true);
  assert.equal(sum(M.allocate([p("a", 0, 0, [{ item: "i", qty: 0 }]), p("b", 1, 0, [{ item: "i", qty: 0 }])], () => 9), "i"), 9);
});
test("setting one pallet lets the others share the rest", () => {
  const slots = [p("a", 0, 0, [{ item: "i", qty: 300 }]), p("b", 1, 0, [{ item: "i", qty: 200 }]), p("c", 2, 0, [{ item: "i", qty: 100 }])];
  const r = M.rebalance(slots, "i", "a", 50, () => 600); assert.equal(r.changes.get("a"), 50); assert.equal([...r.changes.values()].reduce((a, b) => a + b, 0), 600);
  assert.equal(M.rebalance(slots, "i", "a", 601, () => 600).error, "over"); assert.equal(M.rebalance(slots.slice(0, 1), "i", "a", 5, () => 600).error, "single");
  assert.deepEqual([...M.rebalance(slots, "i", "a", 600, () => 600).changes.values()].sort((a, b) => a - b), [0, 0, 600]);
});
test("moving: empty floor moves, a pallet swaps, a room refuses, outside refuses", () => {
  const slots = [p("a", 0, 0, []), p("b", 1, 0, []), p("r", 5, 5, [], { kind: "room", w: 3, d: 2 })];
  assert.deepEqual(M.planMove(slots, "a", 3, 3).slots.map(s => [s.id, s.x, s.y]), [["a", 3, 3]]);
  assert.deepEqual(M.planMove(slots, "a", 1, 0).slots.map(s => [s.id, s.x, s.y]), [["a", 1, 0], ["b", 0, 0]]);
  assert.equal(M.planMove(slots, "a", 6, 6).error, "occupied"); assert.equal(M.planMove(slots, "r", 0, 0).error, "occupied"); assert.equal(M.planMove(slots, "r", 24, 0).error, "outside"); assert.deepEqual(M.planMove(slots, "a", 0, 0).slots, []);
  assert.deepEqual(M.planMove(slots, "r", 6, 5).slots.map(s => s.id), ["r"], "a room may overlap its own old place");
});
test("items are found by pallet, by storage code, or not at all", () => {
  const slots = [p("a", 0, 0, [{ item: "1", qty: 5 }]), p("z", 3, 0, [], { kind: "zone", label: "AQ" })], items = [{ id: "1", loc: "" }, { id: "2", loc: "AQ, AR" }, { id: "3", loc: "" }, { id: "4", loc: "aq 1 pcs." }];
  assert.deepEqual(M.placesOf(slots, items[0]).map(s => s.id), ["a"]); assert.deepEqual(M.placesOf(slots, items[1]).map(s => s.id), ["z"]); assert.deepEqual(M.itemsInZone(slots[1], items).map(i => i.id), ["2", "4"]);
  assert.deepEqual(M.unplaced(slots, items, () => 3).map(i => i.id), ["3"]); assert.deepEqual(M.unplaced(slots, items, () => 0), []);
});
test("only founder, owner and admin edit the plan", () => { for (const r of ["founder", "owner", "admin"]) assert.ok(M.canEdit(r)); for (const r of ["warehouse", "auditor", "counter", "", null]) assert.ok(!M.canEdit(r)); });
test("migration 50 has one text and holds no layout data", () => {
  const a = fs.readFileSync("supabase/50_warehouse_layout.sql", "utf8"); assert.equal(a, fs.readFileSync("supabase/migrations/20261224140000_warehouse_layout.sql", "utf8"));
  assert.match(a, /enable row level security/); assert.equal((a.match(/insert into public\.warehouse_slots/g) || []).length, 1, "only the insert inside the function");
});
