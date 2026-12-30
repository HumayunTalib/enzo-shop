/* Checks every link, then runs a full reservation in Chrome. Nothing is sent. Run `npm run build` first.
   Optional: node scripts/test.js <folder> also saves screenshots there. */
require('./serve.js');
const { chromium } = require('playwright-core'), fs = require('fs'), path = require('path'), assert = require('assert');
const base = 'http://127.0.0.1:4173', shots = process.argv[2];
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.route(u => !u.href.startsWith(base), r => r.abort());
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    // Failed requests are caught by status. Without the shop server (API not set), /api/* answers 404
    // and the shop falls back to /products.json: that is expected.
    p.on('response', r => { if (r.status() >= 400 && !(!process.env.API && r.url().includes('/api/'))) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
    p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text() + ' @ ' + p.url()); });

    const todo = ['/'], seen = new Set(todo), broken = [];
    while (todo.length) {
      const u = todo.pop(), r = await p.goto(base + u);
      if (r.status() !== 200) broken.push(u);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) broken.push(`${u} scrolls sideways by ${wide}px`);
      for (const h of await p.$$eval('a[href^="/"],img[src^="/"],video[src^="/"],track[src^="/"]', l => l.map(a => a.getAttribute('href') || a.getAttribute('src')))) {
        if (seen.has(h)) continue; seen.add(h);
        // account pages sign in and redirect in the browser; check they exist here, test-accounts-e2e.js runs them
        if (h.endsWith('/') && !h.startsWith('/account/')) todo.push(h); else if ((await ctx.request.get(base + h.split('?')[0])).status() !== 200) broken.push(h);
      }
    }
    assert.deepStrictEqual(broken, []);
    console.log(`links ok (${seen.size})`);

    await p.goto(base + '/products/moses-teal/');
    await p.click('[data-add]'); await p.waitForSelector('#bag .line'); 
    if (shots) await p.screenshot({ path: path.join(shots, 'drawer-390.png') });
    await p.click('[data-bag-go]'); await p.waitForSelector('#reserve:not([hidden])');
    await p.click('#reserve button[type=submit]'); assert.match(await p.textContent('.err[role=alert]'), /name/);
    await p.fill('[name=name]', 'Test Buyer'); await p.fill('[name=phone]', '03001234567'); await p.fill('[name=city]', 'Lahore');
    if (shots) await p.screenshot({ path: path.join(shots, 'bag-390.png'), fullPage: true });
    await p.click('#reserve button[type=submit]'); await p.waitForSelector('#wa-send');
    const msg = decodeURIComponent(await p.getAttribute('#wa-send', 'href'));
    for (const s of ['wa.me/923126418414', 'MOSES-001', 'Test Buyer', 'Lahore', 'Reference: ENZO-']) assert(msg.includes(s), 'message is missing ' + s);
    await p.bringToFront();
    if (shots) await p.screenshot({ path: path.join(shots, 'done-390.png'), fullPage: true });
    console.log('reservation ok');

    // Home page: rows are filled, a swatch names and keeps its colour, and the button opens the quick view on that colour.
    await p.goto(base + '/');
    for (const n of await p.$$eval('.coll .row', l => l.map(r => [...r.children].filter(c => c.offsetParent).length))) assert(n >= 3, 'a home page row has only ' + n + ' cards');
    const card = p.locator('.card[data-card]').first(), sw = card.locator('[data-sw]').nth(1), name = await sw.getAttribute('data-name');
    await sw.click(); assert.strictEqual(await card.locator('[data-sw-name]').textContent(), name);
    await card.locator('[data-qv]').click(); await p.waitForSelector('#qv[open]');
    assert((await p.textContent('#qv .sw-l')).includes(name)); await p.click('[data-qv-add=""]'); await p.waitForSelector('#bag .line');
    assert(!/twira/i.test(await p.content())); console.log('home cards and quick view ok');

    // A piece that sells while it is in someone's bag must drop out.
    await p.route('**/products.json', async r => { const j = await (await r.fetch()).json(); j.find(x => x.slug === 'moses-navy').status = 'sold'; r.fulfill({ json: j }); });
    await p.evaluate(() => localStorage.setItem('enzo_bag', '["moses-navy"]'));
    await p.goto(base + '/bag/'); await p.waitForSelector('[data-bag] .err');
    assert(await p.isHidden('#reserve')); console.log('sold piece removed ok');

    await ctx.close();
    if (shots) for (const [w, h] of [[390, 844], [1440, 900]]) {
      const q = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
      for (const [n, u] of [['home', '/'], ['collection', '/collections/pv-blend/'], ['product', '/products/ayrish-navy/']]) {
        await q.goto(base + u, { waitUntil: 'networkidle' });
        await q.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, 0); });
        await q.screenshot({ path: path.join(shots, `${n}-${w}.png`), fullPage: true });
      }
      await q.context().close();
    }
    assert.deepStrictEqual(errors, []); console.log('no page errors');
  } finally { await browser.close(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
