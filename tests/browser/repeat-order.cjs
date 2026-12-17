/* Browser regression: 'สั่งเหมือนครั้งก่อน' copies a customer's recent delivery note into the form (repeat-order.js).
 * Supabase is simulated with fake items; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/repeat-order.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const items = [
 {id:'i-u',active:true,code:'C-U',model:'UFO-200',spec:'UFO',type:'High Bay',dept:'Retail',opening:72,avg_month:1,rop:1},
 {id:'i-h',active:true,code:'C-H',model:'HB68-200',spec:'HB68',type:'High Bay',dept:'Project',opening:20,avg_month:1,rop:1},
 {id:'i-c',active:true,code:'C-C',model:'ZZ-KitC1528',spec:'kit cool',type:'Kit',dept:'Retail',opening:40,avg_month:1,rop:1},
 {id:'i-n',active:true,code:'C-N',model:'ZZ-KitN1528',spec:'kit neutral',type:'Kit',dept:'Retail',opening:7,avg_month:1,rop:1},
 {id:'i-w',active:false,code:'C-W',model:'ZZ-KitW1528',spec:'kit warm old',type:'Kit',dept:'Retail',opening:0,avg_month:1,rop:1}
];
const requests = [
 {id:'req-a',status:'approved',requester_id:'u-admin',requester_role:'admin',document_date:'2026-10-02',delivery_date:'2026-10-02',delivery_note_no:'TD-20261002-00001',customer:'Shop Q',dept:'Retail',sale:'Sale A',created_at:'2026-10-02T02:00:00Z'},
 {id:'req-b',status:'approved',requester_id:'u-admin',requester_role:'admin',document_date:'2026-11-20',delivery_date:'2026-11-20',delivery_note_no:'TD-20261120-00002',customer:'Shop Q',dept:'Retail',sale:'Sale B',created_at:'2026-11-20T02:00:00Z'},
 {id:'req-x',status:'cancelled',requester_id:'u-admin',requester_role:'admin',document_date:'2026-12-01',delivery_date:'2026-12-01',delivery_note_no:'TD-20261201-00003',customer:'Shop Q',created_at:'2026-12-01T02:00:00Z'}
];
const lines = [
 {id:'l-a',request_id:'req-a',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:13,approved_qty:13,purpose:'sale',movement_id:'m-1'},
 {id:'l-b1',request_id:'req-b',item_id:'i-c',code:'C-C',model:'ZZ-KitC1528',requested_qty:12,approved_qty:10,purpose:'sale',movement_id:'m-2'},
 {id:'l-b2',request_id:'req-b',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:2,approved_qty:2,purpose:'gift',return_required:true,line_note:'demo',movement_id:'m-3'},
 {id:'l-b3',request_id:'req-b',item_id:'i-w',code:'C-W',model:'ZZ-KitW1528',requested_qty:4,approved_qty:4,purpose:'sale',movement_id:'m-4'},
 {id:'l-b4',request_id:'req-b',item_id:'i-n',code:'C-N',model:'ZZ-KitN1528',requested_qty:3,approved_qty:3,purpose:'sale',voided_at:'2026-11-21T00:00:00Z',void_reason:'x',movement_id:'m-5'}
];
const movements = [];
const returns = [];
const changes = [];
const _unused = [{id:'c-0',request_id:'req-a',line_id:'l-a',old_item_id:'i-x',old_code:'C-X',old_model:'OLD-MODEL',new_item_id:'i-u',new_code:'C-U',new_model:'UFO-200',qty:13,reason:'ลงผิดครั้งแรก',changed_by:'u-owner',changed_at:'2026-10-07T03:00:00Z'}];
const mock = (role, opts = {}) => `window.testRpc=[];window.testFrom=[];window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:${JSON.stringify(movements)},stock_audit:[],dispatch_requests:${JSON.stringify(requests)},dispatch_request_lines:${JSON.stringify(lines)},dispatch_line_additions:[],invoices:[],customers:[],customer_aliases:[],dispatch_returns:${JSON.stringify(returns)},dispatch_line_item_changes:${JSON.stringify(changes)},stock_counts:${JSON.stringify(opts.countOpen ? [{id:'cnt',title:'นับ',status:'open',count_date:'2026-12-16',opened_at:'2026-12-16T01:00:00Z'}] : [])}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in','gte','lte','neq'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});if(name==='change_dispatch_line_item'&&${opts.rpcError?'true':'false'})return query(null,{message:'กำลังตรวจนับสต๊อก งดรับเข้า เบิกจ่าย'});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[{user_id:'u-owner',name:'Aof'}]:name==='dashboard_summary'?{}:name==='change_dispatch_line_item'?'mv-new':[];return query(data)},
  from(name){window.testFrom.push(name);return query(tables[name]||[])},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;
async function open(browser, role, opts = {}) {
 // Service worker blocked so page.route also sees the update check's fetch of index.html.
 const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const page = await context.newPage();
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 const cdn=[]; page.on('request', r => { if (/cdnjs\.cloudflare\.com/.test(r.url())) cdn.push(r.url()); });
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => /xlsx\.full\.min\.js$/.test(r.request().url())
   ? r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:'window.XLSX={utils:{book_new(){return{}},book_append_sheet(){},aoa_to_sheet(){return{}}},writeFile(wb,name){window.testXlsx=name}};'})
   : r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role, opts)}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => !document.querySelector('#tabDeliveryNotes').hidden);
 return {page,errors,cdn};
}
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  const {page,errors} = await open(browser, 'owner');
  await page.evaluate(() => document.getElementById('inBtn').click());
  await page.waitForSelector('#dEntry[open]');
  assert.equal(await page.locator('#repeatOrder').isHidden(), true, 'receipt form has no repeat button');
  await page.locator('#dEntry [data-close]').click();
  await page.evaluate(() => document.getElementById('outBtn').click());
  await page.waitForSelector('#dEntry[open]');
  await page.click('#repeatOrder');
  await page.waitForSelector('#dRepeat[open]');
  assert.match(await page.locator('#repeatList').innerText(), /พิมพ์ชื่อลูกค้า/);
  await page.fill('#repeatCustomer', 'shop q');
  const notes = page.locator('#repeatList .repeat-note');
  assert.equal(await notes.count(), 2, 'cancelled note left out');
  assert.match(await notes.nth(0).innerText(), /TD-20261120-00002/);
  assert.doesNotMatch(await notes.nth(0).innerText(), /KitN1528/, 'voided line not listed');
  assert.match(await notes.nth(0).innerText(), /ZZ-KitW1528 ปิดใช้งาน/);
  await page.screenshot({path:'/tmp/repeat-order.png'});
  await notes.nth(0).locator('[data-repeat-use]').click();
  await page.waitForFunction(() => !document.getElementById('dRepeat').open);
  const rows = await page.$$eval('#eLines .line', ls => ls.map(l => ({item:l.dataset.item, qty:l.querySelector('.qtyin').value, purpose:l.querySelector('.purpose').value, ret:l.querySelector('.return-required').checked, note:l.querySelector('.line-note').value})));
  assert.deepEqual(rows, [{item:'i-c',qty:'10',purpose:'sale',ret:false,note:''},{item:'i-h',qty:'2',purpose:'gift',ret:true,note:'demo'}]);
  assert.equal(await page.inputValue('#eCust'), 'Shop Q');
  assert.equal(await page.inputValue('#eDept'), 'Retail');
  assert.equal(await page.inputValue('#eSale'), 'Sale B');
  assert.equal(await page.locator('#eMore').evaluate(d => d.open), true);
  assert.match(await page.locator('.toast').last().innerText(), /TD-20261120-00002 2 รายการสินค้า · ข้ามสินค้าที่ปิดใช้งาน ZZ-KitW1528/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways overflow');
  assert.deepEqual(errors, []);
  console.log('repeat order browser regression: PASS');
 } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
