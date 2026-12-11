import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
const migration = await readFile(new URL("../supabase/39_dispatch_returns.sql", import.meta.url), "utf8");
const mirror = await readFile(new URL("../supabase/migrations/20261211140000_dispatch_returns.sql", import.meta.url), "utf8");
const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
test("mirror is exact", () => assert.equal(mirror, migration));
test("only admin/owner/founder record returns, never above what was sent", () => {
  assert.match(migration, /if not public\.has_role\(array\['admin','owner','founder'\]\) then/);
  assert.match(migration, /if p_qty > coalesce\(l\.approved_qty, 0\) - returned then/);
  assert.match(migration, /if r\.status <> 'approved' then/);
  assert.match(migration, /'in', p_qty, r\.customer,\s+coalesce\(r\.delivery_note_no, ''\)/);
  assert.match(migration, /'return', auth\.uid\(\)\)/);
  assert.doesNotMatch(migration, /grant (insert|update|delete)[^;]*dispatch_returns/i);
});
test("deleted return movements no longer count; voiding or cutting a returned line is blocked", () => {
  assert.match(migration, /join public\.movements m on m\.id = x\.movement_id and m\.deleted_at is null/);
  assert.match(migration, /before update of voided_at, approved_qty on public\.dispatch_request_lines/);
  assert.doesNotMatch(migration, /insert into public\.dispatch_requests/, "smoke test must not consume a TD number");
});
test("app shows outstanding loans and calls the RPC per line", () => {
  assert.match(app, /sb\.rpc\("record_dispatch_return", \{ p_line_id: r\.line\.id, p_qty: r\.qty/);
  assert.match(app, /status === "awaiting_return"/);
  assert.match(app, /dispatchReturns = returnRows\.error \? \[\]/);
  assert.match(app, /canManageStock\(\)&&request\.status==="approved"&&!hasPending&&activeRequestLines\(request\.id\)\.some\(l=>returnRemaining\(l\)>0\)/);
});
