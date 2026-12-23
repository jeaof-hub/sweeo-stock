/* Browser regression: product photos in the stock list, item detail and item picker. Fake stock numbers only. */
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/', chrome = process.env.CHROME_PATH, out = process.env.SCREENSHOT_DIR || '/tmp/photos';
require('node:fs').mkdirSync(out, {recursive:true});
const it = (id,model,spec,type,extra={}) => ({id,active:true,code:'C-'+id,model,spec,type,dept:'Retail',opening:50,sort_order:+id,...extra});
const items = [it('1','LKM-A19C0528','LED Bulb 5W 6500K','LED Bulb'),it('2','LHC-UFO200B-6590','High bay 200W','LED High Bay'),it('3','LOC-HB68-200H-65H00192','High bay 200W','LED High Bay'),it('4','ZZ-NOPHOTO','no photo','Other'),it('5','LFM-T8C181228-G-S','T8 18W single end','LED T8 4ft'),it('6','LHC-TTG01-100-65','','Solar',{avg_month:40,rop:80})];
const mock = role => `window.supabase={createClient(){const T={items:${JSON.stringify(items)}};
 function q(d){const x={then(a,b){return Promise.resolve({data:JSON.parse(JSON.stringify(d)),error:null}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt'])x[k]=()=>x;return x}
 return {rpc:n=>q(n==='my_role'?'${role}':n==='public_stock'?T.items.map(i=>({...i,balance:50})):n==='dashboard_summary'?{}:[]),from:n=>q(T[n]||[]),channel(){const c={on(){return c},subscribe(f){setTimeout(()=>f('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},
 auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',${role ? `{access_token:'t',user:{id:'u',email:'u@example.test'}}` : 'null'}),0)},signOut(){return Promise.resolve({})},getSession(){return Promise.resolve({data:{session:null}})}}}}};`;
(async () => {
 const b = await chromium.launch({headless:true, executablePath: chrome});
 for (const [role, w, h] of [['owner',390,844],['owner',1200,800],['',390,844]]) {
  const c = await b.newContext({viewport:{width:w,height:h},serviceWorkers:'block'}), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.route('https://**', r => r.abort()); await p.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript',body:mock(role)}));
  if (role === '') await p.route('**/bulb-lkm-5w.webp', r => r.abort());
  await p.goto(base,{waitUntil:'load'}); await p.waitForSelector('#list .item'); await p.waitForTimeout(400);
  const photos = p.locator('#list img.product-photo');
  assert.equal(await photos.count(), role ? 5 : 4, 'a photo that cannot load disappears');
  assert.ok(await photos.evaluateAll(a => a.every(i => i.naturalWidth === 480)));
  assert.equal(await p.locator('.item[data-id="4"].has-photo').count(), 0);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const box = await p.locator('.item[data-id="2"]').evaluate(e => { const r = s => e.querySelector(s).getBoundingClientRect(); const i = r('img'), m = document.createRange(); m.selectNodeContents(e.querySelector('.model')); return [i.right, m.getBoundingClientRect().left]; });
  assert.ok(box[0] < box[1], 'photo does not cover the model name');
  await p.screenshot({path:`${out}/list-${role||'visitor'}-${w}.png`});
  await p.click('.item[data-id="3"]'); await p.waitForSelector('#iBody img.in-detail'); await p.waitForTimeout(200); await p.screenshot({path:`${out}/detail-${role||'visitor'}-${w}.png`}); await p.keyboard.press('Escape');
  if (role) { await p.evaluate(() => document.getElementById('outBtn').click()); await p.fill('#eLines .picker input','200'); await p.waitForTimeout(250); assert.equal(await p.locator('.sugg img.in-picker').count(), 2);
   if (w < 640) assert.ok(await p.evaluate(() => { const s = document.querySelector('.sugg').getBoundingClientRect(); return s.width > innerWidth * .75 && s.right <= innerWidth; }), 'suggestions use the phone width'); await p.screenshot({path:`${out}/picker-${w}.png`}); }
  assert.deepEqual(errors, []); await c.close();
 }
 { const c = await b.newContext({viewport:{width:844,height:390},serviceWorkers:'block'}), p = await c.newPage(); await p.route('https://**', r => r.abort()); await p.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript',body:mock('owner')}));
  await p.goto(base,{waitUntil:'load'}); await p.waitForSelector('#list .item'); await p.evaluate(() => scrollTo(0, 600)); assert.ok(await p.evaluate(() => document.querySelector('header.top').getBoundingClientRect().bottom < 0), 'sideways phone: header scrolls away'); await c.close(); }
 await b.close(); console.log('product-images browser regression: PASS');
})().catch(e => { console.error(e); process.exit(1); });
