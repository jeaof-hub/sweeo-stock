import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
await import("../customers.js");
const C = globalThis.SWEEO_CUSTOMERS;
const migration = await readFile(new URL("../supabase/35_customers.sql", import.meta.url), "utf8");
const mirror = await readFile(new URL("../supabase/migrations/20261211100000_customers.sql", import.meta.url), "utf8");
const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const list = [
  { id: "t", name: "TripleP Electric Supplies Co.,Ltd.", kind: "customer" },
  { id: "p", name: "Pine Field Co.,Ltd.", kind: "customer" },
  { id: "s", name: "STOCK IN", kind: "internal" },
  { id: "x", name: "Old Shop", kind: "customer", active: false }
];
const idx = C.index(list, [{ alias_key: "triple p", alias: "Triple P", customer_id: "t" }]);
test("mirror is exact", () => assert.equal(mirror, migration));
test("resolve snaps aliases, case and spacing to the canonical name", () => {
  assert.deepEqual(C.resolve(idx, "  triple   P ").name, "TripleP Electric Supplies Co.,Ltd.");
  assert.equal(C.resolve(idx, "Triple P").status, "alias");
  assert.equal(C.resolve(idx, "pine field co.,ltd.").status, "alias");
  assert.equal(C.resolve(idx, "Pine Field Co.,Ltd.").status, "exact");
  assert.equal(C.resolve(idx, "Brand New").status, "new");
  assert.equal(C.resolve(idx, "   ").status, "empty");
});
test("pick list hides internal and inactive names", () => {
  assert.deepEqual(C.pickList(list), ["Pine Field Co.,Ltd.", "TripleP Electric Supplies Co.,Ltd."]);
});
test("migration renames only reviewed rows, keeps suffixes and audits", () => {
  assert.match(migration, /expected 251\/5\/5 rows/);
  assert.match(migration, /disable trigger movements_guard[\s\S]*enable trigger movements_guard/);
  assert.doesNotMatch(migration, /disable trigger movements_audit/);
  assert.match(migration, /changed movement totals/);
  assert.match(migration, /\('Pine Field Co\.,Ltd\. Pinthong','Pine Field Co\.,Ltd\.','Pinthong'\)/);
  assert.match(migration, /\('Sathienkit hardware','Satiankit Hardware\.',''\)/);
  assert.doesNotMatch(migration, /\('thriven[^']*','/i, "Thriven Asset and Thriven Development stay separate");
  assert.match(migration, /create policy customers_read on public\.customers for select to authenticated using \(public\.is_reader\(\)\)/);
  assert.doesNotMatch(migration, /grant (insert|update|delete)[^;]*customers/i);
  assert.doesNotMatch(migration, /insert into public\.dispatch_requests/, "smoke test must not consume a TD number");
});
test("new movements, requests and invoices are normalised by trigger", () => {
  for (const t of ["movements", "dispatch_requests", "invoices"]) assert.match(migration, new RegExp(`on public\\.${t}\\s+for each row execute function public\\.normalize_customer_name\\(\\)`));
});
test("forms use the list and require confirmation for a new customer", () => {
  assert.ok(html.indexOf('<script src="customers.js?v=1"></script>') > 0 && html.indexOf('<script src="customers.js?v=1"></script>') < html.indexOf('<script src="app.js'));
  assert.match(html, /id="eCustNew"/); assert.match(html, /id="invCustNew"/);
  assert.match(app, /formKind === "out" && !checkCustomerField\("eCust", "eCust", true\)/);
  assert.match(app, /!\$\("invCustomer"\)\.disabled&&!checkCustomerField\("invCustomer","invCust",true\)/);
  assert.match(app, /customerRows\.error \? \[\]/, "app keeps working before the migration is applied");
});

const m36 = await readFile(new URL("../supabase/36_dispatch_end_customer.sql", import.meta.url), "utf8");
const m36mirror = await readFile(new URL("../supabase/migrations/20261211110000_dispatch_end_customer.sql", import.meta.url), "utf8");
const deliveryNote = await readFile(new URL("../delivery-note.js", import.meta.url), "utf8");
test("end customer migration mirror is exact", () => assert.equal(m36mirror, m36));
test("end customer is only for flagged customers and kept off the SWEEO customer list", () => {
  assert.match(m36, /has_end_customer = true where public\.customer_key\(name\) = public\.customer_key\('Pine Field Co\.,Ltd\.'\)/);
  assert.match(m36, /not public\.customer_has_end_customer\(new\.customer\) then\s+new\.end_customer := ''/);
  assert.match(m36, /values \(clean, 'end_customer'/);
  assert.match(m36, /r\.requester_id = auth\.uid\(\) and r\.status = 'pending'/);
  assert.match(m36, /has_role\(array\['founder','owner','admin'\]\) and r\.status in \('pending','approved'\)/);
  assert.match(m36, /expected 5 Pine Field notes/);
  assert.doesNotMatch(m36, /insert into public\.dispatch_requests/, "smoke test must not consume a TD number");
});
test("end customer helpers", () => {
  const rows = [{ id: "p", name: "Pine Field Co.,Ltd.", kind: "customer", has_end_customer: true }, { id: "e", name: "Pinthong", kind: "end_customer" }, { id: "t", name: "TripleP", kind: "customer" }];
  const i = C.index(rows, []);
  assert.equal(C.hasEndCustomer(i, " pine field co.,ltd. "), true);
  assert.equal(C.hasEndCustomer(i, "TripleP"), false);
  assert.deepEqual(C.pickList(rows), ["Pine Field Co.,Ltd.", "TripleP"]);
  assert.deepEqual(C.endPickList(rows), ["Pinthong"]);
});
test("delivery note prints the end customer under the customer in all languages", () => {
  assert.equal((deliveryNote.match(/endCustomer:"/g) || []).length, 3);
  assert.match(deliveryNote, /request\.end_customer\?`<br><small class="end-customer">\$\{label\.endCustomer\}: \$\{esc\(request\.end_customer\)\}<\/small>`:""/);
  assert.match(app, /set_dispatch_end_customer/);
});
