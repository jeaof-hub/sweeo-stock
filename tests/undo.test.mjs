import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = f => readFile(new URL(`../${f}`, import.meta.url), "utf8");

test("migration 48: undo only by the decider, within 5 minutes, and only while nothing else happened", async () => {
  const sql = await read("supabase/48_undo_dispatch_decision.sql");
  assert.equal(sql, await read("supabase/migrations/20261217120000_undo_dispatch_decision.sql"));
  assert.match(sql, /target\.decided_by is distinct from actor/);
  assert.match(sql, /decided_at < now\(\) - interval '5 minutes'/);
  for (const guard of ["invoice_id is not null", "no_invoice_reason is not null", "voided_at is not null", "qty_change_status is not null",
                       "dispatch_returns", "dispatch_line_additions", "dispatch_line_item_changes"]) assert.ok(sql.includes(guard), guard);
  assert.match(sql, /update public\.movements set deleted_at=now\(\)\s+where dispatch_request_id=target\.id/, "soft delete, never hard delete");
  assert.doesNotMatch(sql, /delete from public\.movements/i);
  assert.match(sql, /when target\.requester_id=actor then 'cancelled' else 'pending'/);
  assert.match(sql, /'undo_decision'/);
  assert.match(sql, /revoke all on function public\.undo_dispatch_decision\(uuid\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.undo_dispatch_decision\(uuid\) to authenticated;/);
  assert.doesNotMatch(sql, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, "no hard-coded ids");
});

test("app offers undo after receipts, own notes and approvals; edited requests are not offered", async () => {
  const app = await read("app.js");
  assert.match(app, /const UNDO_MS = 5 \* 60 \* 1000;/);
  assert.match(app, /offerUndo\(\{ kind: "receipt", movementIds: savedMovementIds/);
  assert.match(app, /savedRequestId && !saved\.requestId\) \{ offerUndo\(\{ kind: "dispatch"/);
  assert.match(app, /if \(approvedNow\) \{ offerUndo\(\{ kind: "dispatch", requestId: id, approval: true \}\)/);
  assert.match(app, /sb\.rpc\("undo_dispatch_decision"/);
  assert.match(app, /undo_decision: "ย้อนการตัดสต๊อก"/);
});
