import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
await import("../stock-value.js");
const V = globalThis.SWEEO_STOCK_VALUE;
const migration = await readFile(new URL("../supabase/37_item_costs.sql", import.meta.url), "utf8");
const mirror = await readFile(new URL("../supabase/migrations/20261211120000_item_costs.sql", import.meta.url), "utf8");
const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
const items = [
  { id: "a", model: "MODEL-A", code: "C-A", dept: "Retail", type: "LED MR16", avg_month: 16.5 },
  { id: "b", model: "MODEL-B", code: "C-B", dept: "Retail", type: "LED Circular", avg_month: 300 },
  { id: "c", model: "MODEL-C", code: "C-C", dept: "Project", type: "LED T8", avg_month: null },
  { id: "d", model: "NoCost", code: "x", dept: "Retail", avg_month: 1 },
  { id: "e", model: "Empty", code: "y", dept: "Retail", avg_month: 1 }
];
const bal = { a: 6559, b: 4153, c: 100, d: 5, e: 0 };
const costs = [{ item_id: "a", unit_cost: 40, as_of: "2026-08-31" }, { item_id: "b", unit_cost: 90, as_of: "2026-08-31" }, { item_id: "c", unit_cost: 400, as_of: "2026-08-31" }, { item_id: "e", unit_cost: 10, as_of: "2026-08-31" }];
test("mirror is exact", () => assert.equal(mirror, migration));
test("costs are readable only by founder/owner and never writable from the app", () => {
  assert.match(migration, /revoke all on table public\.item_costs from public, anon, authenticated/);
  assert.match(migration, /grant select on table public\.item_costs to authenticated/);
  assert.match(migration, /using \(public\.is_founder_or_owner\(\)\)/);
  assert.doesNotMatch(migration, /grant (insert|update|delete)/i);
  assert.doesNotMatch(migration, /insert into public\.item_costs/i, "cost data must not be committed to the public repository");
});
test("value = balance x unit cost; slow = cover over 24 months or no average sales", () => {
  const s = V.summarize(items, id => bal[id], costs);
  assert.equal(Math.round(s.total), Math.round(6559 * 40 + 4153 * 90 + 100 * 400));
  assert.equal(Math.round(s.slow), Math.round(6559 * 40 + 100 * 400));
  assert.deepEqual(s.missing.map(m => m.item.id), ["d"], "zero-balance items are ignored");
  assert.equal(s.asOf, "2026-08-31");
  assert.deepEqual(s.byDept.map(([d]) => d), ["Retail", "Project"]);
});
test("filter and sort", () => {
  const s = V.summarize(items, id => bal[id], costs);
  assert.deepEqual(V.filterRows(s.rows).map(r => r.item.id), ["b", "a", "c"]);
  assert.deepEqual(V.filterRows(s.rows, { sort: "cover" }).map(r => r.item.id), ["c", "a", "b"]);
  assert.deepEqual(V.filterRows(s.rows, { query: "project" }).map(r => r.item.id), ["c"]);
});
test("app loads costs only for founder/owner and tolerates a missing table", () => {
  assert.match(app, /priceView\.canSeePrices\(currentRole\) \? fetchAllResult\(\(\) => sb\.from\("item_costs"\)/);
  assert.match(app, /itemCosts = costRows\.error \? \[\]/);
  assert.match(app, /\$\("tabValue"\)\.hidden = !priceView\.canSeePrices\(currentRole\)/);
});
