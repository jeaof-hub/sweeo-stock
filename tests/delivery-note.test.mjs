import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

const context = { window: {} };
vm.runInNewContext(readFileSync(new URL("../delivery-note.js", import.meta.url), "utf8"), context);
const buildDocument = context.window.SWEEO_DELIVERY.buildDocument;
const buildParts = context.window.SWEEO_DELIVERY.buildParts;
const base = {
  request: { id:"request-1", status:"approved", requester_id:"user-1", document_date:"2026-09-25", delivery_date:"2026-09-26", delivery_note_no:"TD-20260925-00001", customer:"Shop Q", doc_no:"INV-1", note:"Handle carefully" },
  lines: [{ item_id:"item-1", code:"5991301118T", model:"LRM-KitW2228", requested_qty:50, approved_qty:40, purpose:"sale", return_required:false, line_note:"Boxed" }],
  itemById: () => ({ code:"5991301118T", model:"LRM-KitW2228", spec:"SWEEO LED Circular 22W" }),
  staffNames: { "user-1":"Aof" }, purposeNames:{ sale:"ขายออก" }, formatNumber:String, formatDate:String
};

test("approved delivery note uses approved quantity and creates original plus copy", () => {
  const html=buildDocument({ ...base, lang:"th" });
  assert.match(html, />40<\/td>/);
  assert.doesNotMatch(html, />50<\/td>/);
  assert.equal((html.match(/class="delivery-page"/g)||[]).length,2);
  assert.equal((html.match(/<tbody>/g)||[]).length,2);
  assert.equal((html.match(/class="item-row(?: blank-row)?"/g)||[]).length,20);
  assert.equal((html.match(/class="item-row blank-row"/g)||[]).length,18);
  assert.match(html,/ต้นฉบับ/); assert.match(html,/สำเนา/); assert.match(html,/TD-20260925-00001/);
  assert.match(html,/LASTER TECH \(THAILAND\) CO\., LTD\./);
  assert.doesNotMatch(html,/SWEEO TECHNOLOGY CO\., LTD\./);
  assert.match(html,/\.sweeo-dn footer\{position:absolute;[^}]*bottom:2mm/);
  assert.equal((html.match(/class="table-bottom-rule"/g)||[]).length,2);
  assert.match(html,/\.sweeo-dn \.table-bottom-rule\{height:0;border-top:1px solid #777;margin-top:-1px/);
});

test("embedded document parts are scoped and never print automatically", () => {
  const parts=buildParts({ ...base, lang:"th" });
  assert.match(parts.html,/^<div class="sweeo-dn"/);
  assert.match(parts.css,/\.sweeo-dn table\{/);
  assert.doesNotMatch(parts.css,/(^|[},])\s*(body|table|header|footer)\s*\{/m);
  assert.doesNotMatch(parts.html+parts.css,/window\.print|<iframe/i);
  assert.doesNotMatch(buildDocument({ ...base }),/window\.print/);
});

test("more than ten products continue on numbered pages with ten rows each", () => {
  const lines=Array.from({length:11},(_,index)=>({ ...base.lines[0], item_id:`item-${index+1}` }));
  const html=buildDocument({ ...base, lines });
  assert.equal((html.match(/class="delivery-page"/g)||[]).length,4);
  assert.equal((html.match(/class="item-row(?: blank-row)?"/g)||[]).length,40);
  assert.match(html,/ต้นฉบับ · 2\/2/); assert.match(html,/สำเนา · 2\/2/);
});

test("exactly ten products keep the closing rule beneath row ten", () => {
  const lines=Array.from({length:10},(_,index)=>({ ...base.lines[0], item_id:`item-${index+1}` }));
  const html=buildDocument({ ...base, lines });
  assert.equal((html.match(/class="delivery-page"/g)||[]).length,2);
  assert.equal((html.match(/class="item-row"/g)||[]).length,20);
  assert.equal((html.match(/class="item-row blank-row"/g)||[]).length,0);
  assert.equal((html.match(/<\/tbody><\/table><div class="table-bottom-rule"/g)||[]).length,2);
});

test("pending delivery note uses requested quantity and is visibly marked draft", () => {
  const html=buildDocument({ ...base, request:{ ...base.request, status:"pending" }, lang:"en", purposeNames:{sale:"Sale"} });
  assert.match(html,/>50<\/td>/); assert.match(html,/DRAFT — PENDING APPROVAL/);
  assert.match(html,/TEMPORARY DELIVERY NOTE/);
});

test("document values are HTML escaped", () => {
  const html=buildDocument({ ...base, request:{ ...base.request, customer:"<script>alert(1)</script>" } });
  assert.doesNotMatch(html,/<script>alert\(1\)<\/script>/);
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("Taiwan delivery notes localize headings and signatures while preserving source data", () => {
  const html=buildDocument({...base,lang:"zh-TW",purposeNames:{sale:"銷售"}});
  assert.match(html,/<html lang="zh-TW">/);
  for(const label of ['臨時出庫／送貨單','正本','副本','收貨人簽名','銷售'])assert.ok(html.includes(label));
  for(const value of ['Shop Q','LRM-KitW2228','5991301118T','INV-1'])assert.ok(html.includes(value));
  assert.match(html,/>40<\/td>/);
  assert.equal((html.match(/class="item-row(?: blank-row)?"/g)||[]).length,20);
});

test("a corrected approved note keeps its number and shows the revision date",()=>{
  const html=buildDocument({...base,request:{...base.request,revision_date:"2026-11-02T03:00:00Z"},lang:"th"});
  assert.match(html,/TD-20260925-00001/);
  assert.match(html,/ฉบับแก้ไข 2026-11-02T03:00:00Z/);
  assert.equal((html.match(/class="item-row(?: blank-row)?"/g)||[]).length,20);
});
