import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildRevisionFlex } from "../supabase/functions/_shared/revision.ts";
const migration = await readFile(new URL("../supabase/40_line_revision_approval.sql", import.meta.url), "utf8");
const mirror = await readFile(new URL("../supabase/migrations/20261211150000_line_revision_approval.sql", import.meta.url), "utf8");
const webhook = await readFile(new URL("../supabase/functions/line-webhook/index.ts", import.meta.url), "utf8");
const notify = await readFile(new URL("../supabase/functions/line-notify/index.ts", import.meta.url), "utf8");
const base = { kind: "qty_change", lang: "th", request: { id: "r1", delivery_note_no: "TD-1", customer: "Shop" }, itemName: "MODEL", requesterName: "A", fromQty: 5, toQty: 3, purpose: "sale", reason: "x", siteUrl: "https://example.test/" };
const buttons = flex => flex.contents.footer.contents.map(b => b.action);
test("mirror is exact", () => assert.equal(mirror, migration));
test("revision card carries approve/reject postbacks only when a reference is given", () => {
  const withRef = buttons(buildRevisionFlex({ ...base, refId: "11111111-1111-1111-1111-111111111111" }));
  assert.deepEqual(withRef.filter(a => a.type === "postback").map(a => JSON.parse(a.data)), [
    { a: "rv_ok", k: "q", i: "11111111-1111-1111-1111-111111111111" }, { a: "rv_no", k: "q", i: "11111111-1111-1111-1111-111111111111" }]);
  assert.ok(withRef.some(a => a.type === "uri"), "web link stays as a fallback");
  assert.equal(buttons(buildRevisionFlex(base)).filter(a => a.type === "postback").length, 0);
  const add = buttons(buildRevisionFlex({ ...base, kind: "add_line", fromQty: null, refId: "22222222-2222-2222-2222-222222222222" }));
  assert.equal(JSON.parse(add[0].data).k, "a");
  assert.match(notify, /refId: job\.ref_id/);
});
test("approval needs a second tap; rejection needs a typed reason; requester cannot approve own change", () => {
  assert.match(webhook, /if \(\["rv_ok", "rv_no", "rv_confirm"\]\.includes\(action\)\) return handleRevisionPostback/);
  assert.match(webhook, /revisionPostback\("rv_confirm", kind, refId\)/);
  assert.match(webhook, /session\.ref_kind !== kind \|\| session\.ref_id !== refId/);
  assert.match(webhook, /if \(info\.requester === actor\.user_id\)/);
  assert.match(webhook, /eq\("action", "rev_reject"\)\.eq\("state", "awaiting_reason"\)/);
  assert.match(webhook, /p_approve: false, p_reason: text/);
  assert.doesNotMatch(webhook, /textMessage\([^)]*error\.message/);
});
test("the service-role RPC acts as the linked staff member through the normal approval RPCs", () => {
  assert.match(migration, /if auth\.role\(\) <> 'service_role' then/);
  assert.match(migration, /set_config\('request\.jwt\.claim\.sub', p_actor::text, true\)/);
  for (const fn of ["approve_dispatch_line_qty_change", "reject_dispatch_line_qty_change", "approve_dispatch_line_addition", "reject_dispatch_line_addition"])
    assert.match(migration, new RegExp(`perform public\\.${fn}\\(`));
  assert.match(migration, /grant execute on function public\.line_review_revision_as\(uuid, text, uuid, boolean, text\) to service_role/);
  assert.doesNotMatch(migration, /line_review_revision_as[^;]*to authenticated/);
  assert.match(webhook, /pendingRevisionMessages\(actor\)/);
});
