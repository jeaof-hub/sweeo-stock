import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const load = f => { const ctx = {}; vm.runInNewContext(read(f), ctx); return ctx; };
const LIC = load("line-item-change.js").SWEEO_LINE_ITEM_CHANGE;
const html = read("index.html"), app = read("app.js"), sw = read("sw.js"), pwa = read("pwa.js");

// ---------- migration 46: change the item on a delivery-note line ----------
const approved = { status: "approved" }, line = { id: "l1", movement_id: "m1", voided_at: null, qty_change_status: null };
test("only owner and founder may change the item, on a live approved line", () => {
  for (const role of ["owner", "founder"]) assert.ok(LIC.canChange({ role, request: approved, line }));
  for (const role of ["admin", "warehouse", "auditor", "counter", ""]) assert.ok(!LIC.canChange({ role, request: approved, line }), role);
  assert.ok(!LIC.canChange({ role: "owner", request: { status: "pending" }, line }));
  assert.ok(!LIC.canChange({ role: "owner", request: approved, line: { ...line, voided_at: "2026-12-01" } }));
  assert.ok(!LIC.canChange({ role: "owner", request: approved, line: { ...line, movement_id: null } }));
  assert.ok(!LIC.canChange({ role: "owner", request: approved, line: { ...line, qty_change_status: "pending" } }));
  assert.ok(!LIC.canChange({ role: "owner", request: approved, line, returned: 1 }), "line with a return");
  assert.ok(!LIC.canChange({ role: "owner", request: approved, line, countOpen: true }), "stock count open");
});

const items = [
  { id: "a", model: "LOC-HB44-100H", code: "5991001T", spec: "100W", active: true },
  { id: "b", model: "LOC-HB44-100H", code: "5991002T", spec: "100W", active: true },   // same model, other code
  { id: "c", model: "LHC-UFO200B", code: "5991003T", active: true },
  { id: "d", model: "OLD", code: "5991004T", active: false }
];
test("typed text resolves to exactly one active item", () => {
  assert.equal(LIC.resolve("LOC-HB44-100H · 5991002T", items)?.id, "b");
  assert.equal(LIC.resolve("5991001t", items)?.id, "a", "code, any case");
  assert.equal(LIC.resolve("LHC-UFO200B", items)?.id, "c", "unique model");
  assert.equal(LIC.resolve("LOC-HB44-100H", items), null, "ambiguous model");
  assert.equal(LIC.resolve("OLD", items), null, "inactive item");
  assert.equal(LIC.resolve("", items), null);
});
test("item options leave out the current and inactive items and show the code", () => {
  const opts = LIC.options(items, "c");
  assert.equal(JSON.stringify(opts.map(o => o.id).sort()), JSON.stringify(["a", "b"]));
  assert.ok(opts.every(o => / · 5991/.test(o.value)));
});
test("delivery-note card wires the item-change dialog and history", () => {
  assert.ok(html.includes('id="dItemChange"') && html.includes('id="itemChangeTo"') && html.includes('id="itemChangeReason"'));
  assert.match(app, /data-item-change=/);
  assert.match(app, /sb\.rpc\("change_dispatch_line_item", \{ p_line_id: line\.id, p_item_id: target\.id, p_reason: reason \}\)/);
  assert.match(app, /from\("dispatch_line_item_changes"\)/);
  assert.match(app, /table: "dispatch_line_item_changes" \}, scheduleReload/);
  assert.ok(sw.includes('"./line-item-change.js?v=1"'));
});
test("migration 46 is owner/founder only and soft-deletes, never edits, the old stock-out", () => {
  const sql = read("supabase/46_dispatch_line_item_change.sql");
  assert.match(sql, /has_role\(array\['owner','founder'\]\)/);
  assert.match(sql, /update public\.movements set deleted_at = now\(\) where id = m\.id/);
  assert.doesNotMatch(sql, /update public\.movements set (item_id|qty|code|model)/);
  assert.match(sql, /dispatch_line_returned_qty\(l\.id\) > 0/);
  assert.match(sql, /qty_change_status = 'pending'/);
});

// ---------- performance: heavy libraries load on demand ----------
test("Excel and manual libraries are not loaded when the app opens", () => {
  const head = html.slice(0, html.indexOf("</head>"));
  assert.doesNotMatch(head, /xlsx\.full\.min\.js|marked\.min\.js|purify\.min\.js/);
  assert.match(head, /fonts\.googleapis\.com[^>]*media="print" onload="this\.media='all'"/, "font CSS does not block the first paint");
  assert.match(app, /SWEEO_LAZY\.load\("xlsx"\)/);
  assert.match(app, /SWEEO_LAZY\.loadAll\("marked", "dompurify"\)/);
  assert.ok(sw.includes('"./lazy-lib.js?v=1"'));
});
test("lazy loader adds one script per library and reuses it", async () => {
  const appended = [];
  const doc = { createElement: () => ({}), head: { appendChild: s => { appended.push(s); setTimeout(() => { ctx.XLSX = { utils: { book_new() {} } }; s.onload(); }, 0); } } };
  const ctx = { document: doc };
  vm.runInNewContext(read("lazy-lib.js"), ctx);
  await Promise.all([ctx.SWEEO_LAZY.load("xlsx"), ctx.SWEEO_LAZY.load("xlsx")]);
  await ctx.SWEEO_LAZY.load("xlsx");
  assert.equal(appended.length, 1);
  assert.match(appended[0].src, /xlsx\/0\.18\.5\/xlsx\.full\.min\.js$/);
  assert.equal(appended[0].crossOrigin, "anonymous");
});
test("lazy loader lets a failed load be tried again", async () => {
  let tries = 0;
  const ctx = {};
  ctx.document = { createElement: () => ({}), head: { appendChild: s => { tries++; setTimeout(() => tries === 1 ? s.onerror() : (ctx.marked = { parse() {} }, s.onload()), 0); } } };
  vm.runInNewContext(read("lazy-lib.js"), ctx);
  await assert.rejects(ctx.SWEEO_LAZY.load("marked"), /ไม่สำเร็จ/);
  await ctx.SWEEO_LAZY.load("marked");
  assert.equal(tries, 2);
});
test("large tables are read in pages (Supabase answers at most 1,000 rows per request)", () => {
  for (const table of ["dispatch_requests", "dispatch_request_lines", "dispatch_line_additions", "dispatch_returns"])
    assert.match(app, new RegExp(`fetchAllResult\\(\\(\\) => sb\\.from\\("${table}"\\)`), table);
});

// ---------- the ↻ button ----------
test("refresh button checks for a new app version, then reloads data with feedback", () => {
  assert.match(pwa, /async function checkForUpdate\(\)/);
  assert.match(pwa, /registration\.update\(\)/);
  assert.match(pwa, /fetch\(`\.\/index\.html\?check=\$\{Date\.now\(\)\}`, \{ cache: "no-store" \}\)/);
  assert.match(pwa, /window\.SWEEO_PWA = \{ checkForUpdate, loadedVersion \}/);
  assert.match(app, /\$\("refreshBtn"\)\.onclick = \(\) => manualRefresh\(\$\("refreshBtn"\)\)/);
  assert.match(app, /\$\("dashboardRefresh"\)\.onclick = \(\) => manualRefresh\(\$\("dashboardRefresh"\)\)/);
  assert.match(app, /if \(await window\.SWEEO_PWA\?\.checkForUpdate\?\.\(\)\)/);
  assert.match(app, /if \(isLive\(\) && channelStatus !== "joined"\) subscribe\(true\)/);
  assert.match(app, /toast\(lastUpdated && lastUpdated !== before \? t\("รีเฟรชข้อมูลแล้ว"\) : t\("รีเฟรชไม่สำเร็จ ลองใหม่"\)\)/);
});
test("manual renderer loads on first open and the manual still renders", async () => {
  const ctx = {}; ctx.window = ctx; vm.runInNewContext(read("manual.js"), ctx);
  const el = () => ({ replaceChildren() {}, appendChild() {}, hidden: false, textContent: "", open: false, showModal() { this.open = true; }, close() {} });
  const content = { ...el(), children: [], appendChild(a) { this.children.push(a); } };
  ctx.document = { createElement: () => ({ querySelectorAll: () => [], set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h; } }) };
  let loads = 0;
  const c = ctx.SWEEO_MANUAL.createController({
    sb: { rpc: async () => ({ data: [{ body_md: "# Hi", fallback: false }] }) }, lang: () => "th",
    dialog: el(), content, toc: el(), fallback: el(), status: el(), openButtons: [], menuPop: null,
    loadRenderer: async () => { loads++; return { markedApi: { parse: s => `<h1>${s.slice(2)}</h1>` }, purifier: { sanitize: h => h } }; }
  });
  await c.open(); await c.refresh();
  assert.equal(loads, 1);
  assert.equal(content.children[0].innerHTML, "<h1>Hi</h1>");
});
