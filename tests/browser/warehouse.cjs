/* Browser regression: 3D warehouse plan. Fake items, fake positions, fake quantities only. */
const { chromium } = require('playwright'); const assert = require('node:assert/strict'); const fs = require('node:fs'), path = require('node:path');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/', chrome = process.env.CHROME_PATH, out = process.env.SCREENSHOT_DIR || '/tmp/warehouse'; fs.mkdirSync(out, {recursive:true});
const it = (id,model,opening,extra={}) => ({id,active:true,code:`599130${1000+ +id}T`,model,spec:'spec '+id,type:'Test',dept:'Retail',opening,sort_order:+id,...extra});
const items = [it('1','TEST-A',500),it('2','TEST-B',80),it('3','TEST-GONE',0),it('4','TEST-ZONE',12,{loc:'AA'}),it('5','TEST-NOWHERE',7)];
const id = n => `00000000-0000-4000-8000-00000000000${n}`, sl = (n,x,y,lines,e={}) => ({id:id(n),x,y,w:1,d:1,kind:'pallet',label:'',color:'',lines,updated_at:'2026-01-01T00:00:00+00:00',updated_by:null,...e});
const slots = [sl(1,4,4,[{item:'1',qty:200}]),sl(2,8,4,[{item:'1',qty:200}]),sl(3,12,4,[{item:'2',qty:80}]),sl(4,16,4,[{item:'3',qty:10}]),sl(5,4,12,[],{kind:'zone',label:'AA'}),sl(6,20,22,[],{kind:'room',label:'Office',w:3,d:4}),sl(7,6,24,[],{kind:'room',label:'Working desk',w:2})];
const mock = role => `window.rpcLog=[];window.failNext='';window.supabase={createClient(){const T={items:${JSON.stringify(items)},warehouse_slots:${JSON.stringify(slots)}};let n=0;
 function q(d,error=null){const x={then(a,b){return Promise.resolve({data:error?null:JSON.parse(JSON.stringify(d)),error}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt'])x[k]=()=>x;return x}
 return {rpc:(m,a)=>{if(m==='save_warehouse_slots'){rpcLog.push(JSON.parse(JSON.stringify(a)));if(failNext){const e={message:failNext};failNext='';return q(null,e)}const rows=a.p_slots.map(s=>{const {seen,...r}=s;return {...r,updated_at:'2026-01-02T00:00:'+String(++n).padStart(2,'0')+'+00:00',updated_by:'u'}});const drop=new Set([...rows,...a.p_delete].map(r=>r.id));T.warehouse_slots=T.warehouse_slots.filter(s=>!drop.has(s.id)).concat(rows);return q(rows)}return q(m==='my_role'?'${role}':m==='dashboard_summary'?{}:[])},
 from:t=>q(T[t]||[]),channel(){const c={on(){return c},subscribe(f){setTimeout(()=>f('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',{access_token:'t',user:{id:'u',email:'u@example.test'}}),0)},signOut(){return Promise.resolve({})},getSession(){return Promise.resolve({data:{session:null}})}}}}};`;
const src = fs.readFileSync(path.join(__dirname,'../../warehouse.js'),'utf8') + ';{const m=SWEEO_WAREHOUSE.mount;SWEEO_WAREHOUSE.mount=d=>window.WH=m(d)}';
(async () => {
 const b = await chromium.launch({headless:true, executablePath:chrome, args:['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
 const start = async (role, w, h, opt={}) => {
  const phone = w < 700, c = await b.newContext({viewport:{width:w,height:h},serviceWorkers:'block',hasTouch:phone,isMobile:phone}), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.setDefaultTimeout(60000);
  if (opt.installed) await p.addInitScript(() => Object.defineProperty(navigator,'standalone',{value:true}));
  if (opt.noGl) await p.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await p.route('https://**', r => r.abort()); await p.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript',body:mock(role)})); await p.route('**/warehouse.js*', r => r.fulfill({contentType:'application/javascript',body:src}));
  await p.goto(base,{waitUntil:'load'}); await p.waitForSelector('#list .item'); await p.click('#tabWarehouse'); await p.waitForFunction(() => /พาเลท/.test(document.getElementById('whStat').textContent));
  if (!opt.noGl) await p.waitForFunction(() => document.getElementById('whState').hidden);
  await p.waitForTimeout(700);
  const at = async (x,y) => { await p.locator('#whStage').scrollIntoViewIfNeeded(); await p.evaluate(() => document.getElementById('whStage').scrollIntoView({block:'center'})); await p.waitForTimeout(900); return p.evaluate(([x,y]) => WH.test.project(x,y), [x,y]); };
  const tap = async (x,y) => { const q = await at(x,y); if (phone) await p.touchscreen.tap(q.x,q.y); else await p.mouse.click(q.x,q.y); await p.waitForTimeout(250); };
  const pos = n => p.evaluate(i => { const s = WH.test.slots().find(s => s.id === i); return s ? [s.x,s.y] : null; }, id(n));
  const settle = k => p.waitForFunction(k => rpcLog.length === k, k).then(() => p.waitForTimeout(400));
  return {c,p,errors,tap,at,pos,settle,phone};
 };
 for (const [w,h] of [[1200,900],[390,844]]) {
  const {c,p,errors,tap,at,pos,settle,phone} = await start('owner',w,h);
  assert.match(await p.textContent('#whStat'), /4 พาเลท · ของหมดแล้ว 1/);
  assert.match(await p.textContent('#whUnplacedTitle'), /\(1\)/);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
  await p.screenshot({path:`${out}/view-${w}.png`});
  // view only: a tap shows what stands there, nothing can be changed
  await p.click('[data-view=top]'); await tap(4,4); assert.match(await p.textContent('#whPanel'), /E5.*TEST-A.*250/s); assert.equal(await p.locator('[data-wh=move]').count(), 0);
  await tap(4,12); assert.match(await p.textContent('#whPanel'), /AA.*TEST-ZONE.*12/s);
  await tap(6,24); assert.match(await p.textContent('#whPanel'), /Working desk/, 'the desk can be tapped');
  // full screen from the start, moving along the three axes, drag to move, back to the page
  assert.ok(await p.evaluate(() => { const r = document.getElementById('whStage').getBoundingClientRect(), left = innerWidth >= 1100 ? 244 : 0; return Math.abs(r.left - left) < 1 && r.top === 0 && Math.abs(r.right - innerWidth) < 1 && Math.abs(r.bottom - innerHeight) < 1; }), 'the plan fills the screen');
  const where = () => p.evaluate(() => WH.test.where()), hold = async (d, ms = 350) => { const b = p.locator(`[data-go=${d}]`), q = await b.boundingBox(); await p.mouse.move(q.x + 20, q.y + 20); await p.mouse.down(); await p.waitForTimeout(ms); await p.mouse.up(); await p.waitForTimeout(120); };
  for (const v of ['overview', 'inside']) {
   await p.click(`[data-view=${v}]`); await p.waitForTimeout(1500);
   for (const [d, back] of [['left','right'],['forward','back'],['up','down']]) for (const [k, sign] of [[d, 1],[back, -1]]) {
    const a = await where(); await hold(k); const b = await where(), dx = b.x - a.x, dz = b.z - a.z, s = Math.sin(a.a), co = Math.cos(a.a);
    const along = { left: -(dx * co - dz * s), forward: -(dx * s + dz * co), up: b.y - a.y }[d] * sign; assert.ok(along > .2, `${v} ${k}: ${along}`);
   }
   const a = await where(); await p.waitForTimeout(300); assert.deepEqual(await where(), a, 'stops when the button is let go');
  }
  await hold('forward', 4000); const wall = await where(); assert.ok(Math.abs(wall.x) < 18.6 && Math.abs(wall.z) < 19.9 && wall.y > .5, 'cannot walk out of the building');
  if (!phone) { const a = await where(); await p.focus('#whCanvas'); await p.keyboard.down('d'); await p.waitForTimeout(250); await p.keyboard.up('d'); const b = await where(); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .2, 'keyboard moves'); }
  await p.click('[data-view=overview]'); await p.waitForTimeout(1500); await p.click('#whDrag'); { const a = await where(), m = [w * .6, h * .45]; await p.mouse.move(...m); await p.mouse.down(); await p.mouse.move(m[0] - 60, m[1] - 30, {steps:5}); await p.mouse.up(); await p.waitForTimeout(200); const b = await where(); assert.equal(b.a, a.a); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .5, 'drag moves instead of turning'); } await p.click('#whDrag');
  await p.click('#whFull'); assert.equal(await p.isVisible('#outBtn'), true); await p.click('#whFull'); assert.equal(await p.isVisible('#outBtn'), false);
  await p.click('[data-view=top]'); await p.waitForTimeout(900);
  // the way out is always on the screen, also with a long "last edited" line and with undo showing, in every language (changing language reloads the page, so only the words change here)
  for (const words of [['Edit layout','Exit','Undo'],['編輯平面圖','離開','復原'],['แก้ไขผัง','ออก','ย้อนกลับ']]) for (const undo of [false,true]) {
   const bad = await p.evaluate(([words,u]) => { const ids = ['whEdit','whFull','whUndo'], st = document.getElementById('whStat'), un = document.getElementById('whUndo'), keep = [st.textContent, un.hidden]; ids.forEach((i,k) => { document.getElementById(i).textContent = words[k]; }); st.textContent = '320 พาเลท · ของหมดแล้ว 13 · แก้ล่าสุด 24 ธ.ค. 69 ชื่อพนักงานที่ยาวมาก'; un.hidden = !u;
    const out = ids.filter(i => { const e = document.getElementById(i), r = e.getBoundingClientRect(); return !e.hidden && (r.left < 0 || r.right > innerWidth || document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== e); }); st.textContent = keep[0]; un.hidden = keep[1]; return out; }, [words,undo]); assert.deepEqual(bad, [], `${w}: buttons on the screen`); }
  // search
  await p.fill('#whQuery','TEST-A'); await p.waitForTimeout(400); assert.match(await p.textContent('#whFound'), /500 ชิ้น · E5, I5/); await p.fill('#whQuery','TEST-NOWHERE'); await p.waitForTimeout(400); assert.match(await p.textContent('#whFound'), /ยังไม่มีในผัง/); await p.fill('#whQuery',''); await p.waitForTimeout(400);
  // edit: move, swap, undo
  await p.click('#whEdit'); await tap(4,4); await p.click('[data-wh=move]'); await tap(6,8); await settle(1); assert.deepEqual(await pos(1), [6,8]);
  assert.equal(await p.evaluate(() => rpcLog[0].p_slots[0].seen), '2026-01-01T00:00:00+00:00');
  await p.click('[data-wh=move]'); await tap(8,4); await settle(2); assert.deepEqual([await pos(1), await pos(2)], [[8,4],[6,8]], 'occupied: the two swap');
  await p.click('#whUndo'); await settle(3); assert.deepEqual([await pos(1), await pos(2)], [[6,8],[8,4]]); assert.equal(await p.isHidden('#whUndo'), true);
  // cannot move onto a room
  await tap(6,8); await p.click('[data-wh=move]'); await tap(21,24); assert.equal(await p.evaluate(() => rpcLog.length), 3); await p.click('[data-wh=cancel]');
  // real quantity on one pallet
  await tap(6,8); await p.click('[data-wh=change]'); await p.fill('[data-wh-qty="1"]','501'); await p.click('#whSave'); assert.match(await p.textContent('#whMsg'), /มากกว่ายอดคงเหลือทั้งหมด/);
  await p.screenshot({path:`${out}/edit-${w}.png`}); await p.fill('[data-wh-qty="1"]','120'); await p.click('#whSave'); await settle(4); assert.deepEqual(await p.evaluate(() => WH.test.slots().filter(s => s.lines.some(l => l.item === '1')).map(s => s.lines[0].qty).sort((a,b) => a-b)), [120,380]);
  // add on an empty cell, then remove and undo
  await tap(10,16); await p.click('[data-wh=add]'); await p.fill('#whAdd','TEST-NOWHERE'); await p.click('[data-wh-add="5"]'); await p.click('#whSave'); await settle(5); assert.equal(await p.isHidden('#whUnplacedBox'), true);
  await p.click('[data-wh=remove]'); await settle(6); assert.equal(await p.evaluate(() => WH.test.slots().length), 7); await p.click('#whUndo'); await settle(7); assert.equal(await p.evaluate(() => WH.test.slots().length), 8);
  // someone else changed it first: message, nothing moves
  await p.evaluate(() => { failNext = 'มีคนแก้ผังตรงนี้ก่อนแล้ว กรุณาดูผังล่าสุดแล้วลองใหม่'; }); await tap(12,4); await p.click('[data-wh=move]'); await tap(14,8); await settle(8); assert.deepEqual(await pos(3), [12,4]); assert.match(await p.textContent('body'), /มีคนแก้ผังตรงนี้ก่อนแล้ว/);
  if (!phone) { if (await p.locator('[data-wh=cancel]').count()) await p.click('[data-wh=cancel]'); const a = await at(12,4), z = await p.evaluate(() => WH.test.project(18,10)); await p.mouse.move(a.x,a.y); await p.mouse.down(); await p.mouse.move((a.x+z.x)/2,(a.y+z.y)/2,{steps:4}); await p.mouse.move(z.x,z.y,{steps:4}); await p.mouse.up(); await settle(9); assert.deepEqual(await pos(3), [18,10], 'dragging moves a pallet'); }
  // from the item page to the plan
  if (phone) await p.click('#whFull'); await p.click('#tabStock'); await p.click('.item[data-id="2"]'); await p.click('#iBody [data-act=map]'); assert.equal(await p.isVisible('#viewWarehouse'), true); assert.equal(await p.inputValue('#whQuery'), 'TEST-B');
  assert.deepEqual(errors, []); await c.close();
 }
 // installed app: a finger pulled down on the plan turns the plan and never refreshes the page; the stock page still refreshes
 { const {c,p,errors} = await start('owner',390,844,{installed:true}); const cdp = await c.newCDPSession(p), touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],id) => ({x,y,id}))});
  await p.evaluate(() => { window.pulled = 0; new MutationObserver(() => { if (document.querySelector('.ptr').classList.contains('visible')) window.pulled++; }).observe(document.querySelector('.ptr'),{attributes:true}); });
  const pull = async (x, y) => { await touch('touchStart',[x,y]); for (let i = 1; i <= 10; i++) { await touch('touchMove',[x,y+i*25]); await p.waitForTimeout(16); } await touch('touchEnd'); await p.waitForTimeout(250); };
  const before = await p.evaluate(() => WH.test.where()); await pull(200,300); assert.notDeepEqual(await p.evaluate(() => WH.test.where()), before, 'the finger turns the plan'); await pull(60,30); await pull(120,90);
  await touch('touchStart',[150,300],[250,300]); for (let i = 1; i <= 8; i++) await touch('touchMove',[150,300+i*20],[250,300+i*20]); await touch('touchEnd');
  assert.equal(await p.evaluate(() => pulled), 0, 'full screen: no pull to refresh');
  await p.click('#whFull'); await p.evaluate(() => scrollTo(0,0)); const s = await p.locator('#whStage').boundingBox(); await pull(200, s.y + 40); assert.equal(await p.evaluate(() => pulled), 0, 'small plan: no pull to refresh');
  await p.click('#tabStock'); await p.evaluate(() => scrollTo(0,0)); await pull(200,400); assert.ok(await p.evaluate(() => pulled) > 0, 'stock page: pull to refresh still works'); assert.deepEqual(errors, []); await c.close(); }
 for (const role of ['warehouse','auditor']) { const {c,p,errors} = await start(role,390,844); assert.equal(await p.isHidden('#whEdit'), true, role + ' cannot edit'); assert.deepEqual(errors, []); await c.close(); }
 { const {c,p,errors} = await start('owner',390,844,{noGl:true}); await p.waitForFunction(() => /แสดงภาพ 3D ไม่ได้/.test(document.getElementById('whState').textContent)); await p.fill('#whQuery','TEST-B'); await p.waitForTimeout(400); assert.match(await p.textContent('#whFound'), /M5/, 'search works without 3D'); assert.deepEqual(errors, []); await c.close(); }
 await b.close(); console.log('warehouse browser regression: PASS');
})().catch(e => { console.error(e); process.exit(1); });
