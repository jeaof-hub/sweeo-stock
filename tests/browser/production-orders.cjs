/* Browser regression: production orders "สั่งแล้ว รอของ" (migration 43). Supabase is simulated; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/production-orders.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const items = [{id:'i-a',active:true,code:'C-A',model:'MODEL-A',spec:'A',type:'Bulb',dept:'Retail',loc:'R1',opening:100,avg_month:10,rop:100,sort_order:1},
 {id:'i-b',active:true,code:'C-B',model:'MODEL-B',spec:'B',type:'Bulb',dept:'Retail',loc:'R2',opening:10,avg_month:10,rop:50,sort_order:2},
 {id:'i-c',active:true,code:'C-C',model:'MODEL-C',spec:'C',type:'Panel',dept:'Retail',opening:400,avg_month:1,rop:10,sort_order:3}];
const movements = [{id:'m-1',item_id:'i-a',kind:'out',qty:5,date:'2026-12-01',customer:'Shop'},{id:'m-2',item_id:'i-c',kind:'in',qty:100,date:'2026-11-20',customer:'STOCK IN'}];
const orders = [{id:'o28',lot:'LOT 28',order_date:'2026-11-06',note:''}];
const lines = [{id:'l-a',order_id:'o28',item_id:'i-a',item_label:'',qty:500},{id:'l-t',order_id:'o28',item_id:null,item_label:'T8 18W no box',qty:1000},{id:'l-c',order_id:'o28',item_id:'i-c',item_label:'',qty:100}];
const dash = {as_of:'2026-12-14',week_start:'2026-12-14',month_start:'2026-12-01',reorder_items:[{id:'i-a',model:'MODEL-A',severity:'red'},{id:'i-b',model:'MODEL-B',severity:'red'}],monthly_top_items:[],pending_approval_count:0,weekly_out_qty:0};
const mock = role => `window.testRpc=[];window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:${JSON.stringify(movements)},production_orders:${JSON.stringify(orders)},production_order_lines:${JSON.stringify(lines)}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='dashboard_summary'?${JSON.stringify(dash)}:name==='staff_display_names'?[]:[];return query(data)},
  from(name){return query(tables[name]||[])},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;
async function open(browser, role) {
 const page = await browser.newPage({viewport:{width:1280,height:900}});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 const dialogs=[]; page.on('dialog', d => { dialogs.push(d.message()); d.type()==='prompt' ? d.accept('factory cancelled') : d.accept(); });
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role)}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => !document.querySelector('#tabs').hidden && /อัปเดต|Updated|更新/.test(document.querySelector('#status').textContent));
 return {page,errors,dialogs};
}
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  { const {page,errors,dialogs} = await open(browser, 'admin');
   await page.click('#tabDashboard');
   // MODEL-A is ordered (LOT 28) so it leaves the reorder list; MODEL-B still needs ordering.
   assert.doesNotMatch(await page.locator('#dashboardReorder').innerText(), /MODEL-A/);
   assert.match(await page.locator('#dashboardReorder').innerText(), /MODEL-B/);
   assert.match(await page.locator('#dashboardCards').innerText(), /สินค้าที่ควรสั่งผลิต\s*1/);
   assert.match(await page.locator('#dashboardCards').innerText(), /สั่งแล้ว รอของ\s*2/, 'MODEL-C arrived via STOCK IN, so 2 lines still wait');
   const panel = await page.locator('#dashboardOrders').innerText();
   assert.match(panel, /LOT 28/); assert.match(panel, /MODEL-A[\s\S]*0 \/ 500[\s\S]*รอของ/); assert.match(panel, /T8 18W no box[\s\S]*0 \/ 1,000/);
   assert.doesNotMatch(panel, /MODEL-C/, 'fully received line leaves the panel');
   await page.click('#tabStock');
   assert.match(await page.locator('#alerts').innerText(), /1\s*ต้องสั่งผลิต[\s\S]*1\s*สั่งแล้ว รอของ/);
   assert.match(await page.locator('.item[data-id="i-a"]').textContent(), /สั่งแล้ว รอของ 500 ชิ้น/);
   await page.click('.item[data-id="i-a"]');
   assert.match(await page.locator('#iBody').innerText(), /สั่งผลิตแล้ว รอของ\s*500 ชิ้น · LOT 28/);
   await page.keyboard.press('Escape');
   await page.click('#tabDashboard');
   await page.click('#poAddBtn');
   assert.equal(await page.locator('#poLot').inputValue(), 'LOT 29');
   await page.fill('#poLines [data-po-item]', 'MODEL-C'); await page.fill('#poLines [data-po-qty]', '1,200');
   await page.click('#poAddLine');
   await page.locator('#poLines [data-po-item]').nth(1).fill('New lamp X'); await page.locator('#poLines [data-po-qty]').nth(1).fill('50');
   await page.fill('#poDate', '2026-12-14');
   await page.click('#poSave');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'create_production_order'));
   assert.match(dialogs.at(-1), /ยังไม่มีในระบบ \(New lamp X\)/);
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'create_production_order').args),
     {p_lot:'LOT 29',p_date:'2026-12-14',p_note:'',p_lines:[{item_id:'i-c',qty:1200},{label:'New lamp X',qty:50}]});
   await page.click('[data-po-close="l-a"]');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'close_production_order_line'));
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'close_production_order_line').args), {p_line:'l-a',p_note:'factory cancelled'});
   assert.deepEqual(errors, []);
   await page.close(); }
  { const {page,errors} = await open(browser, 'warehouse');
   await page.click('#tabDashboard');
   assert.match(await page.locator('#dashboardOrders').innerText(), /LOT 28/);
   assert.equal(await page.locator('#poAddBtn').isVisible(), false);
   assert.equal(await page.locator('[data-po-close]').count(), 0);
   assert.deepEqual(errors, []);
   await page.close(); }
  { const {page} = await open(browser, 'owner');
   await page.evaluate(() => { localStorage.setItem('sweeo-language', 'zh-TW'); }); await page.reload({waitUntil:'networkidle'});
   await page.waitForFunction(() => /更新/.test(document.querySelector('#status').textContent));
   await page.click('#tabDashboard');
   assert.match(await page.locator('#dashboardOrders').innerText(), /待到貨/);
   await page.close(); }
  console.log('production orders browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
