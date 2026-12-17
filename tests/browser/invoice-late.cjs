/* Browser regression: delivered lines with no INV for more than 7 days are flagged on the dashboard card and the INV tab.
 * Supabase is simulated with fake items; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/invoice-late.cjs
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
const day = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const requests = [
 {id:'req-old',status:'approved',requester_id:'u-admin',requester_role:'admin',document_date:day(20),delivery_date:day(20),delivery_note_no:'TD-OLD-00001',customer:'Shop Q',created_at:'2026-10-02T02:00:00Z'},
 {id:'req-new',status:'approved',requester_id:'u-admin',requester_role:'admin',document_date:day(2),delivery_date:day(2),delivery_note_no:'TD-NEW-00002',customer:'Shop Q',created_at:'2026-11-20T02:00:00Z'}
];
const lines = [
 {id:'l-o1',request_id:'req-old',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:3,approved_qty:3,purpose:'sale',movement_id:'m-1'},
 {id:'l-o2',request_id:'req-old',item_id:'i-c',code:'C-C',model:'ZZ-KitC1528',requested_qty:2,approved_qty:2,purpose:'sale',movement_id:'m-2'},
 {id:'l-n1',request_id:'req-new',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:1,approved_qty:1,purpose:'sale',movement_id:'m-3'}
];
const movements = [];
const returns = [];
const changes = [];
const _unused = [{id:'c-0',request_id:'req-a',line_id:'l-a',old_item_id:'i-x',old_code:'C-X',old_model:'OLD-MODEL',new_item_id:'i-u',new_code:'C-U',new_model:'UFO-200',qty:13,reason:'ลงผิดครั้งแรก',changed_by:'u-owner',changed_at:'2026-10-07T03:00:00Z'}];
const mock = (role, opts = {}) => `window.testRpc=[];window.testFrom=[];window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:${JSON.stringify(movements)},stock_audit:[],dispatch_requests:${JSON.stringify(requests)},dispatch_request_lines:${JSON.stringify(lines)},dispatch_line_additions:[],invoices:[],customers:[],customer_aliases:[],dispatch_returns:${JSON.stringify(returns)},dispatch_line_item_changes:${JSON.stringify(changes)},stock_counts:${JSON.stringify(opts.countOpen ? [{id:'cnt',title:'นับ',status:'open',count_date:'2026-12-16',opened_at:'2026-12-16T01:00:00Z'}] : [])}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in','gte','lte','neq'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});if(name==='change_dispatch_line_item'&&${opts.rpcError?'true':'false'})return query(null,{message:'กำลังตรวจนับสต๊อก งดรับเข้า เบิกจ่าย'});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[{user_id:'u-owner',name:'Aof'}]:name==='dashboard_summary'?{invoice_waiting_count:3,reorder_items:[],monthly_top_items:[],weekly_out_qty:0}:name==='change_dispatch_line_item'?'mv-new':[];return query(data)},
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
  await page.click('#tabDashboard');
  const card = page.locator('[data-dashboard-action="invoices"]');
  await card.waitFor();
  assert.match(await card.innerText(), /รายการรอเปิด INV\s*3\s*เกิน 7 วัน 2 รายการ/);
  assert.match(await card.getAttribute('class'), /warning/);
  await page.screenshot({path:'/tmp/invoice-late-dash.png'});
  await card.click();
  await page.waitForSelector('#invoiceWaiting .request-card');
  const cards = page.locator('#invoiceWaiting .request-card');
  assert.equal(await cards.count(), 2);
  assert.match(await cards.nth(0).innerText(), /TD-OLD-00001[\s\S]*ค้าง 20 วัน[\s\S]*เกิน 7 วัน/, 'oldest first, flagged');
  assert.match(await cards.nth(0).getAttribute('class'), /invoice-late/);
  assert.doesNotMatch(await cards.nth(1).innerText(), /เกิน 7 วัน/);
  assert.doesNotMatch(await cards.nth(1).getAttribute('class'), /invoice-late/);
  await page.screenshot({path:'/tmp/invoice-late-tab.png'});
  assert.deepEqual(errors, []);
  console.log('invoice late browser regression: PASS');
 } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
