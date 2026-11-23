/* Browser regression: several delivery notes can share one INV number.
 * Supabase is simulated. No production data or permissions are changed.
 * Run: python3 -m http.server 8765 & node tests/browser/multi-note-invoice.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const requests = [
 {id:'req-a',status:'approved',requester_id:'wh',requester_role:'warehouse',document_date:'2026-11-20',delivery_date:'2026-11-20',delivery_note_no:'TD-20261120-00080',customer:'Pine Field',created_at:'2026-11-20T02:00:00Z'},
 {id:'req-b',status:'approved',requester_id:'wh',requester_role:'warehouse',document_date:'2026-11-21',delivery_date:'2026-11-21',delivery_note_no:'TD-20261121-00081',customer:'Pine Field',created_at:'2026-11-21T02:00:00Z'},
 {id:'req-c',status:'approved',requester_id:'wh',requester_role:'warehouse',document_date:'2026-11-22',delivery_date:'2026-11-22',delivery_note_no:'TD-20261122-00082',customer:'Other Co',created_at:'2026-11-22T02:00:00Z'}
];
const lines = [
 {id:'line-a',request_id:'req-a',item_id:'item-1',requested_qty:5,approved_qty:5,purpose:'sale',movement_id:'m1',invoice_id:'inv-1'},
 {id:'line-b',request_id:'req-b',item_id:'item-1',requested_qty:3,approved_qty:3,purpose:'sale',movement_id:'m2'},
 {id:'line-c',request_id:'req-c',item_id:'item-1',requested_qty:2,approved_qty:2,purpose:'sale',movement_id:'m3'}
];
const invoices = [
 {id:'inv-1',inv_no:'INV-001',inv_date:'2026-11-20',customer:'Pine Field',status:'active'},
 {id:'inv-9',inv_no:'INV-009',inv_date:'2026-11-01',customer:'Pine Field',status:'cancelled'}
];
const items = [{id:'item-1',active:true,code:'5991301118T',model:'LRM-KitW2228',spec:'LED 22W',type:'Retail',dept:'Retail',opening:100,avg_month:1,rop:1}];

const mock = `window.testRpc=[];
window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:[],stock_audit:[],dispatch_requests:${JSON.stringify(requests)},dispatch_request_lines:${JSON.stringify(lines)},dispatch_line_additions:[],invoices:${JSON.stringify(invoices)}};
 function query(data){const q={then(a,b){return Promise.resolve({data,error:null}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});const data=name==='my_role'?'admin':name==='my_username'?'admin':name==='staff_display_names'?[]:name==='dashboard_summary'?{}:['create_invoice','attach_invoice_lines'].includes(name)?true:[];return query(data)},
  from(name){return query(tables[name]||[])},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'admin-user',email:'admin@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;

async function open(browser) {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => !document.querySelector('#tabInvoices').hidden);
 await page.click('#tabInvoices');
 return {page,errors};
}

(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  // 1. Typing an existing INV number on a second delivery note attaches instead of creating.
  {
   const {page,errors} = await open(browser);
   await page.click('[data-new-invoice-request="req-b"]');
   await page.waitForSelector('#dInvoice[open]');
   await page.fill('#invNo', ' inv-001 ');
   const note = await page.locator('#invExistingNote').innerText();
   assert.match(note, /INV-001 มีอยู่แล้ว/); assert.match(note, /TD-20261120-00080/);
   assert.equal(await page.locator('#invDate').isDisabled(), true);
   assert.equal(await page.locator('#invDate').inputValue(), '2026-11-20');
   assert.match(await page.locator('#invSave').innerText(), /เพิ่มเข้า INV เดิม/);
   await page.check('#invoicePicker input[value="line-b"]');
   await page.click('#invSave');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'attach_invoice_lines'));
   const calls = await page.evaluate(() => testRpc.filter(c => ['attach_invoice_lines','create_invoice'].includes(c.name)));
   assert.deepEqual(calls, [{name:'attach_invoice_lines',args:{p_invoice_id:'inv-1',p_line_ids:['line-b']}}]);
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 2. Clearing the number restores the typed fields; a brand-new number still creates an invoice.
  {
   const {page,errors} = await open(browser);
   await page.click('[data-new-invoice-request="req-b"]');
   await page.fill('#invDate', '2026-11-23');
   await page.fill('#invNo', 'INV-001');
   await page.fill('#invNo', 'INV-002');
   assert.equal(await page.locator('#invExistingNote').isHidden(), true);
   assert.equal(await page.locator('#invDate').isDisabled(), false);
   assert.equal(await page.locator('#invDate').inputValue(), '2026-11-23');
   await page.check('#invoicePicker input[value="line-b"]');
   await page.click('#invSave');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'create_invoice'));
   const call = await page.evaluate(() => testRpc.find(c => c.name === 'create_invoice').args);
   assert.equal(call.p_inv_no, 'INV-002'); assert.deepEqual(call.p_line_ids, ['line-b']);
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 3. A cancelled INV number cannot be reused.
  {
   const {page} = await open(browser);
   await page.click('[data-new-invoice-request="req-b"]');
   await page.fill('#invNo', 'INV-009');
   assert.match(await page.locator('#invExistingNote').innerText(), /ถูกยกเลิก/);
   await page.check('#invoicePicker input[value="line-b"]');
   await page.click('#invSave');
   assert.match(await page.locator('#invMsg').innerText(), /ถูกยกเลิก/);
   assert.equal(await page.evaluate(() => testRpc.some(c => ['attach_invoice_lines','create_invoice'].includes(c.name))), false);
   await page.close();
  }
  // 4. Editing an INV can pick notes of another customer when asked to.
  {
   const {page} = await open(browser);
   await page.click('[data-edit-invoice="inv-1"]');
   assert.equal(await page.locator('#invoicePicker input[value="line-c"]').count(), 0);
   await page.check('#invAllCustomers');
   assert.equal(await page.locator('#invoicePicker input[value="line-c"]').count(), 1);
   await page.close();
  }
  console.log('multi-note invoice browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
