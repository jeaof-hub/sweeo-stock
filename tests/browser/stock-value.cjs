/* Browser regression: stock value at cost tab (founder/owner only).
 * Supabase is simulated with fake numbers. No production data or permissions are changed.
 * Run: python3 -m http.server 8765 & node tests/browser/stock-value.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const items = [
 {id:'i-a',active:true,code:'C-A',model:'MODEL-A',spec:'A',type:'Bulb',dept:'Retail',opening:1000,avg_month:10,rop:1},
 {id:'i-b',active:true,code:'C-B',model:'MODEL-B',spec:'B',type:'Tube',dept:'Project',opening:200,avg_month:50,rop:1},
 {id:'i-c',active:true,code:'C-C',model:'MODEL-C',spec:'C',type:'Bulb',dept:'Retail',opening:30,avg_month:1,rop:1}
];
const costs = [{item_id:'i-a',unit_cost:10,as_of:'2026-08-31',note:''},{item_id:'i-b',unit_cost:100,as_of:'2026-08-31',note:''}];
const mock = (role, mode) => `window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:[],stock_audit:[],dispatch_requests:[],dispatch_request_lines:[],dispatch_line_additions:[],invoices:[],customers:[],customer_aliases:[],item_costs:${['costs','demand'].includes(mode)?JSON.stringify(costs):'[]'},item_demand:${mode==='demand'?'[{item_id:\'i-a\',avg_month:400,sd_month:10,rop:900,months:11,dated_qty:3000,undated_qty:1400,window_start:\'2026-01-01\',window_end:\'2026-11-30\'}]':'[]'}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in'])q[k]=()=>q;return q;}
 return {
  rpc(name){const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[]:name==='dashboard_summary'?{}:[];return query(data)},
  from(name){if(name==='item_costs'&&'${mode}'==='missing')return query(null,{code:'42P01',message:'missing'});if(name==='item_costs'&&!['founder','owner'].includes('${role}'))throw new Error('non-owner must not request costs');return query(tables[name]||[])},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;
async function open(browser, role, mode='costs') {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role, mode)}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => document.querySelector('#list .item'));
 return {page,errors};
}
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  // 1. Owner: total, slow stock, missing cost and per-row values.
  {
   const {page,errors} = await open(browser, 'owner');
   assert.equal(await page.locator('#tabValue').isVisible(), true);
   await page.click('#tabValue');
   const cards = await page.locator('#valueCards').innerText();
   assert.match(cards, /30,000/, 'total = 1000x10 + 200x100');
   assert.match(cards, /10,000/, 'slow = MODEL-A (100 months of cover)');
   assert.match(cards, /33%/);
   assert.match(await page.locator('#valueList').innerText(), /MODEL-B[\s\S]*20,000[\s\S]*MODEL-A[\s\S]*10,000/);
   assert.match(await page.locator('#valueMissingTitle').innerText(), /\(1\)/);
   assert.match(await page.locator('#valueSource').innerText(), /31 ส\.ค\. 69/);
   await page.click('[data-value-item="i-a"]');
   await page.waitForSelector('#dItem[open]');
   assert.match(await page.locator('#iBody').innerText(), /ต้นทุนต่อชิ้น[\s\S]*10\.00[\s\S]*มูลค่าคงเหลือ[\s\S]*10,000/);
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 2. Admin and warehouse never see the tab and never request costs.
  for (const role of ['admin','warehouse','auditor']) {
   const {page,errors} = await open(browser, role);
   assert.equal(await page.locator('#tabValue').isHidden(), true, role);
   await page.click('#list .item');
   await page.waitForSelector('#dItem[open]');
   assert.doesNotMatch(await page.locator('#iBody').innerText(), /ต้นทุนต่อชิ้น/, role);
   assert.deepEqual(errors, [], role);
   await page.close();
  }
  // 3. Before the migration (table missing) the tab shows a calm empty state.
  {
   const {page,errors} = await open(browser, 'founder', 'missing');
   await page.click('#tabValue');
   assert.match(await page.locator('#valueList').innerText(), /ยังไม่มีข้อมูลต้นทุน/);
   assert.deepEqual(errors, []);
   await page.close();
  }
  // 4. Computed demand replaces the hand-set average/ROP; the editor still shows the hand-set values.
  {
   const {page,errors} = await open(browser, 'owner', 'demand');
   await page.click('[data-id="i-a"]');
   await page.waitForSelector('#dItem[open]');
   const body = await page.locator('#iBody').innerText();
   assert.match(body, /ขายเฉลี่ยต่อเดือน\s*400 ชิ้น \(คำนวณจาก 11 เดือนล่าสุด รวมรายการที่ไม่มีวันที่/);
   assert.match(body, /จุดสั่งผลิต\s*900 ชิ้น/);
   await page.locator('#dItem [data-act="edit"]').first().click(); await page.waitForSelector('#dEdit[open]');
   {
     assert.equal(await page.locator('#xAvg').inputValue(), '10'); assert.equal(await page.locator('#xRop').inputValue(), '1');
     assert.match(await page.locator('#xDemandNote').innerText(), /ขายเฉลี่ย 400/); }
   assert.deepEqual(errors, []);
   await page.close();
  }
  console.log('stock value browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
