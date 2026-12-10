/* Bespoke from a product page, in a browser, with sign-in stubbed (no Firebase emulator needed):
     npm run build && node scripts/serve.js   (in another terminal)
     node scripts/test-bespoke-from-product.mjs
   Checks: choosing Designer on a product page opens the bespoke order at Measurements with the fabric and package
   already chosen; a signed-out customer is sent to sign in and lands back in the same order. */
import { chromium } from 'playwright-core';
const BASE='http://127.0.0.1:4173';
const fake = `
export const auth = {}; const U = { email:'t@example.com', emailVerified:true, providerData:[{providerId:'password'}] };
export const ready = Promise.resolve(window.__signedOut ? null : U); export const user = () => U; export const onUser = () => {};
export const words = e => e && e.message || 'x'; export const logout = async () => {};
const F = [{ slug:'moses-navy', code:'MOSES-002', title:'Moses Navy', article:'Moses', colour:'Navy', colour_hex:'#1F2F63', grade:'', price:3969, max:3, image:'/images/products/moses-navy/1-800.webp' },{ slug:'moses-teal', code:'MOSES-001', title:'Moses Teal', article:'Moses', colour:'Teal', colour_hex:'#1F6F73', grade:'', price:3969, max:2, image:'' }];
const CAT = { enabled:true, standard_price:2500, designer_price:3200, standard_includes:['Stitched to your measurements'], designer_includes:['Choice of collar and cuff'], max_suits:10, designs:[{id:1,kind:'collar',name:'Band',description:'Band collar'},{id:2,kind:'sleeve',name:'Cuff',description:'Square cuff'}], fabrics:F };
export async function api(p, o={}) {
  if (p==='/me') return { exists:true, account:{ name:'Hamza Test', customer_no:'ENZO-000009', created_at:'2026-12-11 10:00:00' } };
  if (p==='/bespoke/catalogue') return CAT;
  if (p==='/profiles') return [{ id:7, name:'Me', complete:true, vals:{}, unit:'in', method:'body', fit:'regular', prefs:{}, updated_at:'2026-12-10 10:00:00' }];
  if (p==='/addresses') return [];
  if (p==='/bespoke/orders') return [];
  return {};
}`;
import fs from 'fs'; fs.mkdirSync('shots', { recursive: true });
const b = await chromium.launch(fs.existsSync('/usr/bin/google-chrome') ? { executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] } : { channel: 'chrome' });
const errs=[];
async function run(signedOut){
  const ctx = await b.newContext({ viewport:{ width:1280, height:900 } });
  await ctx.route('**/acct/enzo-auth.js*', r => r.fulfill({ contentType:'text/javascript', body: fake }));
  await ctx.route('**/acct/vendor/**', r => r.fulfill({ contentType:'text/javascript', body: '' }));
  const p = await ctx.newPage(); p.on('pageerror', e=>errs.push(e.message));
  if (signedOut) await p.addInitScript(()=>{ window.__signedOut = true; });
  await p.goto(BASE + '/products/moses-navy/'); await p.click('.mk:has(input[value="designer"])');
  await Promise.all([p.waitForNavigation(), p.click('a[data-go="designer"]')]);
  await p.waitForTimeout(1200);
  const url = p.url();
  const now = await p.evaluate(()=>{ const n=document.querySelector('.wz-steps li.now'); return n ? n.textContent : ''; });
  const from = await p.evaluate(()=>{ const f=document.querySelector('.wz-from'); return f ? f.innerText.replace(/\s+/g,' ') : ''; });
  const ss = await p.evaluate(()=>{ try { return sessionStorage.getItem('enzo-bespoke'); } catch(e){ return 'x'; } });
  if (!signedOut) await p.screenshot({ path:'shots/bespoke-from-product.png' });
  console.log(signedOut ? 'SIGNED OUT' : 'SIGNED IN', '| url', url.replace(BASE,''), '| step', now, '| banner', from, '| intent', ss);
  if (signedOut) {
    // simulate finishing sign-in: the user later lands on /account/ with no hash; the remembered choice must resume
    await p.evaluate(()=>{ window.__signedOut = false; });
    await p.addInitScript(()=>{ window.__signedOut = false; });
    await p.goto(BASE + '/account/'); await p.waitForTimeout(1200);
    console.log('  after sign-in | url', p.url().replace(BASE,''), '| step', await p.evaluate(()=>{ const n=document.querySelector('.wz-steps li.now'); return n ? n.textContent : ''; }));
  }
  await ctx.close();
}
await run(false); await run(true);
console.log('errors:', errs.join(' | ') || 'none'); await b.close();
