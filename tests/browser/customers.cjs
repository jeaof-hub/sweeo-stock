/* Browser regression: customer master list (pick list, alias snapping, new-name confirmation).
 * Supabase is simulated. No production data or permissions are changed.
 * Run: python3 -m http.server 8765 & node tests/browser/customers.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const customers = [
 {id:'c-tp',name:'Shopq Lamp Supplies Co.,Ltd.',kind:'customer',active:true},
 {id:'c-pf',name:'Pinewood Projects Co.,Ltd.',kind:'customer',active:true,has_end_customer:true},
 {id:'c-e1',name:'Site Alpha',kind:'end_customer',active:true},
 {id:'c-si',name:'STOCK IN',kind:'internal',active:true}
];
const aliases = [{alias_key:'shop q',alias:'Shop Q',customer_id:'c-tp'}];
const requests = [
 {id:'req-a',status:'approved',requester_id:'wh',requester_role:'warehouse',document_date:'2026-12-01',delivery_date:'2026-12-01',delivery_note_no:'TD-20261201-00090',customer:'Shopq Lamp Supplies Co.,Ltd.',created_at:'2026-12-01T02:00:00Z'},
 {id:'req-b',status:'approved',requester_id:'wh',requester_role:'warehouse',document_date:'2026-12-02',delivery_date:'2026-12-02',delivery_note_no:'TD-20261202-00091',customer:'Pinewood Projects Co.,Ltd.',end_customer:'Site Alpha',created_at:'2026-12-02T02:00:00Z'}
];
const lines = [
 {id:'line-a',request_id:'req-a',item_id:'item-1',requested_qty:5,approved_qty:5,purpose:'sale',movement_id:'m1'},
 {id:'line-b',request_id:'req-b',item_id:'item-1',requested_qty:3,approved_qty:3,purpose:'sale',movement_id:'m2'}
];
const items = [{id:'item-1',active:true,code:'5991301118T',model:'LRM-KitW2228',spec:'LED 22W',type:'Retail',dept:'Retail',opening:100,avg_month:1,rop:1}];

const mock = (role, withCustomers) => `window.testRpc=[];window.testInserts=[];
window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:[],stock_audit:[],dispatch_requests:${JSON.stringify(requests)},dispatch_request_lines:${JSON.stringify(lines)},dispatch_line_additions:[],invoices:[],customers:${JSON.stringify(customers)},customer_aliases:${JSON.stringify(aliases)}};
 const missing=${withCustomers?'[]':'["customers","customer_aliases"]'};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:data,error}).then(a,b)},insert(rows){window.testInserts.push(rows);return query(null)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[]:name==='dashboard_summary'?{}:name==='create_dispatch_request'?'req-new':name==='set_dispatch_end_customer'?'Site Alpha':['create_invoice'].includes(name)?true:[];return query(data)},
  from(name){return missing.includes(name)?query(null,{code:'42P01',message:'relation does not exist'}):query(tables[name]||[])},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;

async function open(browser, role='owner', withCustomers=true) {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role, withCustomers)}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => !document.querySelector('#outBtn').hidden);
 return {page,errors};
}
async function startDispatch(page) {
 await page.click('#outBtn');
 await page.locator('#eLines .picker input').first().fill('LRM-KitW2228');
 await page.locator('#eLines .sugg button').first().click();
 await page.locator('#eLines .qtyin').first().fill('2');
 await page.evaluate(() => { document.querySelector('#eMore').open = true; });
}
const options = page => page.evaluate(() => [...document.querySelectorAll('#custList option')].map(o => o.value));

(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  // 1. Pick list shows canonical customers only; an old spelling snaps to the canonical name and is saved that way.
  {
   const {page,errors} = await open(browser, 'owner');
   await startDispatch(page);
   assert.deepEqual(await options(page), ['Pinewood Projects Co.,Ltd.','Shopq Lamp Supplies Co.,Ltd.']);
   await page.fill('#eCust', ' shop  Q ');
   await page.locator('#eCust').dispatchEvent('change');
   assert.equal(await page.locator('#eCust').inputValue(), 'Shopq Lamp Supplies Co.,Ltd.');
   assert.match(await page.locator('#eCustHint').innerText(), /ใช้ชื่อในรายชื่อลูกค้า/);
   assert.equal(await page.locator('#eCustNewRow').isHidden(), true);
   await page.click('#eSave');
   await page.waitForSelector('#dEntryReview[open]');
   await page.click('#erConfirm');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'create_dispatch_request'));
   const call = await page.evaluate(() => testRpc.find(c => c.name === 'create_dispatch_request').args);
   assert.equal(call.p_customer, 'Shopq Lamp Supplies Co.,Ltd.');
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 2. A new name is blocked until confirmed (warehouse), then goes through unchanged.
  {
   const {page,errors} = await open(browser, 'warehouse');
   await startDispatch(page);
   await page.fill('#eCust', 'Brand New Shop');
   await page.evaluate(() => { document.querySelector('#eMore').open = false; });
   await page.click('#eSave');
   assert.match(await page.locator('#eMsg').innerText(), /ยังไม่มีในรายชื่อ/);
   assert.equal(await page.locator('#eMore').evaluate(e => e.open), true, 'details open so the checkbox is visible');
   assert.equal(await page.locator('#eCustNewRow').isVisible(), true);
   assert.equal(await page.locator('#dEntryReview').evaluate(e => e.open), false);
   await page.check('#eCustNew');
   await page.click('#eSave');
   await page.waitForSelector('#dEntryReview[open]');
   await page.click('#erConfirm');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'create_dispatch_request'));
   assert.equal(await page.evaluate(() => testRpc.find(c => c.name === 'create_dispatch_request').args.p_customer), 'Brand New Shop');
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 3. Changing the new name again clears the earlier confirmation.
  {
   const {page} = await open(browser, 'admin');
   await startDispatch(page);
   await page.fill('#eCust', 'Shop One'); await page.locator('#eCust').dispatchEvent('change');
   await page.check('#eCustNew');
   await page.fill('#eCust', 'Shop Two'); await page.locator('#eCust').dispatchEvent('change');
   assert.equal(await page.locator('#eCustNew').isChecked(), false);
   await page.close();
  }
  // 4. Stock-in sources are free text: no warning.
  {
   const {page} = await open(browser, 'admin');
   await page.click('#inBtn');
   await page.evaluate(() => { document.querySelector('#eMore').open = true; });
   assert.equal(await page.locator('#eCust').inputValue(), 'STOCK IN');
   await page.fill('#eCust', 'Factory shipment 12'); await page.locator('#eCust').dispatchEvent('change');
   assert.equal(await page.locator('#eCustNewRow').isHidden(), true);
   await page.close();
  }
  // 5. INV: an alias selects that customer's notes; a new name must be confirmed before saving.
  {
   const {page} = await open(browser, 'admin');
   await page.click('#tabInvoices');
   await page.click('#newInvoiceBtn');
   await page.waitForSelector('#dInvoice[open]');
   await page.fill('#invCustomer', 'shop q'); await page.locator('#invCustomer').dispatchEvent('input'); await page.locator('#invCustomer').dispatchEvent('change');
   assert.equal(await page.locator('#invCustomer').inputValue(), 'Shopq Lamp Supplies Co.,Ltd.');
   assert.equal(await page.locator('#invoicePicker input[value="line-a"]').count(), 1);
   assert.equal(await page.locator('#invoicePicker input[value="line-b"]').count(), 0);
   await page.fill('#invNo', 'INV-777');
   await page.check('#invAllCustomers');
   await page.fill('#invCustomer', 'Someone Else'); await page.locator('#invCustomer').dispatchEvent('change');
   await page.check('#invoicePicker input[value="line-b"]');
   await page.click('#invSave');
   assert.match(await page.locator('#invMsg').innerText(), /ยังไม่มีในรายชื่อ/);
   assert.equal(await page.evaluate(() => testRpc.some(c => c.name === 'create_invoice')), false);
   await page.check('#invCustNew');
   await page.click('#invSave');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'create_invoice'));
   await page.close();
  }
  // 6. Before the migration (tables missing) the forms behave as before: no warnings, recent names offered.
  {
   const {page,errors} = await open(browser, 'owner', false);
   await startDispatch(page);
   await page.fill('#eCust', 'Anything'); await page.locator('#eCust').dispatchEvent('change');
   assert.equal(await page.locator('#eCustNewRow').isHidden(), true);
   await page.click('#eSave');
   await page.waitForSelector('#dEntryReview[open]');
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 7. End customer: only for Pinewood, saved after the request, shown on cards; hidden for other customers.
  {
   const {page,errors} = await open(browser, 'owner');
   await startDispatch(page);
   assert.equal(await page.locator('#eEndCustField').isHidden(), true);
   await page.fill('#eCust', 'pinewood projects co.,ltd.'); await page.locator('#eCust').dispatchEvent('change');
   assert.equal(await page.locator('#eEndCustField').isVisible(), true);
   assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#endCustList option')].map(o => o.value)), ['Site Alpha']);
   assert.equal(await page.evaluate(() => [...document.querySelectorAll('#custList option')].map(o => o.value).includes('Site Alpha')), false);
   await page.fill('#eEndCust', 'site alpha');
   await page.click('#eSave');
   await page.waitForSelector('#dEntryReview[open]');
   await page.click('#erConfirm');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'set_dispatch_end_customer'));
   const order = await page.evaluate(() => testRpc.map(c => c.name).filter(n => /dispatch/.test(n)));
   assert.ok(order.indexOf('create_dispatch_request') < order.indexOf('set_dispatch_end_customer'));
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'set_dispatch_end_customer').args), {p_request_id:'req-new',p_end_customer:'site alpha'});
   assert.deepEqual(errors, []);
   await page.close();
  }
  {
   const {page} = await open(browser, 'owner');
   await startDispatch(page);
   await page.fill('#eCust', 'Pinewood Projects Co.,Ltd.'); await page.locator('#eCust').dispatchEvent('change');
   await page.fill('#eEndCust', 'Site Alpha');
   await page.fill('#eCust', 'Shopq Lamp Supplies Co.,Ltd.'); await page.locator('#eCust').dispatchEvent('change');
   assert.equal(await page.locator('#eEndCustField').isHidden(), true);
   await page.click('#eSave'); await page.waitForSelector('#dEntryReview[open]'); await page.click('#erConfirm');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'create_dispatch_request'));
   await page.waitForTimeout(300);
   assert.equal(await page.evaluate(() => testRpc.some(c => c.name === 'set_dispatch_end_customer')), false, 'no end customer for ShopQ');
   await page.close();
  }
  {
   const {page} = await open(browser, 'owner');
   await page.click('#tabDeliveryNotes');
   assert.match(await page.locator('#viewDeliveryNotes').innerText(), /Pinewood Projects Co\.,Ltd\. → Site Alpha/);
   await page.close();
  }
  console.log('customers browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
