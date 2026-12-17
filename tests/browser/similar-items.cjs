/* Browser regression: look-alike model warning when picking an item (similar-items.js).
 * Supabase is simulated with fake items; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/similar-items.cjs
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
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome});
 try {
  const {page,errors} = await open(browser, 'owner');
  await page.click('#tabStock').catch(()=>{});
  await page.evaluate(() => document.getElementById('outBtn').click());
  await page.waitForSelector('#dEntry[open]');
  const line = page.locator('#eLines .line').first();
  const input = line.locator('.picker input');
  await input.fill('kit');
  const sugg = line.locator('.sugg');
  await sugg.waitFor({state:'visible'});
  // look-alikes in the list have the letter that tells them apart marked (the picker lists inactive items too, as before)
  assert.equal(await sugg.locator('button[data-i]').count(), 3);
  assert.deepEqual(await sugg.locator('mark.diff').allInnerTexts(), ['C', 'N', 'W']);
  await sugg.locator('button[data-i]', {hasText:'ZZ-KitC1528'}).click();
  const note = line.locator('.sel .lookalike');
  await note.waitFor();
  const text = await note.innerText();
  assert.match(text, /ตรวจรุ่นอีกครั้ง: ZZ-KitC1528 · รุ่นคล้ายกัน ZZ-KitN1528 \(คงเหลือ 7\)/);
  assert.doesNotMatch(text, /KitW1528/, 'inactive look-alike left out');
  assert.equal(await note.locator('b mark.diff').innerText(), 'C');
  await page.screenshot({path:'/tmp/similar-items-note.png'});
  // an item with no look-alike shows no note
  await input.fill('UFO'); await sugg.locator('button[data-i]').first().click();
  assert.equal(await line.locator('.sel .lookalike').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways overflow');
  await page.screenshot({path:'/tmp/similar-items.png'});
  // the note does not block saving: pick the look-alike again and the line still holds the item
  await input.fill('KitN'); await sugg.locator('button[data-i]').first().click();
  assert.equal(await line.getAttribute('data-item'), 'i-n');
  assert.deepEqual(errors, []);
  console.log('similar items browser regression: PASS');
 } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
