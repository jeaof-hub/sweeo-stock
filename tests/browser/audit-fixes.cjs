/* Browser regression for the full-app audit of 23 Dec 2026. Supabase is simulated with fake shops and items; nothing real changes.
 * Run: python3 -m http.server 8765 & node tests/browser/audit-fixes.cjs [part of a check name]
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const day = '2026-12-17', at = '2026-12-17T05:00:00Z';
const db = {
 items: [
  {id:'i-u',active:true,code:'C-U',model:'UFO-200',spec:'UFO',type:'High Bay',dept:'Retail',opening:72},
  {id:'i-h',active:true,code:'C-H',model:'HB68-200',spec:'HB68',type:'High Bay',dept:'Project',opening:20}],
 movements: [
  {id:'m1',item_id:'i-u',code:'C-U',model:'UFO-200',date:day,kind:'out',qty:1,customer:'Shop Q',doc_no:'"',dept:'Retail',sale:'Sale Z',note:'note-z',source:'sheet',created_at:at},
  {id:'m2',item_id:'i-u',code:'C-U',model:'UFO-200',date:day,kind:'out',qty:2,customer:'Shop R',doc_no:'"',dept:'Retail',source:'sheet',created_at:at},
  {id:'m3',item_id:'i-h',code:'C-H',model:'HB68-200',date:day,kind:'out',qty:3,customer:'Shop  R',doc_no:'"',dept:'Retail',source:'sheet',created_at:at}],
 dispatch_requests: [
  {id:'req-a',status:'approved',requester_id:'u-owner',requester_role:'owner',document_date:day,delivery_date:day,delivery_note_no:'TD-20261217-00900',customer:'Shop Q',created_at:at},
  {id:'req-w',status:'pending',requester_id:'u-admin',requester_role:'admin',document_date:day,delivery_date:day,delivery_note_no:'TD-20261217-00901',customer:'Shop Q',created_at:at},
  {id:'req-new',status:'approved',requester_id:'u-owner',requester_role:'owner',document_date:day,delivery_date:day,delivery_note_no:'TD-20261217-00902',customer:'Shop Q',created_at:at},
  {id:'req-m',status:'approved',requester_id:'u-admin',requester_role:'admin',document_date:day,delivery_date:day,delivery_note_no:'TD-20261217-00903',customer:'Shop Q',created_at:at}],
 dispatch_request_lines: [
  {id:'l-inv',request_id:'req-a',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:5,approved_qty:5,purpose:'sale',movement_id:'x1',invoice_id:'inv-1'},
  {id:'l-r1',request_id:'req-a',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:4,approved_qty:4,purpose:'sale',movement_id:'x2'},
  {id:'l-r2',request_id:'req-a',item_id:'i-gone',code:'C-G',model:'OLD-LAMP-9',requested_qty:4,approved_qty:4,purpose:'sale',movement_id:'x3'},
  {id:'l-w',request_id:'req-w',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:9,approved_qty:null,purpose:'sale'},
  {id:'l-n',request_id:'req-new',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:2,approved_qty:2,purpose:'sale',movement_id:'x4'},
  {id:'l-m1',request_id:'req-m',item_id:'i-u',code:'C-U',model:'UFO-200',requested_qty:2,approved_qty:2,purpose:'sale',movement_id:'x5'},
  {id:'l-m2',request_id:'req-m',item_id:'i-h',code:'C-H',model:'HB68-200',requested_qty:1,approved_qty:1,purpose:'sale',movement_id:'x6',voided_at:at,void_reason:'typed twice',voided_by:'u-owner'}],
 dispatch_returns: [], invoices: [{id:'inv-1',inv_no:'IV-FAKE-1',inv_date:day,customer:'Shop Q',status:'active'}],
 stock_audit: [{id:2,occurred_at:at,entity:'items',entity_id:'i-u',action:'update',before_data:{model:'A'},after_data:{model:'B'}},{id:1,occurred_at:at,entity:'items',entity_id:'i-h',action:'update',before_data:{},after_data:{model:'C'}}],
};
const mock = (role, opts) => `window.testRpc=[];window.supabase={createClient(){
 const T=window.testTables=${JSON.stringify(db)}, roleErrors={left:${opts.roleErrors || 0}};
 let authCb=null, returns=0;
 function query(data,error=null){const q={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(data)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt','in','gte','lte','neq'])q[k]=()=>q;return q;}
 return {
  rpc(name,args){window.testRpc.push({name,args});
   if(name==='my_role'){ if(roleErrors.left>0){roleErrors.left--;return query(null,{message:'JWT issued at future'});} return query('${role}'); }
   if(name==='record_dispatch_return'){ returns++; if(returns===2) return query(null,{message:'boom'}); T.dispatch_returns.push({id:'ret-'+returns,line_id:args.p_line_id,movement_id:'mv-ret-'+returns,qty:args.p_qty}); T.movements.push({id:'mv-ret-'+returns,item_id:'i-h',kind:'in',qty:args.p_qty,date:'${day}',created_at:'${at}'}); return query('mv-ret-'+returns); }
   return query(name==='my_username'?'${role}':name==='staff_display_names'?[{user_id:'u-owner',name:'Aof'}]:name==='dashboard_summary'?{invoice_waiting_count:0,pending_approval_count:7}:name==='create_dispatch_request'?'req-new':name==='line_admin_overview'?[{user_id:'u-x',line_linked:true,preferred_language:'th'}]:[]);},
  from(name){const q=query((name==='movements'||T[name])?T[name]||[]:[]);q.not=()=>query([]);q.insert=()=>query([]);return q},
  channel(){const c={on(){return c},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
  auth:{onAuthStateChange(cb){authCb=cb;setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u-${role}',email:'${role}@example.test'}}),0)},
   signOut(o){window.testSignOut=o;if(window.testOffline)return Promise.resolve({error:{message:'Failed to fetch'}});setTimeout(()=>authCb('SIGNED_OUT',null),0);return Promise.resolve({error:null})},
   getSession(){return Promise.resolve({data:{session:{access_token:'t'}},error:null})}}
 };
}};`;
async function open(browser, role, opts = {}) {
 const context = await browser.newContext({viewport:{width:1100,height:800},serviceWorkers:'block'});
 const page = await context.newPage();
 page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
 await page.route('https://fonts.googleapis.com/**', r => r.abort());
 await page.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({body:''}));
 await page.route('**/functions/v1/manage-users', r => { const b = r.request().postDataJSON(); const u = {user_id:'u-x',name:'Test X',email:'x@example.test',username:'testx',role:b.role || 'warehouse',is_active:true};
  return r.fulfill({contentType:'application/json', body: JSON.stringify(b.action === 'list' ? {users:[u]} : {user:u})}); });
 await page.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript', body: mock(role, opts)}));
 await page.goto(base + (opts.query || ''),{waitUntil:'networkidle'});
 if (!opts.noWait) await page.waitForFunction(() => !document.querySelector('#tabDeliveryNotes').hidden);
 return page;
}
const refresh = async page => { await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(300); };
const toastText = page => page.locator('.toast').allInnerTexts().then(a => a.join('|'));
const tap = (page, sel) => page.evaluate(s => document.querySelector(s).click(), sel);

const checks = {
 async 'approve quantity survives a background reload'(b) {
  const page = await open(b, 'owner'); await tap(page, '#tabPending');
  const box = page.locator('.approve-qty'); await box.fill('4'); await refresh(page);
  assert.equal(await box.inputValue(), '4'); assert.equal(await page.evaluate(() => document.activeElement.className), 'approve-qty');
  await page.evaluate(() => document.activeElement.blur()); await refresh(page);
  assert.equal(await page.locator('.approve-qty').inputValue(), '4');
  await page.locator('#pendingList [data-request-action="approve"]').click(); await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => testRpc.find(r => r.name === 'approve_dispatch_request').args.p_lines), [{line_id:'l-w',qty:4}]);
  return page;
 },
 async 'a return that half fails is not recorded twice'(b) {
  const page = await open(b, 'owner'); await tap(page, '#tabDeliveryNotes');
  await tap(page, '[data-return-request="req-a"]');
  await page.fill('[data-return-line="l-r1"]', '1'); await page.fill('[data-return-line="l-r2"]', '2');
  await page.click('#returnSave'); await page.waitForFunction(() => /boom/.test(document.querySelector('#returnMsg').textContent)); await page.waitForTimeout(200);
  assert.equal(await page.inputValue('[data-return-line="l-r2"]'), '2');
  await page.click('#returnSave'); await page.waitForFunction(() => !document.querySelector('#dReturn').open);
  assert.deepEqual(await page.evaluate(() => testRpc.filter(r => r.name === 'record_dispatch_return').map(r => r.args.p_line_id)), ['l-r1','l-r2','l-r2']);
  return page;
 },
 async 'role read is retried'(b) {
  const page = await open(b, 'owner', {roleErrors:2});
  assert.equal(await page.locator('#banner').isHidden(), true); return page;
 },
 async 'role failure is not called no access and ↻ recovers'(b) {
  const page = await open(b, 'owner', {roleErrors:4, noWait:true});
  await page.waitForFunction(() => /โหลดสิทธิ์ผู้ใช้ไม่สำเร็จ/.test(document.querySelector('#banner').textContent), null, {timeout:12000});
  await page.click('#refreshBtn'); await page.waitForFunction(() => !document.querySelector('#tabDeliveryNotes').hidden && document.querySelector('#banner').hidden);
  return page;
 },
 async 'print from the success dialog shows the note on top'(b) {
  const page = await open(b, 'owner'); await tap(page, '#outBtn');
  const line = page.locator('#eLines .line').first();
  await line.locator('.picker input').fill('UFO'); await line.locator('.sugg button[data-i]').first().click(); await line.locator('.qtyin').fill('2');
  await page.click('#eSave'); await page.click('#erConfirm'); await page.waitForSelector('#dDispatchSuccess[open]');
  assert.equal(await page.evaluate(() => document.querySelector('#dEntry').open), false);
  await page.click('#dispatchSuccessPrint'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => !!document.elementFromPoint(550, 400)?.closest('#deliveryNoteOverlay')), true);
  return page;
 },
 async 'leaving the review returns to the filled form; a tap outside keeps it'(b) {
  const page = await open(b, 'owner'); await tap(page, '#outBtn');
  const line = page.locator('#eLines .line').first();
  await line.locator('.picker input').fill('UFO'); await line.locator('.picker input').press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('#dEntry').open), true, 'Esc closes only the suggestions');
  await line.locator('.picker input').fill('UFO-'); await line.locator('.sugg button[data-i]').first().click(); await line.locator('.qtyin').fill('2');
  for (const leave of [() => page.keyboard.press('Escape'), () => page.mouse.click(4, 400), () => page.click('#erBack')]) {
   await page.click('#eSave'); await page.waitForSelector('#dEntryReview[open]'); await leave(); await page.waitForSelector('#dEntry[open]');
   assert.equal(await line.locator('.qtyin').inputValue(), '2');
  }
  await page.mouse.click(4, 400); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.querySelector('#dEntry').open), true);
  await page.click('#dEntry [data-close]'); await tap(page, '#outBtn'); await page.mouse.click(4, 400); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.querySelector('#dEntry').open), false, 'an untouched form still closes');
  return page;
 },
 async 'history does not mix customers that share a document number'(b) {
  const page = await open(b, 'owner'); await tap(page, '#tabLog');
  const cards = await page.locator('.log-card').allInnerTexts(); assert.equal(cards.length, 2, cards.join('\n---\n'));
  await page.locator('#log .row', {hasText:'UFO-200'}).filter({hasText:'1'}).first().click();
  assert.match(await page.locator('#iBody').innerText(), /note-z[\s\S]*Google Sheet/); return page;
 },
 async 'line on an INV explains itself before asking anything'(b) {
  const page = await open(b, 'owner'); let prompts = 0; page.on('dialog', d => { prompts++; d.dismiss(); });
  await tap(page, '#tabDeliveryNotes');
  await tap(page, '[data-qty-edit="l-inv"]'); assert.match(await toastText(page), /IV-FAKE-1/); assert.equal(prompts, 0);
  await tap(page, '[data-void-line="l-inv"]'); assert.equal(await page.evaluate(() => document.querySelector('#dVoidLine').open), false);
  assert.match(await page.locator('[data-request="req-a"]').innerText(), /OLD-LAMP-9/); return page;
 },
 async 'deleted line is marked in my requests, badges agree'(b) {
  const page = await open(b, 'admin'); await tap(page, '#tabMine');
  assert.match(await page.locator('#mineList .line-row.voided').innerText(), /ลบแล้ว: typed twice/);
  const owner = await open(b, 'owner'), before = await owner.locator('#invoiceBadge').innerText(); await tap(owner, '#tabInvoices');
  assert.equal(await owner.locator('#invoiceBadge').innerText(), before);
  await tap(owner, '#tabDashboard'); assert.match(await owner.locator('[data-dashboard-action="pending"] b').innerText(), /^1$/);
  assert.deepEqual(owner.errors, []); return page;
 },
 async 'change log keeps an opened entry open'(b) {
  const page = await open(b, 'owner'); await tap(page, '#changesMenuBtn');
  await page.locator('#changesList summary').first().click(); await refresh(page);
  assert.equal(await page.locator('#changesList details[open]').count(), 1); return page;
 },
 async 'saving a user keeps the LINE status'(b) {
  const page = await open(b, 'owner'); await tap(page, '#manageUsersBtn');
  await page.waitForSelector('.user-line-status.linked'); await page.click('[data-save-user]'); await page.waitForFunction(() => /บันทึกสิทธิ์แล้ว/.test(document.body.textContent));
  assert.equal(await page.locator('.user-line-status.linked').count(), 1); return page;
 },
 async 'sign-out is this device only, reports failure, and leaves nothing behind'(b) {
  const page = await open(b, 'owner'); await tap(page, '#tabDeliveryNotes'); await page.waitForSelector('#deliveryNoteList .request-card');
  await page.evaluate(() => { window.testOffline = true; }); await tap(page, '#logoutBtn'); await page.waitForTimeout(100);
  assert.match(await toastText(page), /ออกจากระบบไม่สำเร็จ/); assert.equal(await page.locator('#deliveryNoteList .request-card').count(), 1 + 3);
  await page.evaluate(() => { window.testOffline = false; }); await tap(page, '#logoutBtn'); await page.waitForFunction(() => !document.querySelector('#loginBtn').hidden);
  assert.deepEqual(await page.evaluate(() => testSignOut), {scope:'local'});
  assert.equal(await page.evaluate(() => /Shop Q|IV-FAKE/.test(document.body.textContent)), false); return page;
 },
 async 'LINE links open the right place once'(b) {
  const page = await open(b, 'owner', {query:'?tab=deliveries&request=req-m'});
  await page.waitForSelector('#deliveryNoteList .deep-link-highlight[data-request="req-m"]'); assert.equal(new URL(page.url()).search, '');
  const p2 = await open(b, 'owner', {query:'?tab=pending&request=req-w'}); await p2.waitForSelector('#pendingList .deep-link-highlight');
  const p3 = await open(b, 'owner', {query:'?tab=pending&request=req-m'}); await p3.waitForSelector('#deliveryNoteList .deep-link-highlight'); assert.match(await toastText(p3), /ดำเนินการไปแล้ว/);
  return page;
 },
 async 'INV needs a date; counts need whole numbers'(b) {
  const page = await open(b, 'owner'); await tap(page, '#tabInvoices'); await tap(page, '[data-new-invoice-request]');
  await page.fill('#invNo', 'IV-FAKE-2'); await page.fill('#invDate', ''); await page.locator('#invoicePicker input').first().check(); await page.click('#invSave');
  assert.match(await page.locator('#invMsg').innerText(), /เลขที่และวันที่/); assert.equal(await page.evaluate(() => testRpc.some(r => r.name === 'create_invoice')), false);
  await page.click('#dInvoice [data-close]'); await tap(page, '#tabStock'); await page.locator('#list .item').first().click(); await page.click('[data-act="count"]');
  await page.fill('#cQty', '3.5'); await page.click('#cSave'); assert.match(await page.locator('#cMsg').innerText(), /จำนวนเต็ม/); return page;
 },
};
(async () => {
 const browser = await chromium.launch({headless:true, executablePath: chrome}); let failed = 0;
 for (const [name, run] of Object.entries(checks)) {
  if (process.argv[2] && !name.includes(process.argv[2])) continue;
  try { const page = await run(browser); assert.deepEqual(page.errors, []); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ' :: ' + String(e.message).slice(0, 400).replace(/\n/g, ' ')); }
  for (const c of browser.contexts()) await c.close();
 }
 await browser.close();
 console.log(failed ? `audit-fixes browser regression: ${failed} FAILED` : 'audit-fixes browser regression: PASS'); process.exit(failed ? 1 : 0);
})();
