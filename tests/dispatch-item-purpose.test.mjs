import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
const migration = await readFile(new URL("../supabase/34_dispatch_lines_item_purpose.sql", import.meta.url), "utf8");
const mirror = await readFile(new URL("../supabase/migrations/20261202100000_dispatch_lines_item_purpose.sql", import.meta.url), "utf8");
const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
test("mirror is exact", () => assert.equal(mirror, migration));
test("uniqueness is per product and purpose on active lines", () => {
  assert.match(migration, /drop index if exists public\.dispatch_lines_active_item_idx/);
  assert.match(migration, /dispatch_lines_active_item_purpose_idx\s+on public\.dispatch_request_lines\(request_id,item_id,purpose\) where voided_at is null/);
  assert.match(migration, /dispatch_line_additions\(request_id,item_id,purpose\) where status='pending'/);
  assert.match(migration, /item_id=p_item_id and purpose=purpose_value and voided_at is null/);
  assert.match(migration, /item_id=target\.item_id and purpose=target\.purpose and voided_at is null/);
  assert.doesNotMatch(migration, /insert into public\.dispatch_requests/, "smoke test must not consume a TD number");
});
test("form blocks only same product with same purpose and explains it", () => {
  assert.match(app, /const key = r\.item_id \+ "\|" \+ r\.purpose/);
  assert.match(app, /dispatch_lines_active_item\|dispatch_request_lines_request_id_item_id_key/);
});
