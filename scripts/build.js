/* Builds the static shop into dist/ from data/products.json and data/settings.json. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const at = (...p) => path.join(root, ...p);
const readJson = f => {
  try { return JSON.parse(fs.readFileSync(at('data', f), 'utf8')); }
  catch (e) { console.error(`data/${f} is not valid JSON: ${e.message}`); process.exit(1); }
};
const S = readJson('settings.json');
// changes every build, so browsers never keep an old stylesheet or script after an update
const V = (process.env.DATA_VERSION || '').slice(0, 8) + Date.now().toString(36);
const fpCache = new Map();
const fp = url => {
  if (!url || !url.startsWith('/images/products/') || url.includes('?')) return url;
  if (!fpCache.has(url)) { const f = at(url.slice(1)); fpCache.set(url, fs.existsSync(f) ? `${url}?v=${require('crypto').createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 8)}` : url); }
  return fpCache.get(url);
};

const products = readJson('products.json');
// metres only (Dec 25): with stock counted in metres every price on the shop is per metre
const MO = products.some(p => p.metres_left !== undefined);
const unitPrice = p => MO ? (p.per_m || Math.round(p.price_pkr / (Number(p.length_m) || 4))) : p.price_pkr, aMetre = MO ? ' a metre' : '';
// Material facts per article. Kept in the repo (the admin panel does not overwrite this file).
// Specs come from the admin panel (Homepage & content > Fabric specs); data/specs.json is the first-run seed and offline fallback.
const specs = S.specs || (fs.existsSync(at('data', 'specs.json')) ? readJson('specs.json') : {});
// What customers see on a product page (same level of detail as other Pakistani fabric shops). Technical keys such as
// construction, yarn, loom, process and weight stay in data/specs.json for trade use and are never shown in the shop.
const SPEC_KEYS = ['fibre', 'weave', 'width', 'length', 'care'];

/* ---------- check the data, so a typo never reaches the live shop ---------- */
const problems = [];
const seen = new Set();
products.forEach((p, i) => {
  const who = p.title || `item ${i + 1}`;
  ['code', 'slug', 'title', 'quality', 'colour', 'colour_hex'].forEach(k => { if (!p[k]) problems.push(`${who}: "${k}" is missing`); });
  if (!/^[a-z0-9-]+$/.test(p.slug || '')) problems.push(`${who}: slug may only use a-z, 0-9 and -`);
  if (!/^#[0-9a-f]{6}$/i.test(p.colour_hex || '')) problems.push(`${who}: colour_hex must look like #1F2F63`);
  if (!(Number(p.price_pkr) > 0)) problems.push(`${who}: price_pkr must be a number above 0`);
  if (!['available', 'reserved', 'sold', 'remnant'].includes(p.status)) problems.push(`${who}: status must be available, reserved, sold or remnant`);
  if (p.pieces != null && !(Number.isInteger(p.pieces) && p.pieces > 0)) problems.push(`${who}: pieces must be a whole number above 0, or left out`);
  if (seen.has(p.slug)) problems.push(`${who}: slug is used twice`);
  seen.add(p.slug);
});
if (problems.length) { console.error('Fix data/products.json:\n- ' + problems.join('\n- ')); process.exit(1); }

/* ---------- bank details: a mistyped IBAN must never reach a customer ---------- */
const bank = { ...S.bank };
bank.iban = String(bank.iban || '').replace(/\s/g, '').toUpperCase();
bank.account_no = String(bank.account_no || '').replace(/\s/g, '');
if (bank.iban) {
  const digits = (bank.iban.slice(4) + bank.iban.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
  const ok = /^PK\d{2}[A-Z]{4}\d{16}$/.test(bank.iban) && BigInt(digits) % 97n === 1n;
  if (!ok || (bank.account_no && !bank.iban.endsWith(bank.account_no))) { console.error('Fix data/settings.json: the bank IBAN is mistyped or does not match the account number.'); process.exit(1); }
}
/* ---------- specs: only checked facts reach customers ---------- */
const pending = new Set();
const specOf = p => {
  const src = specs[p.article] || specs[p.quality] || {}, ok = {};
  Object.entries(src).forEach(([k, v]) => {
    if (typeof v !== 'string' || !v.trim()) return;
    if (!/^\[VERIFY/i.test(v.trim())) ok[k] = v.trim();
  });
  const gaps = SPEC_KEYS.filter(k => !ok[k] && !(k === 'length' && p.length_m));
  if (gaps.length) pending.add(`${p.article || p.quality}: ${gaps.join(', ')}`);
  if (!ok.fibre) ok.fibre = COMP;   // every ENZO fabric is a PV blend (owner, Dec 30 2026); still listed above until the admin spec has it
  return ok;
};
const bankRows = bank.iban || bank.account_no ? [['Bank', bank.name], ['Account title', bank.account_title], ['Account no', bank.account_no], ['IBAN', bank.iban]].filter(r => r[1]) : [];
const payBy = bankRows.length ? 'Raast or bank transfer' : 'Raast';

/* ---------- suit lengths offered as one-tap choices (admin setting "cuts"); any other length can be typed ---------- */
const CUTS = (Array.isArray(S.cuts) && S.cuts.length ? S.cuts : [4, 4.5, 5, 6]).map(Number).filter(n => n > 0 && n <= 20).sort((a, b) => a - b);
const CUT_WORDS = CUTS.map(n => n + ' m').join(', ');
// same sum as metrePrice() in worker/src/lib.js, so a length costs the same on a card, in the bag and on the order
const priceFor = (p, m) => p.price_per_m ? Math.round(p.price_per_m * Math.round(m * 100) / 100) : Math.round(p.price_pkr * Math.round(m * 100) / Math.round((Number(p.length_m) || 4) * 100));
const HOLD_NOTE = `We hold it for ${S.hold_hours} hours once we confirm on WhatsApp.`;
const SEND_NOTE = 'Delivery or pickup is arranged once your payment is confirmed.';

/* ---------- helpers ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const money = n => 'PKR ' + Number(n).toLocaleString('en-US');
const label = { available: 'In stock', reserved: 'Reserved', sold: 'Sold out', remnant: 'Remnant' };
// qualities whose in-stock pieces read "Restocked" (admin settings can override with S.restocked, a list of quality names)
const RESTOCKED = new Set(Array.isArray(S.restocked) ? S.restocked : ['Ayrish']);
const okLabel = p => RESTOCKED.has(p.quality) ? 'Restocked' : label.available;
const wa = t => `https://wa.me/${S.whatsapp}?text=${encodeURIComponent(t)}`;
const insta = `https://instagram.com/${S.instagram}`;
const out = (url, html) => {
  const f = at('dist', url.endsWith('/') ? url + 'index.html' : url);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
};
fs.rmSync(at('dist'), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
fs.mkdirSync(at('dist'), { recursive: true });
fs.cpSync(at('static'), at('dist'), { recursive: true });
fs.cpSync(at('images', 'products'), at('dist', 'images', 'products'), { recursive: true });
fs.mkdirSync(at('dist', 'fonts'));
fs.copyFileSync(at('node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2'), at('dist/fonts/figtree.woff2'));
fs.copyFileSync(at('node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2'), at('dist/fonts/fraunces.woff2'));
fs.copyFileSync(at('src', 'shop.js'), at('dist', 'shop.js'));

/* ---------- customer accounts (Firebase sign-in) and ENZO Bespoke ---------- */
// Public web config only. Without it the build leaves accounts out entirely, so no link leads nowhere.
const FB = fs.existsSync(at('data', 'firebase.json')) ? readJson('firebase.json') : null;
const ACCOUNTS = !!(FB && FB.apiKey && FB.projectId && FB.authDomain && FB.appId);
const MEASURE = readJson('measurements.json');
if (ACCOUNTS) {
  // the Firebase SDK is served from this site (no outside script), with its one import pointed at our copy
  fs.mkdirSync(at('dist', 'acct', 'vendor'), { recursive: true });
  const sdk = n => fs.readFileSync(at('node_modules', 'firebase', n), 'utf8').replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[0-9.]+\/firebase-app\.js/g, './firebase-app.js').replace(/\n\/\/# sourceMappingURL=.*$/, '');
  fs.writeFileSync(at('dist', 'acct', 'vendor', 'firebase-app.js'), sdk('firebase-app.js'));
  fs.writeFileSync(at('dist', 'acct', 'vendor', 'firebase-auth.js'), sdk('firebase-auth.js'));
  if (/gstatic\.com\/firebasejs/.test(fs.readFileSync(at('dist', 'acct', 'vendor', 'firebase-auth.js'), 'utf8'))) { console.error('Firebase SDK still imports from gstatic; check scripts/build.js.'); process.exit(1); }
  for (const f of ['enzo-auth.js', 'account.js', 'studio.js', 'reserve.js']) fs.writeFileSync(at('dist', 'acct', f), fs.readFileSync(at('src', f), 'utf8').replace(/from '\.\/(enzo-auth|studio)\.js'/g, `from './$1.js?v=${V}'`));
}
// pages that sign in may talk to Firebase Authentication; every other page keeps the strict policy
const CSP_STRICT = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'";
const EMU = process.env.FIREBASE_EMULATOR === '1' ? 'http://127.0.0.1:9099' : '';   // local tests only
const CSP_AUTH = FB ? `default-src 'self'; script-src 'self' https://apis.google.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com${EMU ? ' ' + EMU : ''}; frame-src https://${FB.authDomain} https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://lh3.googleusercontent.com; object-src 'none'; base-uri 'self'; form-action 'self'` : CSP_STRICT;
const authHead = () => `<script type="application/json" id="fb-config">${JSON.stringify({ apiKey: FB.apiKey, authDomain: FB.authDomain, projectId: FB.projectId, appId: FB.appId, ...(EMU ? { emulator: EMU } : {}) }).replace(/</g, '\\u003c')}</script>`;
fs.copyFileSync(at('CNAME'), at('dist', 'CNAME'));
fs.writeFileSync(at('dist', '.nojekyll'), '');

/* ---------- images: photos if there are any, woven artwork if not ---------- */
function weave(p) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 800" width="640" height="800"><defs><pattern id="w" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="${p.colour_hex}"/><path d="M0 4h8M8 12h8" stroke="#fff" stroke-opacity=".22" stroke-width="6"/><path d="M4 8v8M12 0v8" stroke="#000" stroke-opacity=".22" stroke-width="6"/></pattern></defs><rect width="640" height="800" fill="url(#w)"/></svg>`;
}
products.forEach(p => {
  const dir = at('images', 'products', p.slug);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  p.images = Array.isArray(p.images) && p.images.length ? p.images.map(i => ({ src: i.src, small: i.small || '' })) : files.filter(f => /^\d+\.webp$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map(f => ({
    src: `/images/products/${p.slug}/${f}`,
    small: files.includes(f.replace('.webp', '-800.webp')) ? `/images/products/${p.slug}/${f.replace('.webp', '-800.webp')}` : ''
  }));
  if (files.includes('video.mp4')) p.video = { src: `/images/products/${p.slug}/video.mp4`, poster: `/images/products/${p.slug}/video.webp`, captions: `/images/products/${p.slug}/video.vtt`, title: `${p.title} video` };
  if (!p.images.length) {
    fs.mkdirSync(at('dist/images/products', p.slug), { recursive: true });
    fs.writeFileSync(at('dist/images/products', p.slug, 'weave.svg'), weave(p));
    p.images = [{ src: `/images/products/${p.slug}/weave.svg`, small: '' }];
  }
  // fingerprint each photo by its content, so a replaced photo with the same file name is never served from an old cache
  p.images = p.images.map(im => ({ src: fp(im.src), small: im.small ? fp(im.small) : '' }));
  p.og = files.includes('og.jpg') ? `/images/products/${p.slug}/og.jpg` : '/img/og.jpg';
});
const img = (im, alt, { cls = '', eager = false, sizes = '(min-width:900px) 25vw, 70vw' } = {}) =>
  `<img src="${esc(im.small || im.src)}"${im.small ? ` srcset="${esc(im.small)} 800w, ${esc(im.src)} 1600w" sizes="${sizes}"` : ''} alt="${esc(alt)}" width="640" height="800"${cls ? ` class="${cls}"` : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;

const video = (v, cls = '') => `<video${cls ? ` class="${cls}"` : ''} src="${esc(v.src)}" poster="${esc(v.poster)}" width="720" height="1280" controls playsinline preload="none" aria-label="${esc(v.title)}"><track kind="captions" srclang="en" label="English" src="${esc(v.captions)}"></video>`;

/* ---------- collections: every fabric is a Poly-Viscose (PV) blend, so collections group fabric by line, never by fibre ----------
   data/taxonomy.json names each collection and the articles in it. An article it does not name gets a collection called after
   its quality, as before, so a new quality still gets its own page by itself. */
const TAX = fs.existsSync(at('data', 'taxonomy.json')) ? readJson('taxonomy.json') : {};
const COMP = TAX.composition || 'Poly-Viscose (PV) Blend';
const TIERS = (TAX.collections || []).filter(t => t && t.name && /^[a-z0-9-]+$/.test(t.slug || '') && Array.isArray(t.articles));
const SEASON_NAMES = ['Four Season', 'Summer', 'Winter'];
const tierOf = p => TIERS.find(t => t.articles.includes(p.article)) || { name: p.quality, slug: slugify(p.quality), card: '', intro: '', replaces: [], season: null };
const tierRank = slug => { const i = TIERS.findIndex(t => t.slug === slug); return i < 0 ? 99 : i; };
products.forEach(p => { p.collection = tierOf(p).name; });
const qualities = [...new Set(products.map(p => tierOf(p).slug))].sort((a, b) => tierRank(a) - tierRank(b)).map(slug => {
  const items = products.filter(p => tierOf(p).slug === slug), t = tierOf(items[0]);
  return { ...t, url: `/collections/${slug}/`, items, season: SEASON_NAMES.includes(t.season) ? t.season : null };
});
// old collection addresses (one per quality, and any a collection lists under "replaces") forward to the new pages
const MOVED = new Map();
qualities.forEach(q => [...(q.replaces || []), ...q.items.map(p => `/collections/${slugify(p.quality)}/`)].forEach(u => { if (/^\/collections\/[a-z0-9-]+\/$/.test(u) && u !== q.url) MOVED.set(u, q.url); }));
const moved = u => MOVED.get(u) || u;
// shade families for the By Shade page: by the colour name in data/taxonomy.json, otherwise by the colour code
const FAM = TAX.shades || {};
const FAMILIES = [...Object.keys(FAM), 'Neutrals', 'Earth Tones', 'Deep Hues'].filter((f, i, a) => a.indexOf(f) === i);
function famByHex(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!mx || d / mx < .3) return 'Neutrals';
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360;
  return h >= 15 && h <= 70 ? 'Earth Tones' : 'Deep Hues';
}
const famOf = p => Object.keys(FAM).find(f => Array.isArray(FAM[f]) && FAM[f].includes(p.colour)) || famByHex(p.colour_hex);
const families = FAMILIES.map(name => ({ name, slug: slugify(name), items: products.filter(p => famOf(p) === name) })).filter(f => f.items.length);
// seasons show only once the owner has set them in data/taxonomy.json; nothing is guessed
const seasons = SEASON_NAMES.map(name => ({ name, slug: slugify(name), items: products.filter(p => qualities.find(q => q.slug === tierOf(p).slug).season === name) })).filter(s => s.items.length);
const fibreText = s => /polyester.?viscose|\bPV\b/i.test(s || '') ? COMP : s;

// a page per colour, for colours with more than one fabric
const colours = [...new Set(products.map(p => p.colour))].map(c => ({ colour: c, name: `${c} unstitched fabric`, url: `/collections/${slugify(c)}-unstitched-fabric/`, items: products.filter(p => p.colour === c) })).filter(c => c.items.length > 1);

// Articles sold as one listing: every grid shows one card for the article, and its colours are chosen on the product page.
// F16, Ayrish and Moses are one card each, with their colours inside; any other article has a card for each colour. S.one_listing overrides the list.
const ONE = new Set(Array.isArray(S.one_listing) ? S.one_listing : ['F16', 'Ayrish', 'Moses']);
const isOne = p => !!p.article && ONE.has(p.article);
const listed = items => items.reduce((o, p) => {
  if (!isOne(p)) return o.concat(p);
  if (o.some(x => x.group && x.article === p.article)) return o;
  const group = items.filter(x => x.article === p.article);
  return o.concat({ ...(group.find(x => x.status === 'available') || p), group });
}, []);

/* ---------- page shell ---------- */
const icon = d => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  menu: icon('<path d="M3 6h18M3 12h18M3 18h18"/>'), close: icon('<path d="M5 5l14 14M19 5L5 19"/>'),
  search: icon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'), user: icon('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'), bag: icon('<path d="M5 8h14l1 13H4L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>')
};
const company = [['About', '/pages/about/'], ['Payment & delivery', '/pages/payment-delivery/'], ['Returns', '/pages/returns/'], ['Privacy', '/pages/privacy/'], ['Terms', '/pages/terms/']];
// the top menu: four or five words, nothing else. Everything else lives in the footer and the phone menu.
const NAV = [['Collections', '/collections/'], ['All Fabrics', '/collections/all/'], ['By Shade', '/collections/by-shade/'], ...(seasons.length ? [['By Season', '/collections/by-season/']] : []), ['About', '/pages/about/']];
const EXTRA = [...(ACCOUNTS ? [['Bespoke tailoring', '/bespoke/'], ['My account', '/account/']] : []), ['Fabric in Lahore', '/mens-unstitched-fabric-lahore/'], ['Contact', '/pages/contact/']];
const menu = [...NAV.filter(([, u]) => u !== '/pages/about/'), ...EXTRA];
const navOn = (h, url) => h === url || (h === '/collections/' && /^\/collections\/[a-z0-9-]+\/$/.test(url) && qualities.some(q => q.url === url)) || (h === '/collections/by-shade/' && /-unstitched-fabric\/$/.test(url));
const links = l => l.map(([t, u]) => `<li><a href="${u}">${esc(t)}</a></li>`).join('');
const org = { '@context': 'https://schema.org', '@type': 'OnlineStore', '@id': S.site + '/#store', name: 'ENZO Textiles', url: S.site + '/', logo: S.site + '/img/favicon-512.png', email: S.email, telephone: '+' + S.whatsapp, sameAs: [insta, 'https://enzolhr.com/'], parentOrganization: { '@id': 'https://enzolhr.com/#organization' }, address: { '@type': 'PostalAddress', streetAddress: 'ENZO Tower, Plot 17, Main Westwood Road, Westwood Colony', addressLocality: 'Lahore', addressRegion: 'Punjab', addressCountry: 'PK' }, areaServed: { '@type': 'Country', name: 'Pakistan' }, hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', merchantReturnLink: S.site + '/pages/returns/' } };
const about = name => {
  const c = colours.find(x => x.name === name);
  return c ? { title: `${c.colour} Unstitched Fabric for Men`, intro: `Men's unstitched fabric in ${c.colour.toLowerCase()}: ${[...new Set(c.items.map(p => `${p.article} (${tierOf(p).name})`))].join(' and ')}, all ${COMP}.` } : (S.collections && S.collections[name]) || {};
};
const crumbLd = list => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: list.map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: S.site + u })) });
const crumbs = list => `<nav class="muted crumbs" aria-label="Breadcrumb">${list.map(([name, u], i) => i < list.length - 1 ? `<a href="${u}">${esc(name)}</a> / ` : `<span aria-current="page">${esc(name)}</span>`).join('')}</nav>`;
const faq = [
  ['Is the fabric stitched?', 'No. You receive unstitched fabric, ready for your tailor.'],
  ['What is the fabric made of?', `Every ENZO fabric is a ${COMP}. Each product page lists the weave, finish, width and piece length we have checked. If you need another detail, ask us on WhatsApp before you pay and we will check it on the piece.`],
  ['Will a second piece match?', 'Shade can vary slightly between dye lots, so buy the pieces for one outfit together.'],
  ['How do I order?', 'Reserve the piece and send the request on WhatsApp. We confirm it is yours before you pay.'],
  ['How do I pay?', `By ${payBy}. Send us the screenshot after you pay.`],
  ['How much fabric do I need?', MO ? `We sell by the metre. Most suits need about 4 m, depending on your size and the cut. Choose ${CUT_WORDS} or type your own length. Not sure? Send us your measurements on WhatsApp before you pay.` : 'Pieces are 4 metres unless the product page says otherwise. Whether that is enough depends on your size and the cut. Send us your measurements on WhatsApp before you pay.'],
  ['Can I see more photos first?', 'Yes. Ask us on WhatsApp before you pay.']
];
const faqHtml = `<section class="wrap sec faq"><h2 class="h">Questions</h2>${faq.map(([q, a], i) => `<div class="t-acc" data-open="false"><button type="button" class="t-acc-head" aria-expanded="false" aria-controls="faq${i}">${q}<span class="t-acc-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 6.5L8 10.5L12 6.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span></button><div class="t-acc-panel" id="faq${i}" role="region"><div class="t-acc-panel-inner"><p>${a}</p></div></div></div>`).join('')}</section>`;
const ld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

const pages = [];
function page({ url, title, desc, body, image = '/img/og.jpg', schema = [], index = true, preload = '', price = 0, photos = [], csp = CSP_STRICT, head = '' }) {
  const canonical = S.site + url;
  if (index) pages.push({ url: canonical, photos, title, desc });
  const full = title.includes('ENZO') ? title : `${title} | ENZO Textiles`;
  out(url, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc)}">
${index ? `<link rel="canonical" href="${canonical}">` : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="${price ? 'product' : 'website'}"><meta property="og:locale" content="en_PK">${price ? `<meta property="product:price:amount" content="${price}"><meta property="product:price:currency" content="PKR">` : ''}<meta property="og:site_name" content="ENZO Textiles">
<meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}"><meta property="og:image" content="${S.site}${image}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(full)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${S.site}${image}">
<meta name="theme-color" content="#0A0A0A">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/img/favicon-180.png"><link rel="manifest" href="/site.webmanifest"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="ENZO"><meta name="apple-mobile-web-app-status-bar-style" content="black">
<link rel="preload" href="/fonts/figtree.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin>${preload}
<link rel="stylesheet" href="/styles.css?v=${V}">
${[org, ...schema].map(ld).join('\n')}
<script src="/shop.js?v=${V}" defer></script>${head}
</head>
<body data-cuts="${CUTS.join(',')}">
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <button type="button" class="ico menu-b" data-open="menu" aria-label="Open menu">${I.menu}</button>
  <a class="logo" href="/" aria-label="ENZO Textiles, shop home"><img src="/img/logo.webp" alt="ENZO Textiles" width="320" height="122"></a>
  <nav class="nav" aria-label="Main"><ul>${NAV.map(([t, u]) => `<li><a href="${u}"${navOn(u, url) ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul></nav>
  <div class="top-r">${ACCOUNTS ? `<a class="ico" href="/account/" aria-label="My account">${I.user}</a>` : ''}<button type="button" class="ico" data-open="search" aria-label="Search">${I.search}</button><button type="button" class="ico" data-open="bag" aria-label="Open bag">${I.bag}<span class="count" data-count hidden></span></button></div>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <div class="wrap foot-g">
    <div><img src="/img/logo-white.webp" alt="ENZO Textiles" width="320" height="122" loading="lazy"><p>Men's unstitched ${COMP} fabric, sold by the ${MO ? 'metre' : 'whole piece'}.</p></div>
    <nav aria-label="Menu"><h2>Menu</h2><ul>${links(menu)}</ul></nav>
    <nav aria-label="Company"><h2>Company</h2><ul>${links(company)}</ul></nav>
    <div><h2>Talk to us</h2><ul><li><a href="${insta}" rel="noopener" target="_blank">@${S.instagram}</a></li><li><a href="https://wa.me/${S.whatsapp}" rel="noopener" target="_blank">WhatsApp ${S.phone_display}</a></li></ul></div>
  </div>
  <p class="wrap copy">© ${new Date().getFullYear()} ENZO Textiles · Trade & bulk fabric: <a href="https://enzolhr.com/">enzolhr.com</a></p>
</footer>
<dialog class="drawer left" id="menu" aria-label="Menu"><button type="button" class="ico x" data-close aria-label="Close menu">${I.close}</button><ul class="big">${links(NAV)}</ul><ul>${links([...EXTRA, ...company.filter(([, u]) => u !== '/pages/about/')])}</ul><div class="app-in" data-install hidden><p><b>ENZO app</b>Open the shop from your home screen, full screen.</p><button type="button" class="btn">Install the app</button></div></dialog>
<dialog class="ios-help" id="ios-help" aria-label="Add ENZO to your home screen"><button type="button" class="ico x" data-close aria-label="Close">${I.close}</button><h2 class="h">Add ENZO to your home screen</h2><ol><li>Tap the Share button at the bottom of Safari.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. ENZO opens from your home screen like an app.</li></ol></dialog>
<dialog class="search" id="search" aria-label="Search"><div class="wrap"><button type="button" class="ico x" data-close aria-label="Close search">${I.close}</button><label for="q">Search the shop</label><input id="q" type="search" placeholder="Shade, collection or code, e.g. navy" autocomplete="off"><ul class="chips">${links([['All Fabrics', '/collections/all/'], ...qualities.map(q => [q.name, q.url]), ['By Shade', '/collections/by-shade/']])}</ul><div id="results" aria-live="polite"></div></div></dialog>
<dialog class="drawer right" id="bag" aria-label="Bag"><button type="button" class="ico x" data-close aria-label="Close bag">${I.close}</button><h2 class="h">Your bag</h2><div data-bag></div><a class="btn" href="/bag/" data-bag-go hidden>Continue to reserve</a></dialog>
<dialog class="drawer right qv" id="qv" aria-label="Choose a colour and length" data-src="/shades.json?v=${V}"><button type="button" class="ico x" data-close aria-label="Close">${I.close}</button><div data-qv-body></div></dialog>
</body>
</html>`);
}

/* ---------- product card ---------- */
// One card per shade, in a fixed order: 4:5 photo, title, a short PV and finish line, price. No badges, swatches or buttons.
// shortSpec stays for the quick view list (shades.json).
const shortSpec = p => {
  const s = specOf(p), m = /(\d+)%\s*polyester,\s*(\d+)%\s*viscose/i.exec(s.blend || '');
  const blend = m ? `${m[1]}:${m[2]} PV` : /\(PV\)|polyester.?viscose/i.test(s.fibre || '') ? 'PV blend' : '';
  const width = /^(\d+)\s*inch/i.exec(s.width || '');
  return [blend, width ? `${width[1]}&Prime;${/more|\+/i.test(s.width) ? '+' : ''} wide` : '', MO ? '' : `${p.length_m || 4} m`].filter(Boolean).join(' · ');
};
// in-stock shades first, then by collection (Signature, Matte, Core), keeping the admin panel's order within each
const inStockFirst = items => [...items].sort((a, b) => (b.status === 'available') - (a.status === 'available') || tierRank(tierOf(a).slug) - tierRank(tierOf(b).slug));
const sizes = '(min-width:1200px) 25vw, (min-width:700px) 33vw, 50vw';
// the line under the title: the collection's own words, or PV and the checked finish or weave
const subOf = p => tierOf(p).card || ['PV Blend', p.finish || (specOf(p).weave ? specOf(p).weave + ' weave' : '')].filter(Boolean).join(' · ');
// data-stk: shop.js shows "Sold out" or "Reserved" here from live stock, and hides it while the shade is in stock
const card = (p, eager, cls = '') => `<li class="card${p.status === 'available' ? '' : ' off'}${cls}"><a class="card-a" href="/products/${p.slug}/"><span class="pic">${img(p.images[0], `${p.title}, ${COMP} fabric`, { eager, sizes })}</span><span class="t">${esc(p.title)}</span><span class="sp">${esc(subOf(p))}</span><span class="p"><span data-price="${p.slug}">${money(unitPrice(p))}</span>${aMetre}<span class="st" data-stk="${p.slug}"${p.status === 'available' ? ' hidden' : ''}>${p.status === 'available' ? '' : label[p.status]}</span></span></a></li>`;
// Quiet panels that complete the last row, so no grid ever ends ragged at 2, 3 or 4 columns. Facts are the shop's own policies.
const FILL = [
  { t: 'Ask for a shade', s: 'Photos on WhatsApp before you pay', href: wa('Hi ENZO, please send me photos of a shade before I order.'), ext: true },
  { t: 'By the metre', s: 'Cut to your length from one roll', href: '/pages/terms/' },
  ACCOUNTS ? { t: 'Tailored to you', s: 'ENZO Bespoke, to your measurements', href: '/bespoke/' } : { t: 'In Lahore', s: 'Delivery or pickup in Lahore', href: '/mens-unstitched-fabric-lahore/' }
];
const fillCard = (f, cls) => `<li class="card fill${cls}"><a class="card-a" href="${esc(f.href)}"${f.ext ? ' target="_blank" rel="noopener"' : ''}><span class="pic"><span class="fill-m" aria-hidden="true">ENZO</span></span><span class="t">${f.t}</span><span class="sp">${f.s}</span><span class="p"></span></a></li>`;
// Columns: 2 on phones, 3 on tablets and small laptops, 4 from 1200 px (see .grid in styles.css). A home-page row shows one full
// row (two on phones) and hides the rest; a full list keeps every card and ends on quiet panels. x2/x3/x4 hide an item at that count.
const COLS = [2, 3, 4];
function grid(items, { row = false, eager = 0 } = {}) {
  const n = items.length, hide = items.map(() => []), fill = [[], [], []];
  COLS.forEach(c => {
    const target = row ? Math.max(c === 2 ? 4 : c, 0) : Math.ceil(n / c) * c, shown = Math.min(n, target);
    for (let i = shown; i < n; i++) hide[i].push(c);
    for (let k = 0; k < Math.min(target - shown, FILL.length); k++) fill[k].push(c);
  });
  const xs = list => list.map(c => ' x' + c).join('');
  return `<ul class="grid${row ? ' row' : ''}">${items.map((it, i) => hide[i].length === COLS.length ? '' : typeof it === 'function' ? it(xs(hide[i])) : card(it, i < eager, xs(hide[i]))).join('')}${fill.map((on, k) => on.length ? fillCard(FILL[k], xs(COLS.filter(c => !on.includes(c)))) : '').join('')}</ul>`;
}
// Home page rows: the collection's in-stock shades first.
const rowCards = items => inStockFirst(items);

/* ---------- bespoke tailoring on a product page ---------- */
// Every piece that can be reserved can also be stitched to the customer's measurements (ENZO Bespoke). The customer picks
// unstitched or one of the two tailoring packages here; a package opens the bespoke order in My account with this fabric
// and package already chosen (account.js reads #bespoke/new_<slug>_<package>). Prices come from the admin panel export.
const BSP = S.bespoke || null;
const BSP_ON = ACCOUNTS && !(BSP && BSP.enabled === false);
const PKG = { standard: { name: 'Standard tailoring', line: 'Stitched to your own measurements.' }, designer: { name: 'Designer tailoring', line: 'Your measurements, with your choice of collar and cuff.' } };
const makeOptions = p => {
  if (!BSP_ON || p.status !== 'available') return '';
  const opt = (k, title, line, price, extra = '', inc = []) => `<label class="mk"><input type="radio" name="make" value="${k}"${k === 'piece' ? ' checked' : ''}><span class="mk-dot" aria-hidden="true"></span><span class="mk-b"><b>${title}</b><span>${line}</span>${inc.length ? `<ul class="mk-inc">${inc.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}</span><span class="mk-p">${price}${extra}</span></label>`;
  const tail = k => BSP ? Number(BSP[k + '_price']) || 0 : 0;
  const pk = k => opt(k, PKG[k].name, PKG[k].line,
    tail(k) ? `<span data-bsp-total="${p.slug}" data-tail="${tail(k)}">${money(p.price_pkr + tail(k))}</span>` : 'Priced at checkout',
    tail(k) ? `<small>fabric + ${money(tail(k))} tailoring</small>` : '', BSP ? (BSP[k + '_includes'] || []) : []);
  return `<fieldset class="make"><legend>How would you like it?</legend>${MO ? opt('piece', 'Unstitched, by the metre', 'Choose how many metres below, ready for your own tailor.', `<span data-price="${p.slug}">${money(unitPrice(p))}</span> a metre`) : opt('piece', 'Unstitched piece', `${p.length_m || 4} m, ready for your own tailor.`, `<span data-price="${p.slug}">${money(p.price_pkr)}</span>`)}${pk('standard')}${pk('designer')}</fieldset>`;
};

/* ---------- home ---------- */
// Order: hero carousel > short intro (the page's one h1) > collections > a row per collection
// > mill guarantee bar > how it works > by shade > questions.
const safeImg = u => typeof u === 'string' && /^\/[a-z0-9\/._-]+$/i.test(u) ? u : '';
// Slides come from admin > Homepage & content > Home page slides (exported as S.slides). Before they are first saved the
// export sends the defaults in data/slides.json, which this build also falls back to when it runs offline.
const SLIDE_DEFAULTS = readJson('slides.json').slides;
const slides = (Array.isArray(S.slides) && S.slides.length ? S.slides : SLIDE_DEFAULTS)
  .filter(s => s && s.on !== false && s.headline && (safeImg(s.image) || /^[a-z-]+$/.test(s.builtin || '')))
  .map(s => ({
    tone: ['navy', 'ivory', 'charcoal'].includes(s.tone) ? s.tone : 'navy', k: esc(s.kicker || ''), h: esc(s.headline), p: esc(s.text || ''),
    cta: esc(s.button || ''), href: s.link === 'whatsapp' ? esc(wa(s.wa_text || 'Hi ENZO')) : esc(/^\/[a-z0-9\/._-]*$/i.test(s.link || '') ? moved(s.link) : '/collections/all/'),
    ext: s.link === 'whatsapp', img: safeImg(s.image), img_m: safeImg(s.image_m), src: s.builtin ? '/img/carousel/' + s.builtin : '', alt: s.alt || ''
  }));
// Photo boxes: 7:5 beside the words on a computer, 4:3 above them on a phone. A phone photo, when uploaded, is used below 900 px.
const slidePic = (s, i) => {
  const pri = i ? ' fetchpriority="low"' : ' fetchpriority="high"';
  if (!s.img) return `<img src="${s.src}-840.webp" srcset="${s.src}-840.webp 840w, ${s.src}.webp 1400w" sizes="(min-width:900px) 58vw, 100vw" alt="${esc(s.alt)}" width="1400" height="1000"${pri} decoding="async">`;
  const img = `<img src="${s.img}" alt="${esc(s.alt)}" width="1400" height="1000"${pri} decoding="async">`;
  return s.img_m ? `<picture><source media="(max-width: 899px)" srcset="${s.img_m}">${img}</picture>` : img;
};
const many = slides.length > 1;
const carousel = !slides.length ? '' : `<!-- SECTION: hero carousel (swipe, arrows, dots, autoplay; shop.js [data-carousel]) -->
<section class="hc"${many ? ' data-carousel aria-roledescription="carousel"' : ''} aria-label="Featured fabric"><div class="hc-track" tabindex="-1">${slides.map((s, i) => `<div class="hc-s hc-${s.tone}"${many ? ` role="group" aria-roledescription="slide" aria-label="${i + 1} of ${slides.length}"` : ''}${i ? ' inert' : ''}>
<div class="hc-t">${s.k ? `<p class="hc-k">${s.k}</p>` : ''}<h2 class="hc-h">${s.h}</h2>${s.p ? `<p class="hc-p">${s.p}</p>` : ''}${s.ext && s.cta ? `<div class="hc-2"><a class="btn hc-b" href="/collections/all/">Shop fabric in stock</a><a class="hc-ask" href="${s.href}" target="_blank" rel="noopener">${s.cta}</a></div>` : s.cta ? `<a class="btn hc-b" href="${s.href}">${s.cta}</a>` : ''}</div>
<div class="hc-m">${slidePic(s, i)}</div></div>`).join('')}</div>
${many ? `<div class="hc-c"><button type="button" class="hc-a" data-prev aria-label="Previous slide">&#8249;</button><div class="hc-d">${slides.map((s, i) => `<button type="button" data-go-slide="${i}" aria-label="Show slide ${i + 1}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</div><button type="button" class="hc-a" data-next aria-label="Next slide">&#8250;</button><button type="button" class="hc-a hc-pp" data-pause aria-label="Pause slides">&#10074;&#10074;</button></div>` : ''}</section>`;
const tileOf = q => { const first = inStockFirst(q.items)[0]; return { t: esc(q.name), s: `${q.items.length} ${q.items.length === 1 ? 'shade' : 'shades'} · ${esc(q.items[0].article || q.name)}`, href: q.url, img: safeImg(q.image) ? fp(q.image) : first.images[0].src, alt: q.image_alt || `${first.title}, ${COMP} fabric` }; };
const tiles = [...qualities.map(tileOf), { t: 'All Fabrics', s: `${products.length} shades`, href: '/collections/all/', img: '/img/tiles/all-fabric.webp', alt: 'Folded black, navy and olive fabric tied in kraft paper' }];
const tileHtml = (t, cls = '') => `<li class="card ctile${cls}"><a class="card-a" href="${t.href}"><span class="pic"><img src="${t.img}" alt="${esc(t.alt)}" width="800" height="1000" loading="lazy" decoding="async"></span><span class="t">${t.t}</span><span class="sp">${t.s}</span><span class="p">${COMP}</span></a></li>`;
// four tiles sit 2 by 2 on phones and tablets and in one row from 900 px; any other count uses the product grid and its panels
const tileList = list => list.length % 4 === 0 ? `<ul class="grid ctiles">${list.map(t => tileHtml(t)).join('')}</ul>` : grid(list.map(t => cls => tileHtml(t, cls)));
const chev = '<span class="t-learn-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path class="t-learn-arm t-learn-arm-top" d="M6 4L10 8"/><path class="t-learn-arm t-learn-arm-bot" d="M10 8L6 12"/></svg></span>';
const introOf = q => q.intro || about(q.name).intro || '';
const qRow = q => {
  const film = S.film && q.items.some(p => p.quality === S.film.quality || p.article === S.film.quality), none = !q.items.some(p => p.status === 'available');
  const lines = [introOf(q), none ? 'Sold out for now. Open a shade to be told when it is back.' : ''].filter(Boolean).join(' ');
  const items = [...(film ? [cls => `<li class="card film${cls}"><span class="pic">${video(S.film)}</span><span class="t">${esc(S.film.title)}</span><span class="sp">${esc(q.name)} · ${COMP}</span><span class="p"></span></li>`] : []), ...rowCards(q.items)];
  return `<section class="wrap sec coll"><div class="sec-h"><div><p class="eyebrow">${COMP}</p><h2 class="h">${esc(q.name)}</h2>${lines ? `<p class="sec-intro">${esc(lines)}</p>` : ''}</div><a class="t-learn" href="${q.url}">View all ${q.items.length} shades${chev}</a></div>${grid(items, { row: true, eager: q === qualities[0] ? 2 : 0 })}</section>`;
};
const lowest = money(Math.min(...products.map(unitPrice))) + aMetre;
const famDots = f => inStockFirst(f.items).filter((p, i, a) => a.findIndex(x => x.colour_hex.toLowerCase() === p.colour_hex.toLowerCase()) === i).slice(0, 6).map(p => `<i style="background:${p.colour_hex}"></i>`).join('');
const famLinks = `<ul class="fams">${families.map(f => `<li><a href="/collections/by-shade/#${f.slug}"><span class="dots" aria-hidden="true">${famDots(f)}</span><b>${esc(f.name)}</b><span>${f.items.length} ${f.items.length === 1 ? 'shade' : 'shades'}</span></a></li>`).join('')}</ul>`;
page({
  url: '/', title: "Men's Unstitched Fabric Online, Lahore | ENZO Textiles", desc: `Buy men's unstitched ${COMP} fabric online in Pakistan. From ${lowest}${MO ? '' : ' a piece'}. Reserve on WhatsApp, pay by ${payBy}.`,
  schema: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'ENZO Textiles Shop', url: S.site + '/' }],
  preload: !slides.length ? '' : slides[0].img ? (slides[0].img_m ? `<link rel="preload" as="image" href="${slides[0].img_m}" media="(max-width: 899px)"><link rel="preload" as="image" href="${slides[0].img}" media="(min-width: 900px)">` : `<link rel="preload" as="image" href="${slides[0].img}">`) : `<link rel="preload" as="image" href="${slides[0].src}-840.webp" imagesrcset="${slides[0].src}-840.webp 840w, ${slides[0].src}.webp 1400w" imagesizes="(min-width:900px) 58vw, 100vw">`,
  body: `${carousel}
<!-- SECTION: intro (the page's one h1) -->
<section class="hi"><div class="wrap hi-g"><div><h1 class="hi-h">Men&rsquo;s unstitched fabric, sold by the ${MO ? 'metre' : 'whole piece'}.</h1>
<p class="hi-p">${COMP} shalwar kameez fabric from <a href="/mens-unstitched-fabric-lahore/">ENZO Textiles, Lahore</a>, from ${lowest}${MO ? '' : ' a piece'}. Reserve online, we confirm the ${MO ? 'fabric' : 'piece'} is yours, then you pay by ${payBy}.</p></div>
<ul class="hi-f"><li><b>${products.filter(p => p.status === 'available').length}</b>shades in stock</li>${MO ? '<li><b>By the metre</b>cut to the length you need</li>' : `<li><b>${[...new Set(products.map(p => p.length_m || 4))].map(n => n + ' m').join(' / ')}</b>a piece, unstitched</li><li><b>1</b>buyer per piece</li>`}</ul></div></section>
<!-- SECTION: collections -->
<section class="wrap sec cats" aria-labelledby="cats-h"><div class="sec-h"><div><p class="eyebrow">${COMP}</p><h2 class="h" id="cats-h">Collections</h2></div><a class="t-learn" href="/collections/">All collections${chev}</a></div>${tileList(tiles)}</section>
<!-- SECTION: one row per collection -->
${qualities.map(q => qRow(q)).join('')}
<!-- SECTION: mill guarantee bar -->
<section class="trust" aria-label="The ENZO mill guarantee"><ul class="wrap trust-g"><li><b>Made by ENZO</b>Our Signature ${COMP} suiting is made from yarn to finish by ENZO Textiles, Lahore.</li><li><b>Direct mill pricing</b>Finished from our own greige and sold direct to you.</li><li><b>${MO ? 'Cut to your length' : 'One piece, one buyer'}</b>We confirm on WhatsApp that the ${MO ? 'fabric' : 'piece'} is yours before you pay, then hold it for ${S.hold_hours} hours.</li><li><b>Delivery across Pakistan</b>Pay by ${payBy}, then we arrange delivery or pickup.</li></ul></section>
<!-- SECTION: how it works -->
<section class="how"><div class="wrap"><h2 class="h">How it works</h2><ol><li><b>Reserve</b>${MO ? `Pick a shade and a length (${CUT_WORDS} or your own), then send the request on WhatsApp. It carries your reference, article code, shade, metres and total.` : 'Pick your piece and send the request on WhatsApp.'}</li><li><b>Pay by ${payBy}</b>We confirm the ${MO ? 'fabric' : 'piece'} is yours and hold it for ${S.hold_hours} hours. You transfer and send the screenshot.</li><li><b>Receive</b>We arrange delivery or pickup once payment is confirmed.</li></ol></div></section>
<!-- SECTION: shop by shade -->
<section class="wrap sec"><div class="sec-h"><h2 class="h">By shade</h2><a class="t-learn" href="/collections/by-shade/">All shades${chev}</a></div>${famLinks}</section>
<!-- SECTION: questions -->
${faqHtml}`
});

/* ---------- collections ---------- */
// Pages: Collections (one tile per collection), each collection, All Fabrics with collection and shade links as filters,
// By Shade, By Season (once seasons are set), and a page per colour that more than one fabric comes in.
const cTitle = n => `${n} ${n === 1 ? 'shade' : 'shades'}`;
const head = (crumbList, eyebrow, h1, intro, n) => `${crumbs(crumbList)}<p class="eyebrow">${esc(eyebrow)}</p><h1 class="h big-h">${esc(h1)}</h1>${intro ? `<p class="intro">${esc(intro)}</p>` : ''}${n != null ? `<p class="muted count-l">${cTitle(n)}</p>` : ''}`;
const filterChips = cur => `<nav class="filters" aria-label="Filter fabric"><ul class="chips">${[['All', '/collections/all/'], ...qualities.map(q => [q.name, q.url])].map(([t, u]) => `<li><a href="${u}"${u === cur ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul><ul class="chips">${families.map(f => `<li><a href="/collections/by-shade/#${f.slug}">${esc(f.name)}</a></li>`).join('')}</ul></nav>`;
const listLd = (items, extra = {}) => ({ '@context': 'https://schema.org', '@type': 'ItemList', ...extra, itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${S.site}/products/${p.slug}/` })) });
const from = items => `From ${money(Math.min(...items.map(unitPrice)))}${aMetre}.`;
const groupedPage = ({ url, name, title, desc, intro, groups }) => page({
  url, title, desc, schema: [crumbLd([['Shop', '/'], [name, url]]), listLd(groups.flatMap(g => g.items))],
  body: `<section class="wrap sec">${head([['Shop', '/'], [name, url]], COMP, name, intro)}<nav class="jump" aria-label="${esc(name)}"><ul class="chips">${groups.map(g => `<li><a href="#${g.slug}">${esc(g.name)}</a></li>`).join('')}</ul></nav></section>
${groups.map(g => `<section class="wrap sec grp" id="${g.slug}" aria-labelledby="${g.slug}-h"><div class="sec-h"><h2 class="h" id="${g.slug}-h">${esc(g.name)}</h2><p class="muted">${cTitle(g.items.length)}</p></div>${grid(inStockFirst(g.items))}</section>`).join('')}${faqHtml}`
});

page({
  url: '/collections/', title: `Collections: ${COMP} Men's Unstitched Fabric`, desc: `ENZO collections of ${COMP} men's unstitched fabric: ${qualities.map(q => q.name).join(', ')}. ${from(products)}`,
  schema: [crumbLd([['Shop', '/'], ['Collections', '/collections/']])],
  body: `<section class="wrap sec">${head([['Shop', '/'], ['Collections', '/collections/']], COMP, 'Collections', `Every ENZO fabric is a ${COMP}, so we group it by line rather than by fibre. Each collection is one fabric in its own range of shades.`)}${tileList(tiles)}</section>
<section class="wrap sec coll-l">${qualities.map(q => `<div class="coll-i"><h2 class="h"><a href="${q.url}">${esc(q.name)}</a></h2><p>${esc(introOf(q))}</p><p class="muted">${cTitle(q.items.length)} · ${from(q.items)}</p></div>`).join('')}</section>${faqHtml}`
});
page({
  url: '/collections/all/', title: `All Fabrics: ${COMP} Men's Unstitched Fabric`, desc: `${about('Shop all').intro || `Every ENZO men's unstitched fabric, all ${COMP}.`} ${from(products)}`,
  schema: [crumbLd([['Shop', '/'], ['All Fabrics', '/collections/all/']]), listLd(products)],
  body: `<section class="wrap sec">${head([['Shop', '/'], ['All Fabrics', '/collections/all/']], COMP, 'All Fabrics', about('Shop all').intro, products.length)}${filterChips('/collections/all/')}${grid(inStockFirst(products), { eager: 2 })}</section>${faqHtml}`
});
qualities.forEach(q => page({
  url: q.url, title: `${q.name} Collection: ${COMP} Men's Unstitched Fabric`, desc: `${introOf(q)} ${from(q.items)}`,
  schema: [crumbLd([['Shop', '/'], ['Collections', '/collections/'], [q.name, q.url]]), listLd(q.items)],
  body: `<section class="wrap sec">${head([['Shop', '/'], ['Collections', '/collections/'], [q.name, q.url]], q.season ? `${COMP} · ${q.season}` : COMP, q.name, introOf(q), q.items.length)}${filterChips(q.url)}${grid(inStockFirst(q.items), { eager: 2 })}</section>${faqHtml}`
}));
groupedPage({ url: '/collections/by-shade/', name: 'By Shade', title: `${COMP} Men's Fabric by Shade`, desc: `ENZO ${COMP} men's unstitched fabric by shade: ${families.map(f => f.name.toLowerCase()).join(', ')}. ${from(products)}`, intro: 'Every shade we stock, grouped into neutrals, earth tones and deeper hues.', groups: families });
if (seasons.length) groupedPage({ url: '/collections/by-season/', name: 'By Season', title: `${COMP} Men's Fabric by Season`, desc: `ENZO ${COMP} men's unstitched fabric by season. ${from(seasons.flatMap(s => s.items))}`, intro: `Our fabric grouped by the season it suits: ${qualities.filter(q => q.season).map(q => `${q.name} for ${q.season === 'Four Season' ? 'all four seasons' : q.season.toLowerCase()}`).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, groups: seasons });
colours.forEach(c => page({
  url: c.url, title: about(c.name).title, desc: `${about(c.name).intro} ${from(c.items)}`,
  schema: [crumbLd([['Shop', '/'], ['By Shade', '/collections/by-shade/'], [c.colour, c.url]]), listLd(c.items)],
  body: `<section class="wrap sec">${head([['Shop', '/'], ['By Shade', '/collections/by-shade/'], [c.colour, c.url]], COMP, c.colour, about(c.name).intro, c.items.length)}${grid(inStockFirst(c.items), { eager: 2 })}</section>${faqHtml}`
}));
// old collection addresses: a forwarding page, so saved links, ads and search results still land on the right collection
MOVED.forEach((to, fromUrl) => out(fromUrl, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moved | ENZO Textiles</title><meta name="robots" content="noindex"><link rel="canonical" href="${S.site}${to}"><meta http-equiv="refresh" content="0; url=${to}"></head><body><p><a href="${to}">This collection has moved. Continue</a></p></body></html>`));

/* ---------- local page: men's unstitched fabric in Lahore (for local searches; facts only from the admin data and the info pages) ---------- */
{
  const url = '/mens-unstitched-fabric-lahore/', inStock = products.filter(p => p.status === 'available');
  const B = S.bespoke && S.bespoke.enabled !== false ? S.bespoke : null;
  const lqa = [
    ['Where can I buy men\'s unstitched fabric in Lahore?', `Here, from ENZO Textiles, a Lahore textile business since 1996. Pick a piece online, reserve it on WhatsApp and we arrange delivery or pickup in Lahore once you have paid.`],
    MO ? ['How is the fabric sold?', `By the metre, from ${lowest}. Most shalwar kameez suits need about 4 m, depending on your size and the cut, so send us your measurements on WhatsApp before you pay.`] : ['How much is a suit piece?', `Pieces start at ${money(Math.min(...products.map(p => p.price_pkr)))} for 4 m of unstitched fabric. Whether that is enough depends on your size and the cut, so send us your measurements on WhatsApp before you pay.`],
    ['How do I pay?', `By ${payBy}, after we confirm on WhatsApp that the piece is yours. We hold a confirmed piece for ${S.hold_hours} hours.`],
    ...(B ? [['Can you stitch it for me?', `Yes. We stitch to your own measurements in Lahore, from ${money(Math.min(B.standard_price, B.designer_price))} a suit plus the fabric.`]] : [])
  ];
  page({
    url, title: "Men's Unstitched Fabric in Lahore", desc: `Men's unstitched shalwar kameez fabric from ENZO Textiles, Lahore. ${inStock.length} ${MO ? 'colours' : 'pieces'} in stock from ${lowest}. Reserve on WhatsApp, delivery or pickup in Lahore.`,
    schema: [crumbLd([['Shop', '/'], ['Lahore', url]]), { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: inStock.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${S.site}/products/${p.slug}/` })) },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: lqa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }],
    body: `<!-- SECTION: intro -->
<section class="wrap sec">${crumbs([['Shop', '/'], ['Lahore', url]])}<p class="eyebrow">${COMP}</p><h1 class="h big-h">Men's unstitched fabric in Lahore</h1>
<p class="intro">Shalwar kameez and suiting fabric from ENZO Textiles, a Lahore textile business since 1996. We finish it from our own greige and sell it direct, ${MO ? 'by the metre' : 'by the whole 4 m piece'}, from ${lowest}.</p>
<p class="lq-a"><a class="btn" href="/collections/all/">Shop now</a><a class="btn ghost" href="https://wa.me/${S.whatsapp}?text=${encodeURIComponent('Hi ENZO, I am in Lahore and would like to see your fabric.')}">Ask on WhatsApp</a></p></section>
<!-- SECTION: in stock now -->
<section class="wrap sec"><div class="sec-h"><div><h2 class="h">In stock now</h2><p class="sec-intro">${MO ? `${inStock.length} ${inStock.length === 1 ? 'shade' : 'shades'}, sold by the metre.` : `${inStock.length} pieces, each sold whole to one buyer.`}</p></div><a class="t-learn" href="/collections/all/">Shop all</a></div>${grid(inStock)}</section>
<!-- SECTION: ordering in Lahore -->
<section class="how"><div class="wrap"><h2 class="h">Ordering in Lahore</h2><ol><li><b>Reserve</b>Pick your piece and send the request on WhatsApp.</li><li><b>Pay by ${payBy}</b>We confirm the piece is yours, then you transfer and send the screenshot.</li><li><b>Delivery or pickup</b>We arrange delivery or pickup in Lahore once payment is confirmed.</li></ol></div></section>
<!-- SECTION: local questions -->
<section class="wrap sec faq"><h2 class="h">Questions</h2>${lqa.map(([q, a], i) => `<div class="t-acc" data-open="false"><button type="button" class="t-acc-head" aria-expanded="false" aria-controls="lq${i}">${esc(q)}<span class="t-acc-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 6.5L8 10.5L12 6.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span></button><div class="t-acc-panel" id="lq${i}" role="region"><div class="t-acc-panel-inner"><p>${esc(a)}</p></div></div></div>`).join('')}</section>`
  });
}

/* ---------- products ---------- */
products.forEach(p => {
  const url = `/products/${p.slug}/`;
  const same = products.filter(x => x.article && x.article === p.article);
  // more fabric: one shade from each other collection first, then more shades, in stock only
  const key = x => x.article || x.slug, others = products.filter(x => x !== p && x.status === 'available' && key(x) !== key(p));
  const more = [...others.filter((x, i, a) => a.findIndex(y => tierOf(y).slug === tierOf(x).slug) === i), ...others].filter((x, i, a) => a.indexOf(x) === i).slice(0, 4);
  const sp = specOf(p), length = p.length_m ? p.length_m + ' m' : sp.length;
  const fabric = fibreText(sp.fibre || ''), tier = qualities.find(q => q.slug === tierOf(p).slug), trail = [['Shop', '/'], ['Collections', '/collections/'], [tier.name, tier.url], [p.title, url]];
  const rows = [fabric ? ['Fabric', fabric] : null, ['Collection', tier.name], sp.weave ? ['Weave', sp.weave] : null, p.finish ? ['Finish', p.finish] : null, ['Colour', p.colour], sp.width ? ['Width', sp.width] : null, length ? ['Piece length', length] : null, p.pieces && p.status === 'available' ? ['In stock', p.pieces + (p.pieces === 1 ? ' piece' : ' pieces')] : null, ['Article code', p.code]].filter(Boolean);
  const care = sp.care ? sp.care.split(/\s*[;\n]\s*/).filter(Boolean) : [];
  const material = sp.blend && sp.fibre ? `${sp.fibre}, ${sp.blend}` : sp.fibre || about(p.quality).material;
  page({
    url, title: p.seo_title || `${p.title} Men's Unstitched Fabric`, desc: p.seo_desc || `${p.title}: ${about(p.quality).kind || p.quality + ' fabric'}. ${money(unitPrice(p))}${aMetre}. Reserve on WhatsApp and pay by ${payBy}.`, image: p.og, price: unitPrice(p), photos: p.images.map(i => S.site + i.src),
    schema: [crumbLd(trail), { '@context': 'https://schema.org', '@type': 'Product', name: `${p.title} Men's Unstitched Fabric`, brand: { '@type': 'Brand', name: 'ENZO Textiles' }, ...(p.article ? { inProductGroupWithID: slugify(p.article) } : {}), ...(material ? { material } : {}), audience: { '@type': 'PeopleAudience', suggestedGender: 'male' }, sku: p.code, description: p.description, color: p.colour, category: `Men's unstitched fabric > ${COMP} > ${tier.name}`, additionalProperty: [...rows.filter(([a]) => ['Weave', 'Finish', 'Width', 'Piece length'].includes(a)).map(([name, value]) => ({ '@type': 'PropertyValue', name, value })), ...(care.length ? [{ '@type': 'PropertyValue', name: 'Care', value: care.join('; ') }] : [])], image: p.images.map(i => S.site + i.src), offers: { '@type': 'Offer', url: S.site + url, priceCurrency: 'PKR', price: unitPrice(p), ...(MO ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: unitPrice(p), priceCurrency: 'PKR', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MTR' } } } : {}), itemCondition: 'https://schema.org/NewCondition', seller: { '@id': S.site + '/#store' }, hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', merchantReturnLink: S.site + '/pages/returns/' }, availability: 'https://schema.org/' + (p.status === 'available' ? 'InStock' : p.status === 'sold' ? 'SoldOut' : 'OutOfStock') } }],
    body: `<section class="wrap prod"><div class="gal">${p.images.map((im, i) => img(im, (p.images.length >= 3 ? [`${p.title} fabric made up as a shalwar kameez, on a model`, `${p.title} fabric close-up`, `${p.title}, folded piece`] : [`${p.title}, ${p.quality} fabric`, `${p.title}, folded piece`])[Math.min(i, p.images.length >= 3 ? 2 : 1)], { eager: !i, sizes: '(min-width:900px) 50vw, 100vw' })).join('')}${p.video ? video(p.video) : ''}</div>
<div class="info">${crumbs(trail)}<h1 class="h big-h">${esc(isOne(p) ? p.article : p.title)}</h1><p class="price"><span data-price="${p.slug}">${money(unitPrice(p))}</span>${aMetre}${isOne(p) ? '' : ` <span class="badge in${p.status === 'sold' ? ' so' : ''}" data-status="${p.slug}">${label[p.status]}</span>`}</p>
<p>${esc(p.description)}</p>${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}
${isOne(p) ? `<p class="sw-l">Colour: <b>${esc(p.colour)}</b> <span class="badge in${p.status === 'sold' ? ' so' : ''}" data-status="${p.slug}">${label[p.status]}</span></p>` : ''}${same.length > 1 ? `<ul class="sw" aria-label="Colours">${same.map(x => `<li><a href="/products/${x.slug}/" style="background:${x.colour_hex}"${x === p ? ' aria-current="page"' : ''} title="${esc(x.colour)}"><span>${esc(x.colour)}</span></a></li>`).join('')}</ul>` : ''}
<dl>${rows.map(([a, b]) => `<div><dt>${a}</dt><dd${a === 'In stock' ? ' data-pieces' : ''}>${a === 'Colour' && colours.some(c => c.colour === b) ? `<a href="${colours.find(c => c.colour === b).url}">${esc(b)}</a>` : a === 'Collection' ? `<a href="${tier.url}">${esc(b)}</a>` : esc(b)}</dd></div>`).join('')}</dl>${care.length ? `<div class="care"><h2>Care</h2><ul>${care.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
${makeOptions(p)}<div class="buy-go"><button type="button" class="btn" data-add="${p.slug}" data-go="piece"${p.status === 'available' ? '' : ' disabled'}>${p.status === 'available' ? 'Add to bag' : label[p.status]}</button>${BSP_ON && p.status === 'available' ? ['standard', 'designer'].map(k => `<a class="btn" data-go="${k}" data-bsp="${p.slug}" href="/account/#bespoke/new_${p.slug}_${k}">${k === 'designer' ? 'Continue to design and measurements' : 'Continue to measurements'}</a>`).join('') : ''}</div>${p.status === 'available' ? `<ul class="buy-n"><li>${HOLD_NOTE}</li><li>${SEND_NOTE}</li></ul>` : ''}
${p.status === 'available' ? '' : `<a class="btn notify" href="${esc(wa(`Hi ENZO, please message me when ${p.title} (${p.code}) is back in stock.`))}" target="_blank" rel="noopener">Message me when it's back</a>`}<a class="btn ghost" href="${esc(wa(`Hi ENZO, I have a question about ${p.title} (${p.code}).`))}" target="_blank" rel="noopener">Ask on WhatsApp</a>${ACCOUNTS ? `<p class="save-l"><a href="/account/save/?slug=${p.slug}">Save to my collection</a>${BSP_ON && p.status !== 'available' ? ` · <a href="/bespoke/">About ENZO Bespoke</a>` : BSP_ON ? ` · <a href="/bespoke/">How bespoke tailoring works</a>` : ''}</p>` : ''}
<p class="note">Payment is by ${payBy}. Colours can look slightly different on screen and between dye lots.${length ? '' : ' Ask us for the piece length before you pay.'}</p></div></section>
<div class="sticky-buy" data-sticky="${p.slug}" hidden><span><b>${esc(p.title)}</b><span><span data-price="${p.slug}">${money(unitPrice(p))}</span>${aMetre}</span></span><button type="button" class="btn" data-sticky-add>Add to bag</button></div>
<section class="wrap sec"><div class="sec-h"><h2 class="h">More fabric</h2><a href="/collections/all/">All Fabrics</a></div>${grid(more, { row: true })}</section>`
  });
});

/* ---------- bag ---------- */
page({
  url: '/bag/', index: false, title: 'Reserve your pieces', desc: 'Reserve your fabric and pay by Raast.',
  ...(ACCOUNTS ? { csp: CSP_AUTH, head: authHead() + `\n<script type="module" src="/acct/reserve.js?v=${V}"></script>` } : {}),
  body: `<section class="wrap sec narrow"><h1 class="h big-h">Reserve your fabric</h1>${ACCOUNTS ? '<p class="note">Reserving needs a free ENZO account with a confirmed email. It takes one minute, and your reservation then shows in My account.</p>' : ''}<div id="checkout" data-wa="${S.whatsapp}" data-hold="${S.hold_hours}" data-raast-title="${esc(S.raast.account_title)}" data-raast-id="${esc(S.raast.raast_id)}" data-pay-by="${payBy}" data-bank="${esc(JSON.stringify(bankRows))}"><div data-bag></div>
<form id="reserve" hidden novalidate><label>Your name<input name="name" autocomplete="name" maxlength="80" required placeholder="e.g. Ali Khan"></label><label>WhatsApp number<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="0300 1234567" required></label><label>City<input name="city" autocomplete="address-level2" maxlength="60" required placeholder="e.g. Lahore"></label>
<fieldset><legend>How will you get it?</legend><label><input type="radio" name="get" value="Delivery" checked> Delivery</label><label><input type="radio" name="get" value="Pickup"> Pickup in Lahore</label></fieldset>
<label data-address>Delivery address <span class="muted">(optional, or send it on WhatsApp)</span><textarea name="address" autocomplete="street-address" maxlength="400" rows="2" placeholder="House, street and area"></textarea></label>
<div class="code" data-live hidden><label>Voucher or discount code <span class="muted">(optional)</span><input name="code" autocomplete="off" autocapitalize="characters" maxlength="30" placeholder="e.g. EID10"></label><button type="button" class="btn ghost" data-apply>Apply code</button></div>
<div data-quote aria-live="polite"></div>
<p class="err" role="alert"></p><button type="submit" class="btn">Reserve on WhatsApp</button><p class="note">We check the stock, then open WhatsApp with your request filled in. Press send there so we receive it. You pay only after we confirm.</p></form></div><noscript>Please <a href="https://wa.me/${S.whatsapp}">message us on WhatsApp</a> to reserve.</noscript></section>`
});

/* ---------- info pages ---------- */
const text = (slug, title, desc, html) => page({ url: `/pages/${slug}/`, title, desc, body: `<article class="wrap sec narrow prose"><h1 class="h big-h">${title}</h1>\n${html}</article>` });
text('about', 'About', `The retail shop of ENZO Textiles, Lahore: men's unstitched fabric finished from our own greige and sold direct, by the ${MO ? 'metre' : 'whole piece'}.`, '<p>This is the retail shop of ENZO Textiles, part of Humayun Ibrahim Textile, a textile business in Lahore since 1996.</p><p>The pieces here are finished from greige fabric we supply ourselves and sold to you direct, with no wholesaler or retailer in between.</p><p>Each product page lists only what we have checked. If a detail is not listed, ask us and we will check it on the piece.</p>' + (MO ? '<p>Fabric is sold by the metre and cut to the length you order.</p>' : '<p>Each piece is sold whole, to one buyer.</p>'));
text('payment-delivery', 'Payment & delivery', 'Pay for ENZO men\'s unstitched fabric by Raast after we confirm your piece on WhatsApp. Confirmed pieces are held 24 hours. Delivery or pickup in Lahore.', `<h2>Payment</h2><p>We accept payment by ${payBy} only. Send your reservation on WhatsApp and wait for us to confirm the piece. Then transfer the full amount and send us the screenshot.</p>${bankRows.length ? `<ul class="bank">${bankRows.map(([a, b]) => `<li>${a}: <b>${esc(b)}</b></li>`).join('')}</ul>` : ''}<p>We hold a confirmed piece for ${S.hold_hours} hours. If it is not paid for by then, it goes back on sale.</p><h2>Delivery and pickup</h2><p>We arrange delivery or pickup in Lahore after your payment is confirmed. The delivery charge is shown when you reserve, or agreed with you on WhatsApp before dispatch.</p>`);
text('returns', 'Returns', 'Fabric damaged or not the piece you reserved? Send photos on WhatsApp before you cut, wash or stitch it, and we will agree a replacement or refund.', '<p>If your piece is damaged or is not the one you reserved, send us photos on WhatsApp before you cut, wash or stitch it. We will agree a replacement or refund with you.</p><p>Not sure about a colour? Ask us for more photos before you pay.</p>');
text('privacy', 'Privacy', 'What this shop does with your details, including the visit records it keeps.', '<p>Your bag is saved on your own device. When you reserve, your name, phone, city and address are saved with your order so we can handle it, and are put into a WhatsApp message for you to send. Messages from the contact form are saved the same way.</p><h2>Visits to this shop</h2><p>When you open a page on this shop, we record the page, the time, the site you came from, your IP address, the country, region and city that your IP address points to, and the type of device, operating system and browser you use. The place comes from your IP address through our hosting provider, Cloudflare. We do not use your device&rsquo;s location.</p><p>We use this to see where our customers are, which pages they use, and to spot misuse of the shop. We do this because we have a legitimate interest in running and protecting the shop.</p><p>Only the shop owner can see these records. They are stored with Cloudflare and deleted after 90 days. We do not sell them, share them for advertising, or use them to contact you.</p><p>If your browser sends a Do Not Track or Global Privacy Control signal, we record nothing about your visit. No cookies are used for any of this.</p><h2>Your rights</h2><p>You can ask us what we hold about you, ask us to correct or delete it, or object to the visit records. Email ' + S.email + ' or message us on WhatsApp at ' + S.phone_display + '. If you are in the UK or the EU and are unhappy with our answer, you can complain to your data protection authority.</p><p>This site uses no advertising or tracking cookies.</p>');
text('terms', 'Terms', MO ? 'How reserving and buying ENZO fabric works: confirmed on WhatsApp, prices in PKR a metre, cut to the length you order.' : 'How reserving and buying ENZO fabric works: confirmed on WhatsApp, prices in PKR for the whole piece, sold whole unless offered by the metre.', MO ? `<p>An order is reserved once we confirm it on WhatsApp, and sold once we confirm your payment. If two people ask for the last metres of a shade, the first confirmed request gets them.</p><p>Prices are in Pakistani rupees a metre. We cut the length you order from one roll.</p><p>Shade can vary slightly between dye lots and on different screens. Ask for photos before you pay if the exact shade matters.</p>` : `<p>A piece is reserved once we confirm it on WhatsApp, and sold once we confirm your payment. If two people ask for the same piece, the first confirmed request gets it.</p><p>Prices are in Pakistani rupees for the whole piece. Pieces are sold whole and not cut, unless the product page offers sale by the metre.</p><p>Shade can vary slightly between dye lots and on different screens. Ask for photos before you pay if the exact shade matters.</p>`);
text('contact', 'Contact', 'Ask ENZO Textiles about a fabric, colour or order. Message us on WhatsApp, email or Instagram.', `<p>WhatsApp: <a href="https://wa.me/${S.whatsapp}">${S.phone_display}</a></p><p>Email: <a href="mailto:${S.email}">${S.email}</a></p><p>Instagram: <a href="${insta}">@${S.instagram}</a></p>
<form id="ask" data-live hidden novalidate><h2>Send us a message</h2><label>Your name<input name="name" autocomplete="name" maxlength="80" required placeholder="e.g. Ali Khan"></label><label>WhatsApp number<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="0300 1234567" required></label><label>Fabric you are asking about <span class="muted">(optional)</span><input name="product" maxlength="120" placeholder="e.g. Moses Navy"></label><label>Message<textarea name="message" maxlength="1500" rows="4" required placeholder="e.g. Do you have two pieces of this shade?"></textarea></label><p class="err" role="alert"></p><button class="btn">Send message</button><p class="note">We reply on WhatsApp.</p></form>`);
page({ url: '/offline/', index: false, title: 'You are offline', desc: 'No internet connection.', body: '<section class="wrap sec narrow"><h1 class="h big-h">You are offline</h1><p>This page has not been saved on your phone yet. Pages you opened before still work. Connect to the internet to see current prices and stock, and to reserve.</p><a class="btn" href="/">Try again</a></section>' });
page({ url: '/404.html', index: false, title: 'Page not found', desc: 'This page does not exist.', body: '<section class="wrap sec narrow"><h1 class="h big-h">Page not found</h1><p>The piece may have been sold or the link is old.</p><a class="btn" href="/collections/all/">Shop all</a></section>' });

/* ---------- customer accounts and ENZO Bespoke ---------- */
if (ACCOUNTS) {
  const acctHead = authHead() + `\n<script type="application/json" id="m-config">${JSON.stringify({ units: MEASURE.units, methods: MEASURE.methods, fits: MEASURE.fits, fields: MEASURE.fields }).replace(/</g, '\\u003c')}</script>\n<script type="module" src="/acct/account.js?v=${V}"></script>`;
  const acct = (url, pg, title, desc) => page({ url, index: false, title, desc, csp: CSP_AUTH, head: acctHead,
    body: `<div id="acct" data-page="${pg}" data-wa="${S.whatsapp}"><section class="wrap sec narrow"><p class="muted">Loading your account…</p></section></div><noscript><section class="wrap sec narrow"><p>Your ENZO account needs JavaScript. You can still <a href="https://wa.me/${S.whatsapp}">order on WhatsApp</a>.</p></section></noscript>` });
  acct('/account/', 'home', 'My account', 'Your ENZO orders, measurements and bespoke tailoring.');
  acct('/account/settings/', 'settings', 'Account settings', 'Your ENZO profile, addresses and sign-in.');
  acct('/account/login/', 'login', 'Sign in', 'Sign in to your ENZO account.');
  acct('/account/register/', 'register', 'Create an account', 'Register with ENZO Textiles to save your measurements and order bespoke tailoring.');
  acct('/account/forgot/', 'forgot', 'Reset your password', 'Reset the password for your ENZO account.');
  acct('/account/verify/', 'verify', 'Confirm your email', 'Confirm the email address of your ENZO account.');
  acct('/account/save/', 'save', 'Save to my collection', 'Save fabric to your ENZO collection.');

  // public page about the service. Prices come from the admin panel (exported hourly), never typed into the code.
  const B = S.bespoke || null, pk = (k, name, tag) => `<div class="pkg"><p class="eyebrow">${tag}</p><h3>${name}</h3>${B ? `<p class="pkg-p">${money(B[k + '_price'])} <span>per suit, plus the fabric</span></p><ul>${(B[k + '_includes'] || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}</div>`;
  const steps = [['Choose your fabric', MO ? 'Pick an ENZO fabric that is in stock. About 4 m makes one shalwar kameez.' : 'Pick an ENZO fabric that is in stock. One 4 m piece makes one shalwar kameez.'], ['Choose your tailoring', 'Standard custom tailoring, or designer tailoring with your choice of collar and cuff.'], ['Give your measurements', 'Measure yourself with our illustrated guide, or measure a kameez that already fits you. Save them for next time, and for your family.'], ['We check, then stitch', 'ENZO confirms the fabric and your measurements on WhatsApp before cutting. Follow each stage in your account until it is delivered.']];
  page({
    url: '/bespoke/', title: 'Bespoke Shalwar Kameez Tailoring', desc: `ENZO Bespoke: choose ENZO fabric and have your shalwar kameez stitched to your own measurements in Lahore.${B ? ` Tailoring from ${money(Math.min(B.standard_price, B.designer_price))} a suit.` : ''}`,
    schema: B ? [{ '@context': 'https://schema.org', '@type': 'Service', name: 'ENZO Bespoke tailoring', serviceType: 'Custom shalwar kameez tailoring', provider: { '@id': S.site + '/#store' }, areaServed: 'PK', offers: [['standard', 'Standard custom tailoring'], ['designer', 'Designer custom tailoring']].map(([k, n]) => ({ '@type': 'Offer', name: n, price: B[k + '_price'], priceCurrency: 'PKR' })) }] : [],
    body: `<section class="bsp-hero" data-enter><div class="wrap bsp-g"><div><p class="ed-k">ENZO Bespoke</p><h1 class="ed-h"><span class="ed-l">Your fabric.</span> <span class="ed-l">Your measurements.</span></h1>
<p class="ed-lead">Choose an ENZO fabric and we stitch your shalwar kameez to your own measurements in Lahore. Save your measurements once, then order again in a few taps.</p>
${B && B.enabled === false ? '<p class="note">Bespoke orders are paused for now. Message us on WhatsApp for stitching.</p>' : `<div class="ed-a"><a class="btn" href="#tailor">Choose a fabric</a><a class="btn ghost" href="/account/#bespoke/new">Start from my account</a></div>`}</div>
<figure class="ed-m"><img src="${fp('/images/products/moses-black/1.webp')}" alt="Model in a black shalwar kameez of Moses fabric, in a brick courtyard (AI-generated photo)" width="1440" height="1800" fetchpriority="high"></figure></div></section>
<section class="wrap sec bsp">${B && B.enabled === false ? '' : `<h2 class="h">Two ways to have it made</h2><div class="pk2">${pk('standard', 'Standard custom tailoring', 'Package A')}${pk('designer', 'Designer custom tailoring', 'Package B')}</div>`}
<ol class="bsp-steps">${steps.map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join('')}</ol>
<p class="note">Your measurements are private to your account. Each order keeps its own copy, so it is stitched exactly as you sent it.</p></section>
${B && B.enabled === false ? '' : `<section class="wrap sec" id="tailor"><div class="sec-h"><div><h2 class="h">Choose a fabric to tailor</h2><p class="sec-intro">Every piece in stock can be stitched. Open one and choose Standard or Designer tailoring.</p></div></div>${grid(products.filter(p => p.status === 'available'), { eager: 2 })}</section>`}`
  });
}

/* ---------- data and search-engine files ---------- */
out('/products.json', JSON.stringify(products.map(p => ({ slug: p.slug, code: p.code, title: p.title, quality: p.quality, colour: p.colour, price: p.price_pkr, status: p.status, image: p.images[0].small || p.images[0].src }))));
// what the quick view needs besides live stock (which always comes from /api/stock): colours, photos, lengths and notes
out('/shades.json', JSON.stringify({
  cuts: CUTS, hold: HOLD_NOTE, send: SEND_NOTE, wa: S.whatsapp, tailor: BSP_ON ? (BSP ? Math.min(Number(BSP.standard_price) || 0, Number(BSP.designer_price) || 0) : 0) : null,
  shades: products.map(p => ({ slug: p.slug, group: isOne(p) ? p.article : '', name: isOne(p) ? p.article : p.title, colour: p.colour, hex: p.colour_hex, spec: shortSpec(p), len: Number(p.length_m) || 4, drawn: p.images[0].src.endsWith('/weave.svg'), pair: !/velvet|pure wool/i.test(`${p.quality} ${p.article || ''} ${p.title}`) }))
}));
out('/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${pages.map(u => `<url><loc>${u.url}</loc>${u.photos.map(i => `<image:image><image:loc>${i}</image:loc></image:image>`).join('')}</url>`).join('\n')}\n</urlset>\n`);
// Google Merchant Center feed (see scripts/merchant-feed.js)
const merchant = require('./merchant-feed').merchantFeed(products, S, specOf);
out('/google-merchant-feed.xml', merchant.feed);
if (merchant.skipped.length) console.log(`Left out of the Google Merchant feed:\n- ${merchant.skipped.join('\n- ')}`);
out('/version.txt', (process.env.DATA_VERSION || 'local') + '\n');
// AI search and answer engines that cite and link to pages are named, so they stay allowed
// whatever the hosting provider adds above this file.
const aiSearch = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User', 'DuckAssistBot', 'Applebot', 'Bingbot', 'Googlebot'];
out('/robots.txt', `User-agent: *\nAllow: /\nDisallow: /api/\n\n# AI search and answer engines that cite and link to pages: allowed by name.\n${aiSearch.map(a => `User-agent: ${a}`).join('\n')}\nAllow: /\nDisallow: /api/\n\nSitemap: ${S.site}/sitemap.xml\n`);
// llms.txt: a plain summary for AI answer engines, rebuilt with the live stock on every deploy.
{
  const plain = t => String(t || '').replace(/&amp;/g, '&').replace(/&rsquo;/g, "'").replace(/&[a-z]+;/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const line = u => `- [${plain(u.title)}](${u.url})${u.desc ? ': ' + plain(u.desc) : ''}`;
  const isP = u => u.url.includes('/products/'), isC = u => u.url.includes('/collections/') || u.url.includes('-lahore/'), isPg = u => u.url.includes('/pages/') || u.url.includes('/bespoke/');
  const stock = products.filter(p => p.status === 'available');
  out('/llms.txt', `# ENZO Textiles Shop

> The retail shop of ENZO Textiles, a Lahore textile business since 1996. It sells men's unstitched fabric (shalwar kameez and suiting cloth) made by ENZO, one piece at a time, at direct mill prices, with delivery across Pakistan. Buyers reserve a piece on WhatsApp, pay by ${payBy}, then ENZO arranges delivery or pickup. Wholesale and export buyers go to https://enzolhr.com.

Key facts:
- Seller: ENZO Textiles, ENZO Tower, Plot 17, Main Westwood Road, Westwood Colony, Lahore, Pakistan.
- Contact: ${S.email}, WhatsApp +${S.whatsapp}.
- Pieces in stock right now: ${stock.length} of ${products.length}. Prices are in Pakistani rupees (PKR) and stock changes, so quote the product page, not this file.

## Collections
${pages.filter(isC).map(line).join('\n')}

## Fabrics
${pages.filter(isP).map(line).join('\n')}

## Buying and policies
${pages.filter(isPg).map(line).join('\n')}

## Optional
- [Shop home](${S.site}/)
- [ENZO Textiles wholesale and manufacturing](https://enzolhr.com/)
`);
}
out('/site.webmanifest', JSON.stringify({
  id: '/', name: 'ENZO Textiles Shop', short_name: 'ENZO', description: "Men's unstitched fabric from ENZO Textiles, Lahore. Reserve a piece and pay by Raast.",
  start_url: '/?source=app', scope: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#0A0A0A', categories: ['shopping'], lang: 'en',
  icons: [...[192, 512].map(n => ({ src: `/img/favicon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })), ...[192, 512].map(n => ({ src: `/img/maskable-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'maskable' }))],
  shortcuts: [['Shop all fabric', '/collections/all/'], ['My bag', '/bag/'], ...(ACCOUNTS ? [['My account', '/account/']] : []), ['Bespoke tailoring', '/bespoke/']].map(([name, url]) => ({ name, url, icons: [{ src: '/img/favicon-192.png', sizes: '192x192', type: 'image/png' }] }))
}));

/* Service worker: the shop works as an installed app and shows the last pages seen when offline.
   It never touches the shop server (/api), the admin (/secure-admin-portal) or account pages (/account, /acct):
   those always go straight to the network, so no personal data, prices or stock are ever served from a cache. */
out('/sw.js', `const V = '${V}', CORE = 'enzo-core-' + V, PAGES = 'enzo-pages', ASSETS = 'enzo-assets';
const PRECACHE = ['/', '/offline/', '/styles.css?v=${V}', '/shop.js?v=${V}', '/fonts/figtree.woff2', '/fonts/fraunces.woff2', '/img/logo.webp', '/img/favicon-192.png'];
const SKIP = path => ['api', 'secure-admin-portal', 'account', 'acct'].includes(path.split('/')[1]);
self.addEventListener('install', e => { e.waitUntil(caches.open(CORE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('enzo-core-') && k !== CORE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
const trim = async (name, max) => { const c = await caches.open(name), ks = await c.keys(); for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]); };
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || SKIP(u.pathname) || u.pathname === '/products.json') return;
  if (r.mode === 'navigate') {   // pages: always try the network first, so prices and stock are current
    e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(PAGES).then(c => c.put(r, copy)).then(() => trim(PAGES, 40)); } return res; })
      .catch(() => caches.match(r).then(hit => hit || caches.match('/offline/'))));
    return;
  }
  if (['css', 'js', 'woff2', 'webp', 'png', 'jpg', 'svg', 'ico', 'vtt'].includes(u.pathname.split('.').pop())) {   // files: from the cache, refreshed in the background
    e.respondWith(caches.match(r).then(hit => {
      const net = fetch(r).then(res => { if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(ASSETS).then(c => c.put(r, copy)).then(() => trim(ASSETS, 150)); } return res; });
      return hit || net;
    }));
  }
});
`);
console.log(`Built ${pages.length} pages, ${products.length} products.`);
if (pending.size) console.log(`Fabric specs not filled in yet (admin > Homepage & content > Fabric specs):\n- ${[...pending].join('\n- ')}`);
