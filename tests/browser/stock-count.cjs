/* Browser regression: stock count rounds (migration 41). Supabase is simulated; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/stock-count.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const items = [{id:'i-a',active:true,code:'C-A',model:'MODEL-A',spec:'A',type:'Bulb',dept:'Retail',loc:'R1',opening:100,avg_month:1,rop:1,sort_order:1},
 {id:'i-b',active:true,code:'C-B',model:'MODEL-B',spec:'B',type:'Bulb',dept:'Retail',loc:'R2',opening:10,avg_month:1,rop:1,sort_order:2},
 {id:'i-c',active:true,code:'C-C',model:'MODEL-C',spec:'C',type:'Panel',dept:'Project',opening:4,avg_month:1,rop:1,sort_order:3}];
const movements = [{id:'m-1',item_id:'i-a',kind:'out',qty:5,date:'2026-12-01'}];
const openRound = {id:'cnt-1',title:'ตรวจนับประจำปี 2569',count_date:'2026-12-12',status:'open',opened_by:'u-admin',opened_at:'2026-12-12T01:00:00Z'};
const pastRound = {id:'cnt-0',title:'นับกลางปี',count_date:'2026-06-30',status:'applied',opened_by:'u-admin',opened_at:'2026-06-30T01:00:00Z',closed_by:'u-owner',closed_at:'2026-06-30T09:00:00Z',adjusted_items:4};
const lists = [{id:'lst-1',name:'ERP TH110 สิ้นปี 2569',source:'erp',created_at:'2026-12-14T09:00:00Z',stock_count_list_items:[{count:2}]}];
const listItems = [{list_id:'lst-1',item_id:'i-b',erp_code:'C-B',erp_qty:10,erp_tags:'000002',sort_order:1},{list_id:'lst-1',item_id:'i-a',erp_code:'C-A',erp_qty:100,erp_tags:'000001',sort_order:2}];
const lines = [{count_id:'cnt-1',item_id:'i-b',counted_qty:8,counted_by:'u-warehouse',counted_at:'2026-12-12T02:00:00Z'}];
const mock = (role, open) => `window.testRpc=[];window.supabase={createClient(){
 const tables=window.testTables={items:${JSON.stringify(items)},movements:${JSON.stringify(movements)},stock_audit:[],dispatch_requests:[],dispatch_request_lines:[],dispatch_line_additions:[],invoices:[],customers:[],customer_aliases:[],dispatch_returns:[],
  stock_counts:${JSON.stringify(open ? [open === 'list' ? {...openRound, list_id:'lst-1'} : openRound, pastRound] : [pastRound])},stock_count_lists:${JSON.stringify(lists)},stock_count_list_items:${JSON.stringify(listItems)},stock_count_lines:${JSON.stringify(open ? lines : [])}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[{user_id:'u-warehouse',name:'Wichai'},{user_id:'u-admin',name:'Anong'},{user_id:'u-owner',name:'Boss'}]:name==='dashboard_summary'?{}:name==='apply_stock_count'?{counted:2,adjusted:2,qty_in:0,qty_out:3}:name==='open_stock_count'?'cnt-9':name==='stock_count_items'?(${role === 'counter' ? 'true' : 'false'}?tables.items.map(({id,code,model,spec,type,dept,loc,sort_order})=>({id,code,model,spec,type,dept,loc,sort_order,bal:id==='i-a'?95:id==='i-b'?10:4})):null):[];window.testRpcNames=(window.testRpcNames||[]).concat(name);return query(data)},
  from(name){window.testFrom=(window.testFrom||[]).concat(name);if(${role === 'auditor' ? 'true' : 'false'}&&name.startsWith('stock_count'))return query(null,{message:'permission denied'});return query(tables[name]||[])},
  channel(){const c={on(e,o,cb){(window.testRt=window.testRt||[]).push({table:o&&o.table,cb});return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},signOut(){return Promise.resolve()},getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;
async function open(browser, role, isOpen, lang) {
 const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 const dialogs=[]; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
 if (lang) await page.addInitScript(l => localStorage.setItem('sweeo-language', l), lang);
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role, isOpen)}));
 await page.goto(base,{waitUntil:'networkidle'});
 await page.waitForFunction(() => !document.querySelector('#tabs').hidden && /อัปเดต|Updated|更新/.test(document.querySelector('#status').textContent));
 return {page,errors,dialogs};
}
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  { // warehouse counts blind
   const {page,errors} = await open(browser, 'warehouse', true);
   assert.equal(await page.locator('#countBanner').isVisible(), true);
   assert.match(await page.locator('#countBanner').innerText(), /กำลังตรวจนับสต๊อก \(ตรวจนับประจำปี 2569\)/);
   await page.click('#countBanner');
   await page.waitForSelector('#viewCount:not([hidden])');
   assert.equal(await page.locator('#countOpenBox').isVisible(), false);
   assert.equal(await page.locator('#countConfirmBar').isVisible(), false);
   assert.equal(await page.locator('[data-count-filter="diff"]').isVisible(), true);
   assert.match(await page.locator('[data-count-row="i-a"]').innerText(), /ในระบบ\s*95/, 'counting shows the system quantity');
   await page.click('[data-count-match="i-c"]');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'set_stock_count_line' && c.args.p_item === 'i-c'));
   assert.equal(await page.evaluate(() => testRpc.find(c => c.args?.p_item === 'i-c').args.p_qty), 4, 'tick saves the system quantity');
   assert.equal(await page.locator('[data-count-qty="i-c"]').inputValue(), '4');
   assert.equal(await page.locator('[data-count-match="i-c"]').getAttribute('aria-pressed'), 'true');
   await page.evaluate(() => { window.testRpc = []; });
   assert.match(await page.locator('#countCards').innerText(), /2 \/ 3/);
   assert.equal(await page.locator('[data-count-match="i-b"]').getAttribute('aria-pressed'), 'false');
   assert.equal(await page.locator('[data-count-qty="i-b"]').inputValue(), '8');
   assert.match(await page.locator('[data-count-row="i-b"] [data-count-status]').innerText(), /Wichai/);
   await page.fill('[data-count-qty="i-a"]', 'abc');
   await page.press('[data-count-qty="i-a"]', 'Enter');
   assert.match(await page.locator('[data-count-row="i-a"] [data-count-status]').innerText(), /จำนวนเต็ม/);
   assert.equal(await page.evaluate(() => testRpc.filter(c => c.name === 'set_stock_count_line').length), 0);
   await page.fill('[data-count-qty="i-a"]', '1,234');
   await page.press('[data-count-qty="i-a"]', 'Enter');
   assert.equal(await page.evaluate(() => document.activeElement.dataset.countQty), 'i-b', 'Enter moves to the next item');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'set_stock_count_line'));
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'set_stock_count_line').args), {p_count:'cnt-1',p_item:'i-a',p_qty:1234,p_note:''});
   await page.waitForFunction(() => /3 \/ 3/.test(document.querySelector('#countCards').innerText));
   await page.click('[data-count-filter="todo"]');
   assert.equal(await page.locator('[data-count-row]').count(), 0);
   await page.click('[data-count-filter="all"]');
   await page.fill('[data-count-qty="i-b"]', '');
   await page.locator('[data-count-qty="i-b"]').blur();
   await page.waitForFunction(() => testRpc.filter(c => c.name === 'set_stock_count_line').length === 2);
   assert.equal(await page.evaluate(() => testRpc.filter(c => c.name === 'set_stock_count_line')[1].args.p_qty), null);
   assert.equal(await page.locator('#countHistoryBox').isVisible(), true);
   assert.equal(await page.locator('[data-count-csv]').count(), 0, 'warehouse cannot download past results');
   await page.click('[data-count-dept="Project"]');   // department chips narrow the list and the progress cards
   assert.deepEqual(await page.$$eval('[data-count-row]', rs => rs.map(r => r.dataset.countRow)), ['i-c']);
   assert.match(await page.locator('#countCards').innerText(), /1 \/ 1/);
   assert.equal(await page.evaluate(() => localStorage.getItem('sweeo-count-depts')), '["Project"]');
   await page.click('[data-count-dept=""]');
   assert.equal(await page.locator('[data-count-row]').count(), 3);
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // admin counts and downloads CSV but cannot confirm (migration 45); sees who closed the round
   const {page,errors} = await open(browser, 'admin', true);
   await page.click('#tabCount');
   assert.equal(await page.locator('#countConfirmBar').isVisible(), false, 'admin has no confirm/cancel');
   assert.equal(await page.locator('#countConfirmNote').isVisible(), true);
   assert.equal(await page.locator('#countCsvBtn').isVisible(), true);
   await page.evaluate(() => { const r = testTables.stock_counts.find(x => x.id === 'cnt-1'); Object.assign(r, {status:'applied', closed_by:'u-owner', closed_at:'2026-12-12T09:00:00Z', adjusted_items:8}); testRt.filter(h => h.table === 'stock_counts').forEach(h => h.cb({})); });
   await page.waitForSelector('#countClosedNote:not([hidden])');
   assert.equal(await page.locator('#countClosedNote').innerText(), 'Boss ยืนยันปรับยอดรอบนับแล้ว ปรับ 8 รายการ');
   assert.match(await page.locator('.toast').first().innerText(), /Boss ยืนยันปรับยอดรอบนับแล้ว/);
   await page.waitForFunction(() => !document.querySelector('#countBanner') || document.querySelector('#countBanner').hidden);
   assert.equal(await page.locator('#countOpenBox').isVisible(), true);
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // owner sees differences and confirms
   const {page,errors,dialogs} = await open(browser, 'owner', true);
   assert.equal(await page.locator('#outBtn').isVisible(), false, 'stock actions hidden during a count');
   await page.click('#tabCount');
   assert.match(await page.locator('[data-count-row="i-b"]').innerText(), /ในระบบ\s*10[\s\S]*-2/);
   assert.match(await page.locator('#countCards').innerText(), /ไม่ตรงระบบ\s*1\s*เพิ่ม 0 \/ ลด 2 ชิ้น/);
   await page.fill('[data-count-qty="i-a"]', '96');
   await page.locator('[data-count-qty="i-a"]').blur();
   await page.waitForFunction(() => /\+1/.test(document.querySelector('[data-count-row="i-a"] [data-count-diff]').innerText));
   await page.click('[data-count-filter="diff"]');
   assert.deepEqual(await page.$$eval('[data-count-row]', rs => rs.map(r => r.dataset.countRow)), ['i-a','i-b']);
   const download = page.waitForEvent('download');
   await page.click('#countCsvBtn');
   assert.equal((await download).suggestedFilename(), 'stock-count-2026-12-12.csv');
   // hold to confirm: the summary is on screen; a tap or an early release does nothing
   assert.match(await page.locator('#countApplySummary').innerText(), /ยืนยันปรับยอด 2 รายการที่ไม่ตรงระบบ \(เพิ่ม 1 \/ ลด 2 ชิ้น\).*กดค้างไว้ 1\.5 วินาที/);
   const applyCalls = () => page.evaluate(() => testRpc.filter(c => c.name === 'apply_stock_count').length);
   await page.click('#countApplyBtn');
   await page.waitForTimeout(300);
   assert.equal(await applyCalls(), 0, 'a tap does not confirm');
   const box = await page.locator('#countApplyBtn').boundingBox();
   await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up();
   await page.waitForTimeout(300);
   assert.equal(await applyCalls(), 0, 'released early does not confirm');
   // keyboard: Enter falls back to the confirm dialog with the full summary
   await page.focus('#countApplyBtn'); await page.keyboard.press('Enter');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'apply_stock_count'));
   assert.match(dialogs.at(-1), /ยืนยันปรับยอด 2 รายการที่ไม่ตรงระบบ \(เพิ่ม 1 \/ ลด 2 ชิ้น\) จากที่นับแล้ว 2 รายการ; อีก 1 รายการ/);
   // pointer: a full 1.5 s hold confirms once
   await page.waitForSelector('#countApplyBtn:not([disabled])');
   const box2 = await page.locator('#countApplyBtn').boundingBox();
   if (box2) { await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2); await page.mouse.down(); await page.waitForTimeout(1700); await page.mouse.up();
     await page.waitForFunction(() => testRpc.filter(c => c.name === 'apply_stock_count').length === 2); }
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'apply_stock_count').args), {p_count:'cnt-1'});
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // admin opens a round
   const {page,errors,dialogs} = await open(browser, 'admin', false);
   assert.equal(await page.locator('#countBanner').isVisible(), false);
   assert.equal(await page.locator('#outBtn').isVisible(), true, 'actions back when no round');
   await page.click('#tabCount');
   assert.equal(await page.locator('#countOpenBox').isVisible(), true);
   assert.equal(await page.locator('#countActive').isVisible(), false);
   assert.deepEqual(await page.$$eval('#countScope option', os => os.map(o => o.textContent)), ['สินค้าทั้งหมดในแอป (3 รายการ)', 'ERP TH110 สิ้นปี 2569 (2 รายการ)']);
   assert.match(await page.locator('#countHistory').textContent(), /นับกลางปี[\s\S]*ปรับยอดแล้ว 4 รายการ · Boss/);
   await page.fill('#countTitle', 'ตรวจนับประจำปี 2569');
   await page.fill('#countDate', '2026-12-12');
   await page.click('#countOpenBtn');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'open_stock_count'));
   assert.match(dialogs[0], /รับเข้า เบิกจ่าย และรับคืนไม่ได้/);
   assert.deepEqual(await page.evaluate(() => testRpc.find(c => c.name === 'open_stock_count').args), {p_title:'ตรวจนับประจำปี 2569',p_date:'2026-12-12',p_list:'lst-1'}, 'ERP list is the default scope');
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // warehouse with no round
   const {page} = await open(browser, 'warehouse', false);
   await page.click('#tabCount');
   assert.equal(await page.locator('#countNone').isVisible(), true);
   assert.equal(await page.locator('#countOpenBox').isVisible(), false);
   await page.close();
  }
  { // executive sees nothing of it
   const {page,errors} = await open(browser, 'auditor', true);
   assert.equal(await page.locator('#tabCount').isVisible(), false);
   assert.equal(await page.locator('#countBanner').isVisible(), false);
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // stock counter (ผู้ตรวจนับ): count tab only, no quantities
   const {page,errors} = await open(browser, 'counter', true);
   assert.match(await page.locator('#roleBadge').innerText(), /ผู้ตรวจนับ/);
   assert.deepEqual(await page.$$eval('#tabs .tab', ts => ts.filter(t => !t.hidden).map(t => t.id)), ['tabCount']);
   assert.equal(await page.locator('#viewCount').isVisible(), true);
   assert.equal(await page.locator('#outBtn').isVisible(), false);
   assert.equal(await page.locator('#alerts').isVisible(), false);
   assert.match(await page.locator('[data-count-row="i-a"]').innerText(), /ในระบบ\s*95/);
   assert.match(await page.locator('[data-count-row="i-b"]').innerText(), /-2/);
   assert.equal(await page.locator('[data-count-row]').count(), 3);
   const used = await page.evaluate(() => ({ from: [...new Set(window.testFrom || [])].sort(), rpc: [...new Set(window.testRpcNames || [])] }));
   assert.deepEqual(used.from, ['stock_count_lines','stock_count_lists','stock_counts'], 'counter reads only count tables');
   assert.ok(!used.rpc.includes('dashboard_summary') && used.rpc.includes('stock_count_items'), JSON.stringify(used.rpc));
   await page.click('[data-count-match="i-c"]');
   await page.waitForFunction(() => testRpc.some(c => c.name === 'set_stock_count_line'));
   assert.equal(await page.evaluate(() => testRpc.find(c => c.name === 'set_stock_count_line').args.p_qty), 4);
   assert.match(await page.locator('[data-count-row="i-c"] [data-count-status]').innerText(), /^\d{1,2}:\d{2}/);
   assert.deepEqual(errors, []);
   await page.close();
  }
  {
   const {page} = await open(browser, 'counter', false);
   assert.equal(await page.locator('#countNone').isVisible(), true);
   assert.equal(await page.locator('#countOpenBox').isVisible(), false);
   await page.close();
  }
  { // round on the ERP count list: only its items, in tag order, with ERP vs app
   const {page,errors} = await open(browser, 'admin', 'list');
   await page.click('#tabCount');
   assert.deepEqual(await page.$$eval('[data-count-row]', rs => rs.map(r => r.dataset.countRow)), ['i-b','i-a']);
   assert.match(await page.locator('#countSource').innerText(), /นับตามรายการ ERP TH110 สิ้นปี 2569/);
   assert.match(await page.locator('[data-count-row="i-a"] .count-erp').innerText(), /ERP 100 · ต่างจากแอป \+5 · ใบนับ 000001/);
   assert.match(await page.locator('[data-count-row="i-b"] .count-erp').innerText(), /ERP 10 · ตรงกับแอป/);
   assert.match(await page.locator('#countCards').innerText(), /ERP ไม่ตรงแอป\s*1/);
   await page.click('[data-count-filter="erpdiff"]');
   assert.deepEqual(await page.$$eval('[data-count-row]', rs => rs.map(r => r.dataset.countRow)), ['i-a']);
   await page.click('[data-count-filter="all"]');
   await page.fill('#countQuery', '000002');
   assert.deepEqual(await page.$$eval('[data-count-row]', rs => rs.map(r => r.dataset.countRow)), ['i-b']);
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // Chinese interface
   const {page} = await open(browser, 'owner', true, 'zh-TW');
   assert.match(await page.locator('#countBanner').innerText(), /盤點進行中（ตรวจนับประจำปี 2569）/);
   assert.match(await page.locator('#tabCount').innerText(), /庫存盤點/);
   await page.close();
  }
  console.log('stock count browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
