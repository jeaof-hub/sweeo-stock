import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("../repeat-order.js");
const key = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

test("recentNotes: newest first, same customer only, skips cancelled and rejected", () => {
  const reqs = [
    { id: "a", customer: "Shop Q", status: "approved", document_date: "2026-11-01", created_at: "1" },
    { id: "b", customer: "shop q ", status: "approved", document_date: "2026-12-01", created_at: "2" },
    { id: "c", customer: "Shop Q", status: "cancelled", document_date: "2026-12-10", created_at: "3" },
    { id: "d", customer: "Shop Q", status: "rejected", document_date: "2026-12-11", created_at: "4" },
    { id: "e", customer: "Other", status: "approved", document_date: "2026-12-12", created_at: "5" },
    { id: "f", customer: "Shop Q", status: "pending", document_date: "2026-12-01", created_at: "6" },
    { id: "g", customer: "Shop Q", status: "approved", document_date: "2026-10-01", created_at: "7" }
  ];
  assert.deepEqual(R.recentNotes(reqs, key, "Shop Q").map(r => r.id), ["f", "b", "a"]);
  assert.deepEqual(R.recentNotes(reqs, key, "Shop Q", 5).map(r => r.id), ["f", "b", "a", "g"]);
  assert.deepEqual(R.recentNotes(reqs, key, ""), []);
});

test("repeatLines: approved qty first, voided lines dropped, inactive items skipped by name", () => {
  const items = new Map([["i1", { id: "i1" }], ["i2", { id: "i2", active: false }], ["i3", { id: "i3" }]]);
  const { rows, skipped } = R.repeatLines([
    { item_id: "i1", requested_qty: 10, approved_qty: 8, purpose: "gift", return_required: true, line_note: "n" },
    { item_id: "i2", model: "OLD-ONE", requested_qty: 3 },
    { item_id: "i3", requested_qty: 5, approved_qty: null },
    { item_id: "i1", requested_qty: 4, voided_at: "2026-12-01" },
    { item_id: "i9", code: "GONE", requested_qty: 1 }
  ], items);
  assert.deepEqual(rows, [
    { item_id: "i1", qty: 8, purpose: "gift", return_required: true, line_note: "n" },
    { item_id: "i3", qty: 5, purpose: "sale", return_required: false, line_note: "" }
  ]);
  assert.deepEqual(skipped, ["OLD-ONE", "GONE"]);
});
