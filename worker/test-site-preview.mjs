/* Full-page preview of enzolhr.com in the admin: the live page with drafts applied, exactly as Publish applies them.
   enzolhr.com is faked here; the page, the drafts and the published content run through the real Worker.
     node --import ./test-loader.mjs test-site-preview.mjs */
import { call, db, env, worker } from './test-harness.mjs';
import { renderPage, announcementBar } from './src/site-render.js';
import fs from 'node:fs';
for (const f of ['schema.sql', 'migrate-v2.sql']) {   // the shop's own tables (images), as on the live database
  const sql = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const st of sql.split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) { if (/^PRAGMA/i.test(st)) continue; try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw e; } }
}
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };

const HOME = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'">
<title>ENZO | Fabric mill</title><meta name="description" content="Own description">
<meta property="og:title" content="ENZO | Fabric mill"><meta property="og:description" content="Own description">
<link rel="stylesheet" href="output.css"><!--#home-switches--><!--/#home-switches-->
</head><body>
<header><nav class="nav" aria-label="Primary"><!--#menu-->
      <a href="products/">Fabrics</a>
      <a href="about.html">About</a>
    <!--/#menu--></nav><!--#menu-cta--><a href="quote/" class="btn btn-primary header-cta">Request a Quote</a><!--/#menu-cta--></header>
<nav class="mobile-nav"><a href="index.html">Home</a><!--#menu-mobile-->
  <a href="products/">Fabrics</a>
<!--/#menu-mobile--></nav>
<section class="hs" id="qualities" aria-labelledby="q-h"><h2 id="q-h" class="hs-h2">In stock, priced per metre</h2></section>
<section class="hs" id="stock" aria-labelledby="s-h"><h2 id="s-h">Finished &amp; ready</h2></section>
<p class="hx-kicker"><!--#hero-kicker--><span class="hx-dot" aria-hidden="true"></span>Since 1996<!--/#hero-kicker--></p>
<h1><!--#hero-headline--><span class="hx-l">Fabric</span> <span class="hx-l">from Lahore</span><!--/#hero-headline--></h1>
<p><!--#hero-lead-->Own lead.<!--/#hero-lead--></p>
<script src="js/main.js"></script>
<footer><!--#announcement--><!--/#announcement--></footer></body></html>`;
const ABOUT = HOME.replace('<title>ENZO | Fabric mill</title>', '<title>About ENZO</title>');
let siteUp = true, realHome = null;
const _fetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = String(u && u.url || u);
  if (url.startsWith('https://enzolhr.com')) {
    if (!siteUp) return new Response('down', { status: 503 });
    const p = new URL(url).pathname;
    if (p === '/') return new Response(realHome || HOME);
    if (p === '/about.html') return new Response(ABOUT);
    if (p === '/content/site-originals.json') return new Response('{}');
    if (p === '/journal/x.html') return new Response(HOME.replace(/href="(products|about|quote)/g, 'href="../$1'));
    return new Response('not found', { status: 404 });
  }
  if (url.startsWith('https://raw.githubusercontent.com/HumayunTalib/enzo-platform/main/partials/')) {
    if (url.endsWith('header.html')) return new Response('<nav class="nav"><!--#menu-->\n      <a href="{{BASE}}products/">Fabrics</a>\n    <!--/#menu--></nav><!--#menu-cta--><a href="{{BASE}}quote/" class="btn btn-primary header-cta">Request a Quote</a><!--/#menu-cta-->');
    if (url.endsWith('mobile-nav.html')) return new Response('<nav><!--#menu-mobile-->\n  <a href="{{BASE}}products/">Fabrics</a>\n<!--/#menu-mobile--></nav>');
  }
  return _fetch(u, o);
};
const preview = async (q, cookie) => {
  const r = await worker.fetch(new Request('https://shop.enzolhr.com/secure-admin-portal/print/site-preview' + q, { headers: cookie ? { cookie } : {} }), env);
  return { status: r.status, h: r.headers, t: await r.text() };
};

let r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
const owner = r.cookie;

console.log('\nWho may open it');
let p = await preview('?path=/');
ok(p.status === 401, 'not signed in: refused', p.status);
r = await call('POST', '/users', { username: 'cashier1', name: 'Cashier', role: 'cashier', password: 'cashier-pass-12345' }, owner);
const cashier = (await call('POST', '/login', { username: 'cashier1', password: 'cashier-pass-12345' })).cookie;
p = await preview('?path=/', cashier);
ok(p.status === 403, 'a cashier cannot open it', p.status);

console.log('\nNo drafts: the page as it is');
p = await preview('?path=/', owner);
ok(p.status === 200, 'owner opens the home page preview', p.t.slice(0, 200));
ok(p.t.includes('Since 1996') && p.t.includes('Own lead.'), 'shows the page’s own text');
ok(p.t.includes('no drafts on this page'), 'says there are no drafts');
ok(!/http-equiv="Content-Security-Policy"/i.test(p.t), 'page’s own security rule taken out (the preview’s replaces it)');
ok(p.t.includes('<base href="https://enzolhr.com/" target="_blank">'), 'files and links point at enzolhr.com, links open a new tab');
const csp = p.h.get('content-security-policy') || '';
ok(/script-src 'none'/.test(csp) && /sandbox/.test(csp) && /form-action 'none'/.test(csp), 'no scripts, no forms, sandboxed', csp);
ok(/frame-ancestors 'self'/.test(csp) && p.h.get('x-frame-options') === 'SAMEORIGIN', 'only the admin can show it in a frame');
ok(p.h.get('cache-control') === 'no-store', 'never cached');

console.log('\nDrafts show only in the preview');
await call('PUT', '/site/draft', { key: 'hero', body: { kicker: 'New season', headline: 'PV suiting\nin stock', lead: 'From 25 December & <b>more</b>' } }, owner);
await call('PUT', '/site/draft', { key: 'announcement', body: { text: 'Open on Sunday', link: '/quote/', link_text: 'Ask' } }, owner);
p = await preview('?path=/', owner);
ok(p.t.includes('<span class="hx-dot" aria-hidden="true"></span>New season'), 'draft kicker shown');
ok(p.t.includes('<span class="hx-l">PV suiting</span> <span class="hx-l">in stock</span>'), 'draft headline, one span per line');
ok(p.t.includes('From 25 December &amp; &lt;b&gt;more&lt;/b&gt;') && !p.t.includes('<b>more</b>'), 'typed text is shown as text, never as page code');
ok(p.t.includes('Open on Sunday') && p.t.includes('href="/quote/"'), 'draft announcement bar shown');
ok(p.t.includes('Preview with your drafts'), 'says it shows drafts');
p = await preview('?path=/&mode=live', owner);
ok(p.t.includes('Since 1996') && !p.t.includes('Open on Sunday'), 'live view leaves drafts out');
r = await call('GET', '/../../api/site-content');
ok(Object.keys(r.d.blocks || {}).length === 0, 'drafts still not in the feed enzolhr.com builds from');

console.log('\nPublished content and page titles');
await call('POST', '/site/publish', { key: 'announcement', body: { text: 'Open on Sunday', link: '/quote/', link_text: 'Ask' } }, owner);
await call('PUT', '/site/draft', { key: 'meta:/about.html', body: { title: 'About ENZO, since 1996', description: '' } }, owner);
p = await preview('?path=/about.html&mode=live', owner);
ok(p.t.includes('Open on Sunday') && p.t.includes('<title>About ENZO</title>'), 'live: published bar shown, title draft left out');
p = await preview('?path=/about.html', owner);
ok(p.t.includes('<title>About ENZO, since 1996</title>') && p.t.includes('<meta property="og:title" content="About ENZO, since 1996">'), 'draft title applied to title and its share tags');
ok(p.t.includes('content="Own description"'), 'empty description keeps the page’s own');
ok(p.t.includes('<base href="https://enzolhr.com/about.html"'), 'relative files resolve from that page');

console.log('\nBad input and a site that does not answer');
p = await preview('?path=' + encodeURIComponent('https://evil.example/'), owner);
ok(p.status === 400, 'only paths on enzolhr.com', p.status);
p = await preview('?path=' + encodeURIComponent('/../secret'), owner);
ok(p.status === 400, 'no climbing out of the site', p.status);
siteUp = false;
p = await preview('?path=/', owner);
ok(p.status === 502, 'enzolhr.com down: says so, shows nothing stale', p.status);
siteUp = true;

console.log('\nMenu and home page sections');
r = await call('GET', '/site/page?path=/', undefined, owner);
ok(JSON.stringify(r.d.menu) === JSON.stringify([{ label: 'Fabrics', link: '/products/', hidden: false }, { label: 'About', link: '/about.html', hidden: false }]), 'today’s menu read from the page, links made whole', r.d.menu);
ok(r.d.cta && r.d.cta.text === 'Request a Quote' && r.d.cta.link === '/quote/', 'today’s header button', r.d.cta);
ok(r.d.sections && r.d.sections[0].title === 'In stock, priced per metre' && r.d.sections.find(x => x.id === 'stock').title === 'Finished & ready', 'home sections with their headings', r.d.sections);
const bad = async (body, n) => { const x = await call('PUT', '/site/draft', { key: 'menu', body }, owner); ok(x.status === 400, n, x.d); };
await bad({ items: [{ label: 'X', link: 'javascript:alert(1)' }], cta_off: true }, 'menu: unsafe link refused');
await bad({ items: [{ label: 'X', link: '/a/', hidden: true }], cta_off: true }, 'menu: at least one link shown');
await bad({ items: Array.from({ length: 9 }, (x, i) => ({ label: 'L' + i, link: '/a/' })), cta_off: true }, 'menu: up to 8 links');
await bad({ items: [{ label: 'X', link: '/a/' }], cta_text: 'Get prices' }, 'menu: button needs a link or to be off');
await bad({ items: [{ label: '', link: '/a/' }], cta_off: true }, 'menu: every link needs words');
r = await call('PUT', '/site/draft', { key: 'switches', body: { hide: ['stock', 'hero'] } }, owner);
ok(r.status === 400, 'switches: only known home sections', r.d);
r = await call('PUT', '/site/draft', { key: 'menu', body: { items: [{ label: 'Fabrics & yarn', link: '/products/' }, { label: 'Kept', link: '/about.html', hidden: true }, { label: 'Wholesale', link: '/international-buyers/' }], cta_text: 'Get prices', cta_link: '/quote/' } }, owner);
ok(r.status === 200, 'menu draft saved', r.d);
await call('PUT', '/site/draft', { key: 'switches', body: { hide: ['stock'] } }, owner);
p = await preview('?path=/', owner);
ok(p.t.includes('<!--#menu-->\n      <a href="/products/">Fabrics &amp; yarn</a>\n      <a href="/international-buyers/">Wholesale</a>\n    <!--/#menu-->'), 'preview: new menu, hidden link left out');
ok(p.t.includes('<!--#menu-cta--><a href="/quote/" class="btn btn-primary header-cta">Get prices</a><!--/#menu-cta-->') && p.t.includes('class="btn btn-primary btn-block">Get prices</a>'), 'preview: header and phone button');
ok(p.t.includes('<style>#stock{display:none!important}</style>'), 'preview: switched-off section hidden');
p = await preview('?path=/journal/x.html', owner);
ok(p.t.includes('<a href="/products/">Fabrics &amp; yarn</a>') && !p.t.includes('#stock{'), 'preview on another page: menu yes, home switches no');
r = await call('POST', '/site/publish', { key: 'menu', body: { items: [{ label: 'Fabrics & yarn', link: '/products/' }], cta_off: true } }, owner);
ok(r.status === 200, 'menu published');
r = await call('GET', '/../../api/site-content');
ok(r.d.blocks.menu && r.d.blocks.menu.items.length === 1 && r.d.blocks.menu.cta_off === true && !r.d.blocks.switches, 'feed has the published menu, not the draft switches', r.d.blocks);
await call('PUT', '/site/draft', { key: 'menu', body: { items: [], cta_text: '', cta_link: '' } }, owner);
p = await preview('?path=/journal/x.html', owner);
ok(p.t.includes('<a href="../products/">Fabrics</a>') && p.t.includes('<a href="../quote/" class="btn btn-primary header-cta">Request a Quote</a>'), 'preview of going back: the site’s own menu, with the right ../ for the page');
r = await call('POST', '/site/publish', { key: 'menu', body: { items: [], cta_text: '', cta_link: '' } }, owner);
ok(r.status === 200, 'going back to the site’s own menu publishes', r.d);
r = await call('GET', '/../../api/site-content');
ok(!r.d.blocks.menu, 'feed no longer carries a menu, so the site shows its own', r.d.blocks);
r = await call('GET', '/site/history?key=menu', undefined, owner);
ok(r.d.history.length === 2, 'both menu versions kept, either can be put back', r.d.history.length);

console.log('\nPrice board, figures, headings and the photo library (on the real home page)');
realHome = fs.readFileSync(process.env.ENZO_PLATFORM ? process.env.ENZO_PLATFORM + '/index.html' : new URL('./test-fixtures/enzolhr-home.html', import.meta.url), 'utf8');
r = await call('GET', '/site/page?path=/', undefined, owner);
ok(r.d.board.length === 3 && r.d.board[0].name === 'Cotton greige 102×84' && r.d.board[0].price === '290' && r.d.board[0].stock === '7,800 m in stock' && r.d.board[2].kind === 'finished', 'today’s price board read from the page', r.d.board && r.d.board[0]);
ok(r.d.board[0].banner && r.d.board[0].short === '60s × 60s · 64 in' && r.d.banner_rows.length === 4, 'banner rows matched where they can be', r.d.banner_rows);
ok(r.d.facts.length === 4 && r.d.facts[0].figure === '25,800 m', 'today’s figures', r.d.facts);
ok(r.d.photos.hero && r.d.photos.hero.src === 'https://enzolhr.com/assets/hero.webp', 'today’s photos', r.d.photos);
ok(r.d.headings.qualities === 'In stock, priced per metre' && r.d.headings.orders === "Need a construction we don't stock?", 'today’s headings', r.d.headings);
const put = (key, body) => call('PUT', '/site/draft', { key, body }, owner);
r = await put('board', { items: [{ name: 'X', price: 'cheap' }] }); ok(r.status === 400, 'board: price must be rupees', r.d);
r = await put('board', { items: [{ name: '', price: '290' }] }); ok(r.status === 400, 'board: every quality needs a name', r.d);
r = await put('board', { items: Array.from({ length: 5 }, (x, i) => ({ name: 'Q' + i, price: '100', banner: true })) }); ok(r.status === 400, 'board: up to 4 beside the banner', r.d);
r = await put('board', { items: Array.from({ length: 7 }, (x, i) => ({ name: 'Q' + i, price: '100' })) }); ok(r.status === 400, 'board: up to 6 qualities', r.d);
r = await put('facts', { items: [{ figure: '1', label: '' }] }); ok(r.status === 400, 'figures need both parts', r.d);
r = await put('photos', { hero: { id: 99999, alt: 'x' } }); ok(r.status === 400, 'photos: only from the library', r.d);
const webp = (w, h) => { const b = new Uint8Array(40); b.set([82, 73, 70, 70], 0); b.set([87, 69, 66, 80, 86, 80, 56, 32], 8); b[23] = 0x9d; b[24] = 1; b[25] = 0x2a; b[26] = w & 255; b[27] = w >> 8; b[28] = h & 255; b[29] = h >> 8; return b; };
const upload = async (w, h, name) => {
  const fd = new FormData(); fd.append('big', new Blob([webp(w, h)], { type: 'image/webp' }), 'big.webp'); fd.append('small', new Blob([webp(w / 2, h / 2)], { type: 'image/webp' }), 'small.webp'); fd.append('name', name); fd.append('alt', 'Navy suiting');
  const res = await worker.fetch(new Request('https://shop.enzolhr.com/secure-admin-portal/api/site/photos', { method: 'POST', headers: { cookie: owner, 'x-enzo-admin': '1', origin: 'https://shop.enzolhr.com' }, body: fd }), env);
  return { status: res.status, d: await res.json() };
};
r = await upload(200, 100, 'Tiny'); ok(r.status === 400, 'photo too small refused', r.d);
r = await upload(1600, 900, 'Navy banner'); ok(r.status === 200 && r.d.w === 1600 && r.d.h === 900, 'photo uploaded, size read from the file', r.d);
const pid = r.d.id;
r = await call('GET', '/site/photos', undefined, owner);
ok(r.d.photos.length === 1 && r.d.photos[0].name === 'Navy banner' && r.d.photos[0].used.length === 0, 'library lists it, not used yet', r.d.photos);
r = await call('GET', '/../../api/img/' + pid + '.webp'); ok(r.status === 200, 'photo served by the shop');
r = await call('DELETE', '/images/' + pid, undefined, owner);
ok(db.prepare('SELECT COUNT(*) AS n FROM images WHERE id = ?').get(pid).n === 1, 'the product photo remover cannot remove library photos');
r = await put('board', { items: [{ kind: 'greige', name: 'Cotton greige 96×72', spec: '96 × 72 over 40s', stock: '5,000 m in stock', price: 'Rs 270', banner: true, short: '40s × 40s' }, { kind: 'finished', name: 'Finished PV 112×84', price: '480' }] });
ok(r.status === 200 && r.d.blocks.board.draft.body.items[0].price === '270', 'board draft saved, “Rs” taken off the price', r.d.blocks && r.d.blocks.board);
await put('facts', { items: [{ figure: '30,000 m', label: 'Greige in stock' }, { figure: '', label: '' }] });
await put('headings', { qualities: 'Today’s prices', bogus: 'x' });
r = await put('photos', { hero: { id: pid, alt: 'Navy suiting, close' } });
ok(r.status === 200 && JSON.stringify(r.d.blocks.photos.draft.body) === JSON.stringify({ hero: { id: pid, w: 1600, h: 900, alt: 'Navy suiting, close' } }), 'photo draft saved with its size', r.d.blocks && r.d.blocks.photos);
r = await call('DELETE', '/site/photos/' + pid, undefined, owner); ok(r.status === 409, 'a photo in a draft cannot be removed', r.d);
p = await preview('?path=/', owner);
ok(p.t.includes('<h3>Cotton greige 96×72</h3>') && p.t.includes('<b>Rs 480</b>') && !p.t.includes('Cotton greige 90&times;76</h3>'), 'preview: new price board');
ok(p.t.includes('<option>Cotton greige 96×72</option><option>Finished PV 112×84</option><!--/#home-form-items-->'), 'preview: quick-enquiry items follow');
ok(p.t.includes('<small>40s × 40s</small></span><em>270</em>') && (p.t.match(/class="hx-row"/g) || []).length === 1, 'preview: one row beside the banner');
ok(p.t.includes('<div><b>30,000 m</b><span>Greige in stock</span></div>') && !p.t.includes('25,800 m'), 'preview: figures');
ok(p.t.includes('<img src="https://shop.enzolhr.com/api/img/' + pid + '.webp" alt="Navy suiting, close" width="1600" height="900" fetchpriority="high">'), 'preview: library photo from the admin');
ok(p.t.includes('Today’s prices<!--/#home-h-qualities-->') && p.t.includes('Finished fabric, in stock in Lahore<!--/#home-h-stock-->'), 'preview: heading changed, others kept');
r = await call('POST', '/site/publish', { key: 'photos', body: { hero: { id: pid, alt: 'Navy suiting, close' } } }, owner);
r = await call('GET', '/../../api/site-content');
ok(JSON.stringify(r.d.photos) === JSON.stringify([pid]) && r.d.blocks.photos.hero.id === pid && !r.d.blocks.board, 'feed lists the published photo for the site to copy, drafts stay out', r.d);
r = await call('DELETE', '/site/photos/' + pid, undefined, owner); ok(r.status === 409 && /on enzolhr\.com now/.test(r.d.error), 'a photo on the site cannot be removed', r.d);
r = await upload(1200, 900, 'Spare'); const spare = r.d.id;
r = await call('DELETE', '/site/photos/' + spare, undefined, owner); ok(r.status === 200, 'an unused photo can be removed', r.d);
ok(db.prepare('SELECT COUNT(*) AS n FROM images WHERE id = ?').get(spare).n === 0, 'and its file is gone');
realHome = null;

console.log('\nA limit on changes per person');
env.CHANGE_LIMIT = '3'; db.exec('DELETE FROM limits');
const codes = [];
for (let i = 0; i < 4; i++) codes.push((await call('PUT', '/site/draft', { key: 'headings', body: { contact: 'Try ' + i } }, owner)).status);
ok(JSON.stringify(codes) === '[200,200,200,429]', 'the 4th change in a minute is refused', codes);
r = await call('PUT', '/site/draft', { key: 'headings', body: { contact: 'x' } }, owner);
ok(r.status === 429 && /Wait a moment/.test(r.d.error), 'with a plain message', r.d);
r = await call('GET', '/site', undefined, owner); ok(r.status === 200, 'reading still works');
r = await call('PUT', '/site/draft', { key: 'headings', body: { contact: 'From another person' } }, cashier);
ok(r.status !== 429, 'another person is not held back', r.status);
db.exec("UPDATE limits SET at = datetime('now', '-2 minutes')");
r = await call('PUT', '/site/draft', { key: 'headings', body: { contact: 'Later' } }, owner); ok(r.status === 200, 'a minute later changes work again', r.d);
delete env.CHANGE_LIMIT;

console.log('\nSame result as the enzolhr.com build');
const orig = { 'hero:lead': { original: 'Own lead.', applied: 'Old lead' } };
let h = renderPage(HOME.replace('Own lead.', 'Old lead'), '/', {}, orig);
ok(h.includes('<!--#hero-lead-->Own lead.<!--/#hero-lead-->'), 'emptied banner part shows the page’s own text again');
h = renderPage(HOME.replace('Own lead.', 'Edited by hand'), '/', {}, orig);
ok(h.includes('Edited by hand'), 'a page edited by hand since is kept');
ok(announcementBar({ text: 'x', link: 'javascript:alert(1)' }).indexOf('href') < 0, 'unsafe links never become links');
ok(announcementBar({ text: '' }) === '', 'empty bar = no bar');

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
