/* Full-page preview of enzolhr.com in the admin: the live page with drafts applied, exactly as Publish applies them.
   enzolhr.com is faked here; the page, the drafts and the published content run through the real Worker.
     node --import ./test-loader.mjs test-site-preview.mjs */
import { call, env, worker } from './test-harness.mjs';
import { renderPage, announcementBar } from './src/site-render.js';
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
let siteUp = true;
const _fetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = String(u && u.url || u);
  if (url.startsWith('https://enzolhr.com')) {
    if (!siteUp) return new Response('down', { status: 503 });
    const p = new URL(url).pathname;
    if (p === '/') return new Response(HOME);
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
