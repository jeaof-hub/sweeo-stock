import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
const migration = await readFile(new URL("../supabase/38_item_demand.sql", import.meta.url), "utf8");
const mirror = await readFile(new URL("../supabase/migrations/20261211130000_item_demand.sql", import.meta.url), "utf8");
const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
test("mirror is exact", () => assert.equal(mirror, migration));
test("method follows the Plan Order workbook and the 11 Dec decision", () => {
  assert.match(migration, /lead_time_months numeric not null default 2/);
  assert.match(migration, /z numeric not null default 1\.65/);
  assert.match(migration, /window_months int not null default 12/);
  assert.match(migration, /ceil\(avg_m \* st\.lead_time_months \+ st\.z \* sd_m \* sqrt\(st\.lead_time_months\)\)/);
  assert.match(migration, /lower\(btrim\(coalesce\(m\.dept,''\)\)\) <> 'stock adjust'/);
  assert.match(migration, /c\.kind = 'internal'/);
  assert.match(migration, /m\.date is null and use_undated/, "undated sheet rows count while the window covers Jan–Sep 2026");
  assert.match(migration, /we := cur_month;\s+-- exclusive/, "the incomplete current month is excluded");
});
test("readable by staff only, refreshed nightly, dashboard uses the computed ROP", () => {
  assert.match(migration, /create policy item_demand_read on public\.item_demand for select to authenticated using \(public\.is_reader\(\)\)/);
  assert.doesNotMatch(migration, /grant (insert|update|delete)[^;]*item_demand/i);
  assert.match(migration, /cron\.schedule\('sweeo-item-demand', '5 18 \* \* \*'/);
  assert.match(migration, /coalesce\(d\.rop, i\.rop\) as rop/);
  assert.match(migration, /dashboard_summary changed since review/);
});
test("app replaces the hand-set values with computed ones and keeps them for the editor", () => {
  assert.match(app, /it\.manual_avg_month = it\.avg_month; it\.manual_rop = it\.rop; it\.demand = d;/);
  assert.match(app, /it\.avg_month = Number\(d\.avg_month\); it\.rop = Number\(d\.rop\);/);
  assert.match(app, /\$\("xAvg"\)\.value = \(it\.demand \? it\.manual_avg_month : it\.avg_month\)/);
  assert.match(app, /if \(!demandRows\.error\)/, "app keeps working before the migration");
});
