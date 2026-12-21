/* Browser regression: micro-interactions (micro-ux.js) — loading button, badge bump, pull to refresh in the installed app. Supabase is simulated; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/micro-ux.cjs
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
  rpc(name,args){window.testRpc.push({name,args});if(name==='change_dispatch_line_item'&&${opts.rpcError?'true':'false'})return query(null,{message:'กำลังตรวจนับสต๊อก งดรับเข้า เบิกจ่าย'});if(name==='change_dispatch_line_item')return {then(a,b){return new Promise(r=>setTimeout(()=>r({data:'mv',error:null}),800)).then(a,b)}};const data=name==='my_role'?'${role}':name==='my_username'?'${role}':name==='staff_display_names'?[{user_id:'u-owner',name:'Aof'}]:name==='dashboard_summary'?{}:name==='change_dispatch_line_item'?'mv-new':[];return query(data)},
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
 if (opts.standalone) await page.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = q => /display-mode: standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q); });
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
  { // loading button + badge bump
   const {page,errors} = await open(browser, 'owner');
   await page.click('#tabDeliveryNotes');
   await page.click('[data-item-change="l-a"]');
   await page.fill('#itemChangeTo', 'HB68-200 · C-H');
   await page.fill('#itemChangeReason', 'ส่งผิดรุ่น');
   await page.click('#itemChangeSave');
   await holdConfirm(page, /เปลี่ยนสินค้า 13 ชิ้น จาก UFO-200.*เป็น HB68-200/);
   await page.waitForSelector('#itemChangeSave.busy[aria-busy="true"]');
   await page.waitForFunction(() => !document.querySelector('#itemChangeSave').classList.contains('busy'));
   await page.evaluate(() => { const b = document.getElementById('pendingBadge'); b.textContent = '(1)'; });
   await page.evaluate(() => { document.getElementById('pendingBadge').textContent = '(2)'; });
   await page.waitForSelector('#pendingBadge.bump');
   await page.evaluate(() => { const b = document.getElementById('pendingBadge'); b.classList.remove('bump'); b.textContent = '(1)'; });
   await page.waitForTimeout(50);
   assert.equal(await page.locator('#pendingBadge.bump').count(), 0, 'no bump when the number goes down');
   assert.equal(await page.locator('.ptr').count(), 0, 'no pull-to-refresh in a browser tab');
   // ↻ busy: only the arrow turns, the button itself stays still
   const spin = await page.evaluate(() => { const b = document.getElementById('refreshBtn'); b.classList.add('busy');
     const r = { btn: getComputedStyle(b).animationName, icon: getComputedStyle(b.querySelector('.refresh-icon')).animationName, color: getComputedStyle(b).color };
     b.classList.remove('busy'); return r; });
   assert.equal(spin.btn, 'none', 'button box does not rotate');
   assert.equal(spin.icon, 'refresh-spin');
   assert.notEqual(spin.color, 'rgba(0, 0, 0, 0)', 'arrow stays visible');
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // pull to refresh in the installed app
   const {page,errors} = await open(browser, 'owner', {standalone:true});
   assert.equal(await page.locator('.ptr').count(), 1);
   const cdp = await page.context().newCDPSession(page);
   const before = await page.evaluate(() => testFrom.filter(n => n === 'items').length);
   const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x: 200, y}]});
   await touch('touchStart', 150); for (let y = 160; y <= 330; y += 20) await touch('touchMove', y); await touch('touchEnd');
   await page.waitForFunction(() => /รีเฟรชข้อมูลแล้ว/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ')));
   assert.ok(await page.evaluate(() => testFrom.filter(n => n === 'items').length) > before, 'pull reloaded data');
   // a short pull does nothing
   const mid = await page.evaluate(() => testFrom.filter(n => n === 'items').length);
   await touch('touchStart', 150); await touch('touchMove', 190); await touch('touchEnd');
   await page.waitForTimeout(500);
   assert.equal(await page.evaluate(() => testFrom.filter(n => n === 'items').length), mid);
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // phones: dialogs and pages never scroll sideways
   const {page,errors} = await open(browser, 'owner');
   for (const w of [320, 375, 390]) {
    await page.setViewportSize({width:w,height:800});
    await page.click('#outBtn'); await page.waitForSelector('#dEntry[open]');
    const r = await page.evaluate(() => { const b = document.querySelector('#dEntry .dlg-body'); const right = b.getBoundingClientRect().right;
      return { sw: b.scrollWidth, cw: b.clientWidth, ox: getComputedStyle(b).overflowX, wide: [...b.querySelectorAll('input,select,textarea,button')].filter(e => e.getBoundingClientRect().right > right + 1).map(e => e.id || e.className) }; });
    assert.equal(r.ox, 'hidden', 'dialog body cannot scroll sideways');
    assert.ok(r.sw <= r.cw, `dEntry ${w}px: ${r.sw} > ${r.cw}`);
    assert.deepEqual(r.wide, [], `fields wider than the dialog at ${w}px`);
    await page.evaluate(() => document.getElementById('dEntry').close());
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowX), 'hidden');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `page wider than ${w}px`);
   }
   assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#eDate')).appearance), 'none', 'iOS date input cannot force its own width');
   // the dialog scrolls inside; the page behind is frozen and comes back to the same place
   await page.setViewportSize({width:390,height:560});
   await page.evaluate(() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 400); });
   await page.click('#outBtn').catch(async () => { await page.evaluate(() => document.getElementById('outBtn').click()); });
   await page.waitForSelector('#dEntry[open]');
   await page.evaluate(() => { document.getElementById('eMore').open = true; });
   assert.equal(await page.evaluate(() => document.documentElement.classList.contains('scroll-locked')), true, 'page locked while dialog open');
   const body = await page.evaluate(() => { const b = document.querySelector('#dEntry .dlg-body'); return { sh: b.scrollHeight, ch: b.clientHeight, oy: getComputedStyle(b).overflowY, ob: getComputedStyle(b).overscrollBehaviorY }; });
   assert.ok(body.sh > body.ch, 'dialog content taller than the dialog in this test');
   assert.equal(body.oy, 'auto'); assert.equal(body.ob, 'contain');
   const box = await page.locator('#dEntry .dlg-body').boundingBox();
   await page.mouse.move(box.x + 20, box.y + box.height / 2); await page.mouse.wheel(0, 400); await page.waitForTimeout(200);
   assert.ok(await page.evaluate(() => document.querySelector('#dEntry .dlg-body').scrollTop) > 0, 'dialog content scrolls');
   await page.evaluate(() => document.getElementById('dEntry').close());
   await page.waitForFunction(() => !document.documentElement.classList.contains('scroll-locked'));
   assert.equal(await page.evaluate(() => Math.round(window.scrollY)), 400, 'page back where it was');
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // customer name: suggestions under the field while typing
   const {page,errors} = await open(browser, 'owner');
   await page.click('#outBtn'); await page.waitForSelector('#dEntry[open]');
   await page.evaluate(() => { document.getElementById('eMore').open = true;
     document.getElementById('custList').innerHTML = ['Pinewood Trading Co.,Ltd.','Triplex Lamp Supply Co.,Ltd.','Shop Pine','ABC HOME CENTER Co.,LTD.'].map(v => `<option value="${v}">`).join(''); });
   await page.click('#eCust');
   assert.equal(await page.getAttribute('#eCust', 'list'), null, 'native datalist switched off');
   await page.keyboard.type('pine');
   await page.waitForSelector('#eCust + .suggest:not([hidden]) li');
   assert.deepEqual(await page.$$eval('#eCust + .suggest li', l => l.map(x => x.textContent)), ['Pinewood Trading Co.,Ltd.', 'Shop Pine']);
   await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
   assert.equal(await page.inputValue('#eCust'), 'Shop Pine');
   assert.equal(await page.locator('#eCust + .suggest').isHidden(), true);
   await page.fill('#eCust', ''); await page.keyboard.type('trip');
   await page.waitForSelector('#eCust + .suggest:not([hidden]) li');
   const fits = await page.evaluate(() => { const b = document.querySelector('#eCust + .suggest').getBoundingClientRect(), i = document.getElementById('eCust').getBoundingClientRect(); return Math.abs(b.left - i.left) < 2 && Math.abs(b.width - i.width) < 2; });
   assert.ok(fits, 'list lines up with the field');
   await page.locator('#eCust + .suggest li').first().dispatchEvent('pointerdown');
   assert.equal(await page.inputValue('#eCust'), 'Triplex Lamp Supply Co.,Ltd.');
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // iPhone zooms in on fields under 16px and the page then slides sideways: every field is 16px on touch screens
   const {page,errors} = await open(browser, 'owner');
   assert.equal(await page.evaluate(() => matchMedia('(hover:none) and (pointer:coarse)').matches), true, 'test runs as a touch screen');
   const small = async () => page.evaluate(() => [...document.querySelectorAll('input,select,textarea')]
     .filter(e => !['checkbox','radio','hidden','file','range'].includes(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.className));
   assert.deepEqual(await small(), [], 'main page');
   await page.click('#outBtn'); await page.waitForSelector('#dEntry[open]');
   assert.deepEqual(await small(), [], 'stock-out dialog');
   assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowX), 'hidden');
   assert.deepEqual(errors, []);
   await page.close();
  }
  { // เบิก/รับเข้า bar: hidden while typing on a touch screen, back after; follows the visual viewport (iOS keyboard bug)
   const {page,errors} = await open(browser, 'owner');
   const barVisible = () => page.evaluate(() => getComputedStyle(document.getElementById('actions')).visibility);
   assert.equal(await barVisible(), 'visible');
   await page.tap('#q'); await page.keyboard.type('Bulb');
   assert.equal(await page.evaluate(() => document.documentElement.classList.contains('typing')), true);
   assert.equal(await barVisible(), 'hidden', 'bar hidden while the keyboard is up');
   await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(150);
   assert.equal(await barVisible(), 'hidden', 'still hidden while the keyboard closes (no flash in the wrong place)');
   await page.waitForTimeout(400);
   assert.equal(await barVisible(), 'visible', 'bar back after typing');
   { // scrolling never changes the bar position (no flicker)
     const writes = await page.evaluate(async () => {
       let n = 0; const html = document.documentElement, orig = html.style.setProperty.bind(html.style);
       html.style.setProperty = (k, v, p) => { if (k === '--vv-shift') n++; return orig(k, v, p); };
       for (let y = 0; y < 600; y += 40) { window.scrollTo(0, y); window.dispatchEvent(new Event('scroll')); await new Promise(r => requestAnimationFrame(r)); }
       await new Promise(r => setTimeout(r, 400));
       html.style.setProperty = orig; return n;
     });
     assert.equal(writes, 0, 'no position writes while scrolling');
   }
   // a stale layout viewport (what iOS leaves after the keyboard) moves the bar to the visible bottom
   const shifted = await page.evaluate(() => {
     const real = window.visualViewport; Object.defineProperty(window, 'visualViewport', { configurable: true, value: { offsetTop: 0, height: window.innerHeight + 240, addEventListener() {} } });
     const s = SWEEO_UX.fixedBarShift(window.innerHeight, window.visualViewport);
     Object.defineProperty(window, 'visualViewport', { configurable: true, value: real });
     return s;
   });
   assert.equal(shifted, 240);
   await page.evaluate(() => document.documentElement.style.setProperty('--vv-shift', '240px'));
   const box = await page.locator('#actions').boundingBox();
   assert.ok(box.y + box.height >= 844 + 239, `bar moved down with the shift (${box.y + box.height})`);
   assert.deepEqual(errors, []);
   await page.close();
  }
  console.log('micro-ux browser regression: PASS');
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
