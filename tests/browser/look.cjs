/* Browser regression: navigation rail, phone header and account menu fit on every size and language. Fake data only. */
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://127.0.0.1:8765/', chrome = process.env.CHROME_PATH;
const items = Array.from({length:30},(_,i)=>({id:'i'+i,active:true,code:'C-'+i,model:'TEST-'+i,spec:'spec '+i,type:'Other',dept:'Retail',opening:50,sort_order:i}));
const mock = role => `window.supabase={createClient(){const T={items:${JSON.stringify(items)}};function q(d){const x={then(a,b){return Promise.resolve({data:JSON.parse(JSON.stringify(d)),error:null}).then(a,b)}};for(const k of ['select','eq','is','not','order','range','limit','abortSignal','lt'])x[k]=()=>x;return x}
 return {rpc:n=>q(n==='my_role'?'${role}':n==='public_stock'?T.items.map(i=>({...i,balance:50})):n==='dashboard_summary'?{as_of:'2026-01-02',week_start:'2026-01-01',invoice_waiting_count:0}:[]),from:n=>q(T[n]||[]),channel(){const c={on(){return c},subscribe(f){setTimeout(()=>f('SUBSCRIBED'),0);return c}};return c},removeChannel(){},realtime:{setAuth(){}},auth:{onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',${role?`{access_token:'t',user:{id:'u',email:'u@example.test'}}`:'null'}),0)},signOut(){return Promise.resolve({})},getSession(){return Promise.resolve({data:{session:null}})}}}}};`;
(async () => {
 const b = await chromium.launch({headless:true, executablePath:chrome});
 for (const role of ['owner','warehouse','']) for (const [w,h] of [[320,640],[390,844],[844,390],[820,1100],[1100,640],[1440,900]]) {
  const phone = w < 700 || h < 500, c = await b.newContext({viewport:{width:w,height:h},serviceWorkers:'block',hasTouch:phone,isMobile:phone,reducedMotion:'reduce'}), p = await c.newPage(), errors = [], at = `${role||'visitor'} ${w}x${h}`; p.on('pageerror', e => errors.push(e.message));
  await p.route('https://**', r => r.abort()); await p.route('**/supabase.js', r => r.fulfill({contentType:'application/javascript',body:mock(role)})); await p.goto(base,{waitUntil:'load'}); await p.waitForSelector('#list .item');
  for (const lang of ['en','zh-TW','th']) {
   await p.selectOption('#langSwitch', lang); await p.waitForTimeout(120);
   assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at} ${lang}: no sideways scroll`);
   const clash = await p.evaluate(() => { const v = [...document.querySelectorAll('.brand-logo,.who>*')].filter(e => e.offsetParent && e.getBoundingClientRect().width > 0).map(e => [e.id || e.className, e.getBoundingClientRect()]); for (const [n,r] of v) if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) return n + ' outside'; for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) { const a = v[i][1], b = v[j][1]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) return v[i][0] + ' x ' + v[j][0]; } return ''; });
   assert.equal(clash, '', `${at} ${lang}: header controls`);
  }
  if (role) {
   const tabs = await p.$$eval('#tabs .tab', t => t.filter(x => !x.hidden).map(x => x.id));
   for (const id of tabs.filter(x => x !== 'tabWarehouse')) { await p.click('#' + id); await p.waitForTimeout(40);
    assert.ok(await p.evaluate(i => { const t = document.getElementById(i).getBoundingClientRect(), s = document.getElementById('tabs').getBoundingClientRect(); return t.left >= s.left - 1 && t.right <= s.right + 1 && t.top >= s.top - 1 && t.bottom <= s.bottom + 1; }, id), `${at}: ${id} in sight`);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}: ${id} no sideways scroll`); }
   await p.evaluate(() => scrollTo(0, 0)); await p.click('#menuBtn');
   const m = await p.evaluate(() => { const r = document.getElementById('menuPop').getBoundingClientRect(); return [r.left >= 0, r.top >= 0, r.right <= innerWidth, r.bottom <= innerHeight, document.getElementById('meEmail').textContent.length > 15]; }); assert.deepEqual(m, [true,true,true,true,true], `${at}: account menu inside the screen`);
   await p.locator('#logoutBtn').scrollIntoViewIfNeeded(); assert.ok(await p.isVisible('#logoutBtn')); await p.keyboard.press('Escape'); await p.evaluate(() => { document.getElementById('menuPop').hidden = true; });
   if (w === 390) assert.ok(await p.evaluate(() => document.querySelector('header.top').getBoundingClientRect().height < 150 && document.getElementById('actions').getBoundingClientRect().height < 90), 'phone: small header and one row of actions');
   if (w >= 1100) { assert.ok(await p.evaluate(() => { const r = document.querySelector('header.top').getBoundingClientRect(), a = document.getElementById('actions').getBoundingClientRect(); return r.left === 0 && r.bottom === innerHeight && a.left >= r.right; }), `${at}: rail beside the page`);
    await p.emulateMedia({media:'print'}); assert.equal(await p.evaluate(() => getComputedStyle(document.body).paddingLeft), '0px', 'printout is not pushed aside'); }
  }
  assert.deepEqual(errors, []); await c.close();
 }
 await b.close(); console.log('look browser regression: PASS');
})().catch(e => { console.error(e); process.exit(1); });
