/* Browser regression: returns against a delivery note. Supabase is simulated; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/returns.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const items = [{id:'i-a',active:true,code:'C-A',model:'MODEL-A',spec:'A',type:'Bulb',dept:'Retail',opening:100,avg_month:1,rop:1},{id:'i-b',active:true,code:'C-B',model:'MODEL-B',spec:'B',type:'Bulb',dept:'Retail',opening:100,avg_month:1,rop:1}];
const requests = [{id:'req-a',status:'approved',requester_id:'wh',requester_role:'warehouse',document_date:'2026-12-01',delivery_date:'2026-12-01',delivery_note_no:'TD-20261201-00001',customer:'Shop A',created_at:'2026-12-01T02:00:00Z'}];
const lines = [{id:'l-a',request_id:'req-a',item_id:'i-a',requested_qty:5,approved_qty:5,purpose:'sale',return_required:true,movement_id:'m-1'},{id:'l-b',request_id:'req-a',item_id:'i-b',requested_qty:3,approved_qty:3,purpose:'sale',return_required:false,movement_id:'m-2'}];
const movements = [{id:'m-1',item_id:'i-a',kind:'out',qty:5,date:'2026-12-01'},{id:'m-2',item_id:'i-b',kind:'out',qty:3,date:'2026-12-01'},{id:'m-r',item_id:'i-a',kind:'in',qty:2,date:'2026-12-05',source:'return'}];
const returns = [{id:'r-1',request_id:'req-a',line_id:'l-a',movement_id:'m-r',qty:2,reason:'loan'}];
const mock = (role, rpcError) => `window.testRpc=[];window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:${JSON.stringify(movements)},stock_audit:[],dispatch_requests:${JSON.stringify(requests)},dispatch_request_lines:${JSON.stringify(lines)},dispatch_line_additions:[],invoices:[],customers:[],customer_aliases:[],dispatch_returns:${JSON.stringify(returns)}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});if(name==='record_dispatch_return'&&${rpcError?'true':'false'})return query(null,{message:'รับคืนได้ไม่เกิน 1 ชิ้น'});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[]:name==='dashboard_summary'?{}:name==='record_dispatch_return'?'mv':[];return query(data)},
  from(name){return query(tables[name]||[])},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;
async function open(browser, role, rpcError=false) {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role, rpcError)}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => !document.querySelector('#tabDeliveryNotes').hidden);
 await page.click('#tabDeliveryNotes');
 return {page,errors};
}
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  {
   const {page,errors} = await open(browser, 'admin');
   const card = await page.locator('[data-request="req-a"]').innerText();
   assert.match(card, /ต้องคืน · คืนแล้ว 2 ชิ้น · ค้างคืน 3 ชิ้น/);
   assert.match(card, /ค้างคืน 3 ชิ้น/);
   await page.selectOption('#deliveryNoteStatus', 'awaiting_return');
   assert.equal(await page.locator('[data-request="req-a"]').count(), 1);
   await page.click('[data-return-request="req-a"]');
   await page.waitForSelector('#dReturn[open]');
   assert.equal(await page.locator('#returnReason').inputValue(), 'loan');
   await page.fill('[data-return-line="l-a"]', '4');
   await page.click('#returnSave');
   assert.match(await page.locator('#returnMsg').innerText(), /คืนได้ 0–3/);
   await page.fill('[data-return-line="l-a"]', '3');
   await page.fill('[data-return-line="l-b"]', '1');
   await page.fill('#returnNote', 'คืนครบ');
   await page.click('#returnSave');
   await page.waitForFunction(() => testRpc.filter(c => c.name === 'record_dispatch_return').length === 2);
   const calls = await page.evaluate(() => testRpc.filter(c => c.name === 'record_dispatch_return').map(c => c.args));
   assert.deepEqual(calls.map(c => [c.p_line_id, c.p_qty, c.p_reason, c.p_note]), [['l-a',3,'loan','คืนครบ'],['l-b',1,'loan','คืนครบ']]);
   assert.deepEqual(errors, []);
   await page.close();
  }
  {
   const {page} = await open(browser, 'owner', true);
   await page.click('[data-return-request="req-a"]');
   await page.fill('[data-return-line="l-a"]', '1');
   await page.click('#returnSave');
   assert.match(await page.locator('#returnMsg').innerText(), /MODEL-A.*ไม่เกิน 1/);
   await page.close();
  }
  for (const role of ['warehouse']) {
   const {page} = await open(browser, role);
   assert.equal(await page.locator('[data-return-request]').count(), 0, role);
   await page.close();
  }
  console.log('returns browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
