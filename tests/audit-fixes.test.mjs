import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = f => readFile(new URL(`../${f}`, import.meta.url), "utf8");

test("migration 49: undo frees the LINE result key and changes nothing else from migration 48", async () => {
  const sql = await read("supabase/49_undo_renotify.sql"), old = await read("supabase/48_undo_dispatch_decision.sql");
  assert.equal(sql, await read("supabase/migrations/20261223120000_undo_renotify.sql"));
  const from = s => s.slice(s.indexOf("create or replace function public.undo_dispatch_decision"));
  const added = from(sql).match(/  -- A request that goes back to "pending"[\s\S]*?end if;\n\n/)[0];
  assert.match(added, /set ref_at=clock_timestamp\(\)\s+where request_id=target\.id and kind='result' and ref_at is null/);
  assert.equal(from(sql).replace(added, ""), from(old));
});

test("service worker copies a response before handing it to the page, and never stores the version check", async () => {
  const sw = await read("sw.js"), handlers = {}, puts = [];
  let release; const opened = new Promise(done => { release = done; });
  const cache = { put: async (key, res) => { puts.push([typeof key === "string" ? key : key.url, await res.text()]); } };
  const scope = { addEventListener: (n, f) => { handlers[n] = f; }, location: { origin: "https://app.test" }, clients: {} };
  const network = async req => { const res = new Response("body " + req.url); Object.defineProperty(res, "type", { value: "basic" }); return res; };
  new Function("self", "caches", "fetch", "Request", sw)(scope, { open: () => opened.then(() => cache), match: async () => undefined }, network, class { constructor(u) { this.url = u; } });
  const send = url => { let answer; const waits = []; handlers.fetch({ request: { url, method: "GET", mode: "cors" }, respondWith: p => { answer = p; }, waitUntil: p => waits.push(p) }); return { answer, waits }; };
  assert.equal(send("https://app.test/index.html?check=1").answer, undefined);
  const { answer, waits } = send("https://app.test/app.js?v=1");
  assert.match(await (await answer).text(), /app\.js/);   // the page reads the body first
  release(); await Promise.all(waits);
  assert.deepEqual(puts, [["https://app.test/app.js?v=1", "body https://app.test/app.js?v=1"]]);
});

test("every reload query that can pass 1,000 rows is paged in a fixed order", async () => {
  const app = await read("app.js"), load = app.slice(app.indexOf("async function loadMember"), app.indexOf("const reloadCoordinator"));
  for (const table of ["customers", "customer_aliases", "item_costs", "item_demand", "production_orders", "production_order_lines"])
    assert.match(load, new RegExp(`fetchAllResult\\(\\(\\) => sb\\.from\\("${table}"\\)[^\\n]*\\.order\\(`), table);
  assert.match(load, /from\("invoices"\)[^\n]*\.order\("id"\)/);
});
