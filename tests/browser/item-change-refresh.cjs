/* Browser regression: change the item on a delivery-note line (migration 46), the ↻ refresh button,
 * and on-demand Excel/manual libraries. Supabase is simulated; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/item-change-refresh.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const items = [
 {id:'i-u',active:true,code:'C-U',model:'UFO-200',spec:'UFO',type:'High Bay',dept:'Retail',opening:72,avg_month:1,rop:1},
 {id:'i-h',active:true,code:'C-H',model:'HB68-200',spec:'HB68',type:'High Bay',dept:'Project',opening:20,avg_month:1,rop:1},
 {id:'i-h2',active:true,code:'C-H2',model:'HB68-200',spec:'HB68 old',type:'High Bay',dept:'Project',opening:1,avg_month:1,rop:1}
];
const requests = [{id:'req-a',status:'approved',requester_id:'u-admin',requester_role:'admin',document_date:'2026-10-02',delivery_date:'2026-10-02',delivery_note_no:'TD-20261006-00001',customer:'Shop A',created_at:'2026-10-06T02:00:00Z'}];
const lines = [
 {id:'l-a',request_id:'req-a',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:13,approved_qty:13,purpose:'sale',movement_id:'m-1'},
 {id:'l-b',request_id:'req-a',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:2,approved_qty:2,purpose:'sale',movement_id:'m-2'}
];
const movements = [{id:'m-1',item_id:'i-u',kind:'out',qty:13,date:'2026-10-02'},{id:'m-2',item_id:'i-h',kind:'out',qty:2,date:'2026-10-02'},{id:'m-r',item_id:'i-h',kind:'in',qty:1,date:'2026-10-05',source:'return'}];
const returns = [{id:'r-1',request_id:'req-a',line_id:'l-b',movement_id:'m-r',qty:1,reason:'loan'}];
const changes = [{id:'c-0',request_id:'req-a',line_id:'l-a',old_item_id:'i-x',old_code:'C-X',old_model:'OLD-MODEL',new_item_id:'i-u',new_code:'C-U',new_model:'UFO-200',qty:13,reason:'ลงผิดครั้งแรก',changed_by:'u-owner',changed_at:'2026-10-07T03:00:00Z'}];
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
async function holdConfirm(page, expect) {   // the hold-to-confirm dialog (micro-ux.js confirmHold)
 await page.waitForSelector('dialog.hold-dialog[open]');
 if (expect) assert.match(await page.locator('dialog.hold-dialog .hold-message').innerText(), expect);
 const b = await page.locator('dialog.hold-dialog [data-hold-ok]').boundingBox();
 await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(1700); await page.mouse.up();
 await page.waitForFunction(() => !document.querySelector('dialog.hold-dialog'));
}
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  { // owner: start-up loads no Excel/manual library; change item; history; refresh button
   const {page,errors,cdn} = await open(browser, 'owner');
   assert.deepEqual(cdn.filter(u => /xlsx|marked|purify/.test(u)), [], 'heavy libraries load at start-up');
   assert.equal(await page.evaluate(() => typeof window.XLSX), 'undefined');
   await page.click('#tabDeliveryNotes');
   const card = page.locator('[data-request="req-a"]');
   assert.match(await card.innerText(), /แก้รหัสสินค้า: OLD-MODEL → UFO-200 · ลงผิดครั้งแรก · Aof/);
   assert.equal(await page.locator('[data-item-change="l-a"]').count(), 1);
   assert.equal(await page.locator('[data-item-change="l-b"]').count(), 0, 'line with a return has no button');
   { // only the buttons act: tapping the item name or the empty middle of a row must not open "แก้ไขจำนวน"
     let prompts = 0; const onDialog = d => { prompts++; d.dismiss(); }; page.on('dialog', onDialog);
     const row = page.locator('[data-request="req-a"] .request-lines .line-row').first();
     assert.equal(await page.locator('[data-request="req-a"] .request-lines label').count(), 0, 'rows are not <label>');
     await row.locator('span').first().click();
     const box = await row.boundingBox(); const act = await row.locator('.line-actions').boundingBox();
     await page.mouse.click((box.x + act.x) / 2 + 40, box.y + box.height / 2);
     await page.waitForTimeout(200);
     assert.equal(prompts, 0, 'row tap opened a quantity prompt');
     assert.equal(await page.locator('#dItemChange[open]').count(), 0);
     await row.locator('[data-qty-edit]').click(); await page.waitForTimeout(200);
     assert.equal(prompts, 1, 'แก้ไขจำนวน button still opens its prompt');
     page.off('dialog', onDialog);
   }
   await page.click('[data-item-change="l-a"]');
   await page.waitForSelector('#dItemChange[open]');
   assert.match(await page.locator('#itemChangeSub').innerText(), /TD-20261006-00001 · Shop A · 13 ชิ้น/);
   assert.equal(await page.locator('#itemChangeList option').count(), 2, 'current item left out of the list');
   await page.fill('#itemChangeTo', 'HB68-200');            // ambiguous model name
   await page.fill('#itemChangeReason', 'ส่ง HB68 ไปจริง');
   await page.click('#itemChangeSave');
   assert.match(await page.locator('#itemChangeMsg').innerText(), /เลือกสินค้าจากรายการ/);
   await page.fill('#itemChangeTo', 'HB68-200 · C-H');
   await page.fill('#itemChangeReason', 'x');
   await page.click('#itemChangeSave');
   assert.match(await page.locator('#itemChangeMsg').innerText(), /อย่างน้อย 2/);
   await page.fill('#itemChangeReason', 'ส่ง HB68 ไปจริง');
   await page.click('#itemChangeSave');
   await holdConfirm(page, /เปลี่ยนสินค้า 13 ชิ้น จาก UFO-200.*เป็น HB68-200/);
   await page.waitForFunction(() => testRpc.some(c => c.name === 'change_dispatch_line_item'));
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'change_dispatch_line_item').args), {p_line_id:'l-a',p_item_id:'i-h',p_reason:'ส่ง HB68 ไปจริง'});
   await page.waitForFunction(() => !document.querySelector('#dItemChange').open);
   // ↻ : reloads every table and says so
   const before = await page.evaluate(() => testFrom.filter(n => n === 'items').length);
   await page.click('#refreshBtn');
   await page.waitForFunction(() => /รีเฟรชข้อมูลแล้ว/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ')));
   assert.ok(await page.evaluate(() => testFrom.filter(n => n === 'items').length) > before, 'refresh reloaded data');
   assert.equal(await page.locator('#refreshBtn.busy').count(), 0);
   // Excel export loads its library on first use only
   await page.click('#tabStock').catch(() => {});
   await page.evaluate(() => document.getElementById('exportBtn').click());
   await page.waitForFunction(() => window.testXlsx);
   assert.match(await page.evaluate(() => window.testXlsx), /^SWEEO_stock_\d{4}-\d{2}-\d{2}\.xlsx$/);
   assert.equal(cdn.filter(u => /xlsx\.full\.min\.js$/.test(u)).length, 1);
   assert.deepEqual(errors, []);
   // ↻ with a newer version online: the page reloads itself onto it
   await page.route('**/index.html?check=*', r => r.fulfill({contentType:'text/html', body:'<script src="app.js?v=newer-1"></script>'}));
   await page.evaluate(() => { window.beforeReload = true; });
   await Promise.all([page.waitForEvent('load'), page.click('#refreshBtn')]);
   assert.equal(await page.evaluate(() => window.beforeReload === undefined), true, 'page reloaded for the new version');
   await page.close();
  }
  { // database refusal is shown in the dialog
   const {page} = await open(browser, 'founder', {rpcError:true});
   await page.click('#tabDeliveryNotes');
   await page.click('[data-item-change="l-a"]');
   await page.fill('#itemChangeTo', 'HB68-200 · C-H');
   await page.fill('#itemChangeReason', 'ส่งผิด');
   await page.click('#itemChangeSave');
   await holdConfirm(page, /เปลี่ยนสินค้า 13 ชิ้น จาก UFO-200.*เป็น HB68-200/);
   await page.waitForFunction(() => /ตรวจนับ/.test(document.querySelector('#itemChangeMsg').textContent));
   await page.close();
  }
  for (const role of ['admin', 'warehouse']) { // no button for other roles
   const {page} = await open(browser, role);
   await page.click('#tabDeliveryNotes');
   assert.equal(await page.locator('[data-item-change]').count(), 0, role);
   await page.close();
  }
  console.log('item change + refresh browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
