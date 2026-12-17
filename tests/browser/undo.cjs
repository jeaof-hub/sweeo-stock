/* Browser regression: ย้อนกลับ (undo) for 5 minutes after a receipt, an own delivery note, or an approval (migration 48).
 * Supabase is simulated with fake items; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/undo.cjs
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
 {id:'req-new',status:'approved',requester_id:'u-owner',requester_role:'owner',document_date:'2026-12-17',delivery_date:'2026-12-17',delivery_note_no:'TD-20261217-00900',customer:'Shop Q',decided_by:'u-owner',decided_at:'2026-12-17T05:00:00Z',created_at:'2026-12-17T05:00:00Z'},
 {id:'req-w',status:'pending',requester_id:'u-admin',requester_role:'admin',document_date:'2026-12-17',delivery_date:'2026-12-17',delivery_note_no:'TD-20261217-00901',customer:'Shop Q',created_at:'2026-12-17T05:00:00Z'}
];
const lines = [
 {id:'l-1',request_id:'req-new',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:2,approved_qty:2,purpose:'sale',movement_id:'m-1'},
 {id:'l-2',request_id:'req-w',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:1,approved_qty:null,purpose:'sale'}
];
const movements = [];
const returns = [];
const changes = [];
const _unused = [{id:'c-0',request_id:'req-a',line_id:'l-a',old_item_id:'i-x',old_code:'C-X',old_model:'OLD-MODEL',new_item_id:'i-u',new_code:'C-U',new_model:'UFO-200',qty:13,reason:'ลงผิดครั้งแรก',changed_by:'u-owner',changed_at:'2026-10-07T03:00:00Z'}];
const mock = (role, opts = {}) => `window.testRpc=[];window.testFrom=[];window.supabase={createClient(){
 const tables={items:${JSON.stringify(items)},movements:${JSON.stringify(movements)},stock_audit:[],dispatch_requests:${JSON.stringify(requests)},dispatch_request_lines:${JSON.stringify(lines)},dispatch_line_additions:[],invoices:[],customers:[],customer_aliases:[],dispatch_returns:${JSON.stringify(returns)},dispatch_line_item_changes:${JSON.stringify(changes)},stock_counts:${JSON.stringify(opts.countOpen ? [{id:'cnt',title:'นับ',status:'open',count_date:'2026-12-16',opened_at:'2026-12-16T01:00:00Z'}] : [])}};
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in','gte','lte','neq'])q[k]=()=>q;return q;}
 function insertQuery(rows){window.testInsert=(window.testInsert||[]).concat(rows);return query(rows.map((r,i)=>({id:'mv-in-'+i})));}
 return {
  rpc(name,args){window.testRpc.push({name,args});if(name==='change_dispatch_line_item'&&${opts.rpcError?'true':'false'})return query(null,{message:'กำลังตรวจนับสต๊อก งดรับเข้า เบิกจ่าย'});const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[{user_id:'u-owner',name:'Aof'}]:name==='dashboard_summary'?{}:name==='create_dispatch_request'?'req-new':name==='approve_dispatch_request'?true:name==='soft_delete_movement'?true:name==='undo_dispatch_decision'?{status:(args.p_request_id==='req-w'?'pending':'cancelled'),delivery_note_no:'TD',requester_notified:args.p_request_id==='req-w'}:[];return query(data)},
  from(name){window.testFrom.push(name);const q=query(tables[name]||[]);q.insert=rows=>insertQuery(rows);return q},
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
async function hold(page, expect) {
 await page.waitForSelector('dialog.hold-dialog[open]');
 if (expect) assert.match(await page.locator('dialog.hold-dialog .hold-message').innerText(), expect);
 const b = await page.locator('dialog.hold-dialog [data-hold-ok]').boundingBox();
 await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(1700); await page.mouse.up();
 await page.waitForFunction(() => !document.querySelector('dialog.hold-dialog'));
}
const rpcs = (page, name) => page.evaluate(n => window.testRpc.filter(r => r.name === n).map(r => r.args), name);
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  { // receipt → undo deletes each new movement
   const {page,errors} = await open(browser, 'owner');
   assert.equal(await page.locator('#undoBar').isHidden(), true);
   await page.evaluate(() => document.getElementById('inBtn').click());
   await page.waitForSelector('#dEntry[open]');
   const line = page.locator('#eLines .line').first();
   await line.locator('.picker input').fill('UFO'); await line.locator('.sugg button[data-i]').first().click();
   await line.locator('.qtyin').fill('5');
   await page.click('#addLine');
   const l2 = page.locator('#eLines .line').nth(1);
   await l2.locator('.picker input').fill('HB68'); await l2.locator('.sugg button[data-i]').first().click();
   await l2.locator('.qtyin').fill('1');
   await page.click('#eSave'); await page.waitForSelector('#dEntryReview[open]'); await page.click('#erConfirm');
   await page.waitForSelector('#undoBar:not([hidden])');
   assert.match(await page.locator('#undoBar').innerText(), /บันทึกรับเข้าแล้ว 2 รายการ\s*ย้อนกลับ (5:00|4:5\d)/);
   { const bar = await page.locator('#undoBar').boundingBox(), act = await page.locator('#actions').boundingBox();
     assert.ok(bar.y + bar.height <= act.y + 1, `bar sits above the bottom buttons (${bar.y + bar.height} vs ${act.y})`); }
   await page.screenshot({path:'/tmp/undo-bar.png'});
   await page.click('#undoBtn');
   await hold(page, /ย้อนการรับเข้า 2 รายการสินค้า/);
   await page.waitForSelector('#undoBar', {state:'hidden'});
   assert.deepEqual(await rpcs(page, 'soft_delete_movement'), [{p_movement_id:'mv-in-0'},{p_movement_id:'mv-in-1'}]);
   assert.deepEqual(errors, []);
   await page.context().close();
  }
  { // owner's own delivery note → undo from the success dialog → cancelled
   const {page,errors} = await open(browser, 'owner');
   await page.evaluate(() => document.getElementById('outBtn').click());
   await page.waitForSelector('#dEntry[open]');
   const line = page.locator('#eLines .line').first();
   await line.locator('.picker input').fill('UFO'); await line.locator('.sugg button[data-i]').first().click();
   await line.locator('.qtyin').fill('2');
   await page.click('#eSave'); await page.waitForSelector('#dEntryReview[open]'); await page.click('#erConfirm');
   await page.waitForSelector('#dDispatchSuccess[open]');
   assert.equal(await page.locator('#dispatchSuccessUndo').isVisible(), true);
   await page.click('#dispatchSuccessUndo');
   await hold(page, /ย้อนการตัดสต๊อก TD-20261217-00900\? คืนยอดสต๊อกและยกเลิกใบส่งของนี้/);
   await page.waitForFunction(() => !document.getElementById('dDispatchSuccess').open);
   assert.deepEqual(await rpcs(page, 'undo_dispatch_decision'), [{p_request_id:'req-new'}]);
   assert.match(await page.locator('.toast').last().innerText(), /ยกเลิกใบส่งของและคืนยอดสต๊อก/);
   assert.equal(await page.locator('#undoBar').isHidden(), true);
   assert.deepEqual(errors, []);
   await page.context().close();
  }
  { // approval → undo from the bar → pending; requester already told on LINE
   const {page,errors} = await open(browser, 'owner');
   await page.click('#tabPending');
   const card = page.locator('[data-request="req-w"]');
   await card.locator('[data-request-action="approve"]').click();
   // (the mock keeps the request 'pending', so the success dialog stays shut; the bar still appears)
   await page.waitForSelector('#undoBar:not([hidden])');
   assert.match(await page.locator('#undoBar').innerText(), /อนุมัติแล้ว TD-20261217-00901/);
   await page.click('#undoBtn');
   await hold(page, /ย้อนการอนุมัติ TD-20261217-00901\? คืนยอดสต๊อกและคำขอกลับไปรออนุมัติ/);
   await page.waitForSelector('#undoBar', {state:'hidden'});
   assert.deepEqual(await rpcs(page, 'undo_dispatch_decision'), [{p_request_id:'req-w'}]);
   assert.match((await page.locator('.toast').allInnerTexts()).join(' | '), /ผู้ขอได้รับแจ้งผลอนุมัติใน LINE ไปแล้ว/);
   // close button dismisses without undoing; bar expires by itself after 5 minutes
   await page.evaluate(() => document.getElementById('undoBar').hidden = true);
   assert.deepEqual(errors, []);
   await page.context().close();
  }
  console.log('undo browser regression: PASS');
 } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
