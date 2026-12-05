/* ENZO shop server. Runs only on shop.enzolhr.com/api/* and shop.enzolhr.com/secure-admin-portal*.
   Everything else on the shop (pages, photos) is still served by GitHub Pages. */
import adminHtml from './admin/index.html';
import adminJs from './admin/app.ui.js';
import adminCss from './admin/app.ui.css';

const ADMIN = '/secure-admin-portal';
const COOKIE = 'enzo_admin';
const SESSION_HOURS = 12;
const STATUSES = ['new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];

class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers }
});
const text = (s, max = 200) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const longText = (s, max = 2000) => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const int = (v, min = 0, max = 1e9) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < min || n > max) throw new Bad(400, 'A number is out of range.'); return n; };
const optInt = (v, min, max) => v === '' || v == null ? null : int(v, min, max);
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const money = n => 'PKR ' + Number(n).toLocaleString('en-US');
const phoneKey = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '92' + d.slice(1); return d; };

async function body(req, max = 20000) {
  if (!(req.headers.get('content-type') || '').includes('application/json')) throw new Bad(415, 'Send JSON.');
  const t = await req.text();
  if (t.length > max) throw new Bad(413, 'That request is too large.');
  try { return JSON.parse(t || '{}'); } catch { throw new Bad(400, 'That request is not valid JSON.'); }
}

/* ---------- settings ---------- */
async function getSettings(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'shop'").first();
  return row ? JSON.parse(row.value) : {};
}
async function salt(env) {
  let row = await env.DB.prepare("SELECT value FROM settings WHERE key = '_salt'").first();
  if (row) return JSON.parse(row.value);
  const s = hex(crypto.getRandomValues(new Uint8Array(16)));
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('_salt', ?)").bind(JSON.stringify(s)).run();
  row = await env.DB.prepare("SELECT value FROM settings WHERE key = '_salt'").first();
  return JSON.parse(row.value);
}

// Same check as scripts/build.js: a mistyped IBAN must never reach a customer.
function checkBank(bank) {
  const iban = String(bank.iban || '').replace(/\s/g, '').toUpperCase();
  const acc = String(bank.account_no || '').replace(/\s/g, '');
  if (iban) {
    const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
    const ok = /^PK\d{2}[A-Z]{4}\d{16}$/.test(iban) && BigInt(digits) % 97n === 1n;
    if (!ok) throw new Bad(400, 'The IBAN is mistyped. Check it against your bank app.');
    if (acc && !iban.endsWith(acc)) throw new Bad(400, 'The IBAN does not end with the account number. Check both.');
  }
  return { name: text(bank.name, 60), account_title: text(bank.account_title, 80), account_no: acc.slice(0, 30), iban };
}

/* ---------- rate limits (salted hash of the address, never the address) ---------- */
async function tooMany(env, req, kind, max, minutes, record = true) {
  const key = kind + ':' + await sha(await salt(env) + (req.headers.get('cf-connecting-ip') || 'local'));
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM limits WHERE key = ? AND at > datetime('now', ?)").bind(key, `-${minutes} minutes`).first();
  if (r.n >= max) return true;
  if (record) await env.DB.prepare('INSERT INTO limits (key) VALUES (?)').bind(key).run();
  if (Math.random() < 0.05) await env.DB.prepare("DELETE FROM limits WHERE at < datetime('now', '-1 day')").run();
  return key;
}

/* ---------- catalogue ---------- */
const imgUrls = im => im.url ? { src: im.url, small: im.small_url || '' } : { src: `/api/img/${im.id}.webp`, small: `/api/img/${im.id}-800.webp` };
const HELD = `(SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status != 'cancelled' AND o.paid_amount = 0)`;
const statusOf = p => p.stock > 0 || (p.price_per_m && p.stock_m >= 1) ? 'available' : p.held ? 'reserved' : 'sold';

async function catalogue(env, all = false) {
  const [prods, imgs] = await env.DB.batch([
    env.DB.prepare(`SELECT p.*, ${HELD} AS held FROM products p ${all ? '' : 'WHERE visible = 1'} ORDER BY sort, id`),
    env.DB.prepare('SELECT id, product_id, tag, pos, url, small_url FROM images ORDER BY pos, id')
  ]);
  return prods.results.map(p => ({ ...p, status: statusOf(p), images: imgs.results.filter(i => i.product_id === p.id).map(i => ({ id: i.id, ...imgUrls(i) })) }));
}

async function exportData(env) {
  const [S, list, banner] = await Promise.all([getSettings(env), catalogue(env), env.DB.prepare("SELECT id, tag, url, small_url FROM images WHERE tag IN ('hero', 'hero-m') ORDER BY id DESC").all()]);
  const hero = banner.results.find(i => i.tag === 'hero'), heroM = banner.results.find(i => i.tag === 'hero-m');
  if (S.hero) { if (hero) S.hero.image = imgUrls(hero).src; if (heroM) S.hero.image_m = imgUrls(heroM).src; }
  return {
    settings: S,
    products: list.map(p => ({
      code: p.code, slug: p.slug, article: p.article || undefined, title: p.title, quality: p.quality, finish: p.finish || undefined, colour: p.colour, colour_hex: p.colour_hex,
      length_m: p.length_m, price_pkr: p.price_pkr, price_per_m: p.price_per_m || undefined, status: p.status, pieces: p.show_stock && p.stock > 0 ? p.stock : undefined,
      description: p.description, note: p.note || undefined, images: p.images.length ? p.images.map(({ src, small }) => ({ src, small })) : undefined
    }))
  };
}

/* ---------- price a bag: used for the live total and again when the order is placed ---------- */
async function quote(env, b) {
  const S = await getSettings(env);
  const want = new Map();
  for (const i of (Array.isArray(b.items) ? b.items : []).slice(0, 30)) {
    const unit = i.unit === 'metre' ? 'metre' : 'piece';
    const k = String(i.slug || '') + '|' + unit;
    const qty = unit === 'metre' ? Math.round(Number(i.qty) * 2) / 2 : Math.round(Number(i.qty) || 1);
    if (Number.isFinite(qty) && qty > 0) want.set(k, (want.get(k) || 0) + qty);
  }
  if (!want.size) throw new Bad(400, 'Your bag is empty.');
  const slugs = [...new Set([...want.keys()].map(k => k.split('|')[0]))];
  const rows = (await env.DB.prepare(`SELECT * FROM products WHERE visible = 1 AND slug IN (${slugs.map(() => '?').join(',')})`).bind(...slugs).all()).results;
  const lines = [], unavailable = [];
  for (const [k, qty] of want) {
    const [slug, unit] = k.split('|'), p = rows.find(r => r.slug === slug);
    if (!p) { unavailable.push({ slug, unit, title: slug }); continue; }
    if (unit === 'metre') {
      if (!p.price_per_m || qty < 1 || qty > 100) { unavailable.push({ slug, unit, title: p.title }); continue; }
      if (qty > p.stock_m) { unavailable.push({ slug, unit, title: p.title, left: p.stock_m }); continue; }
      lines.push({ product_id: p.id, slug, code: p.code, title: p.title, unit, qty, price: p.price_per_m, line_total: Math.round(p.price_per_m * qty) });
    } else {
      if (qty > 20 || qty > p.stock) { unavailable.push({ slug, unit, title: p.title, left: p.stock }); continue; }
      lines.push({ product_id: p.id, slug, code: p.code, title: p.title, unit, qty, price: p.price_pkr, line_total: p.price_pkr * qty });
    }
  }
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  let discount = 0, code = text(b.code, 30).toUpperCase(), codeError = '';
  if (code) {
    const d = await env.DB.prepare("SELECT * FROM discounts WHERE code = ? AND active = 1 AND (starts_at IS NULL OR starts_at <= datetime('now')) AND (ends_at IS NULL OR ends_at > datetime('now')) AND (max_uses IS NULL OR used < max_uses)").bind(code).first();
    if (!d) { codeError = 'That code is not valid.'; code = ''; }
    else if (subtotal < d.min_total) { codeError = `That code needs a total of ${money(d.min_total)} or more.`; code = ''; }
    else discount = d.kind === 'percent' ? Math.floor(subtotal * d.value / 100) : Math.min(d.value, subtotal);
  }
  const method = b.method === 'pickup' ? 'pickup' : 'delivery';
  const city = text(b.city, 60);
  const ship = S.shipping || {};
  let shipping = 0, shippingNote = '';
  if (method === 'pickup') shippingNote = 'Pickup in Lahore';
  else if (ship.free_over && subtotal - discount >= ship.free_over) shippingNote = 'Free delivery';
  else {
    const rate = (ship.rates || []).find(r => r.city && r.city.toLowerCase() === city.toLowerCase());
    const fee = rate ? rate.fee : ship.default_fee;
    if (fee == null || fee === '') shippingNote = 'Delivery charge confirmed on WhatsApp';
    else { shipping = Number(fee); shippingNote = shipping ? 'Delivery' : 'Free delivery'; }
  }
  return { lines, unavailable, subtotal, discount, code, code_error: codeError, method, shipping, shipping_note: shippingNote, total: subtotal - discount + shipping, settings: S };
}

/* ---------- public API ---------- */
async function publicApi(req, env, path) {
  const m = req.method;
  if (path === '/api/stock' && m === 'GET') {
    const list = await catalogue(env);
    return json(list.map(p => ({ slug: p.slug, code: p.code, title: p.title, quality: p.quality, colour: p.colour, price: p.price_pkr, price_per_m: p.price_per_m || 0, status: p.status, max: p.status === 'available' ? Math.min(p.stock, 20) : 0, max_m: p.price_per_m ? p.stock_m : 0, pieces: p.show_stock ? p.stock : undefined, image: p.images[0] ? (p.images[0].small || p.images[0].src) : `/images/products/${p.slug}/weave.svg` })), 200, { 'cache-control': 'public, max-age=20' });
  }
  if (path === '/api/export' && m === 'GET') return json(await exportData(env));
  if (path === '/api/quote' && m === 'POST') {
    const q = await quote(env, await body(req));
    delete q.settings;
    return json(q);
  }
  if (path === '/api/orders' && m === 'POST') return placeOrder(req, env);
  if (path === '/api/enquiry' && m === 'POST') {
    const b = await body(req);
    const name = text(b.name, 80), phone = text(b.phone, 20), message = longText(b.message, 1500);
    if (name.length < 2 || !/^[+0-9][0-9\s-]{8,18}$/.test(phone) || message.length < 3) throw new Bad(400, 'Enter your name, phone and message.');
    if (await tooMany(env, req, 'enquiry', 5, 60) === true) throw new Bad(429, 'Too many messages. Try again later or message us on WhatsApp.');
    await env.DB.prepare('INSERT INTO enquiries (name, phone, product, message) VALUES (?, ?, ?, ?)').bind(name, phone, text(b.product, 120), message).run();
    return json({ ok: true });
  }
  if (path === '/api/hit' && m === 'POST') return hit(req, env);
  const im = path.match(/^\/api\/img\/(\d+)(-800)?\.webp$/);
  if (im && m === 'GET') return image(req, env, Number(im[1]), !!im[2]);
  throw new Bad(404, 'Not found.');
}

async function placeOrder(req, env) {
  const b = await body(req);
  const name = text(b.name, 80), phone = text(b.phone, 20), city = text(b.city, 60), address = longText(b.address, 400), note = longText(b.note, 500);
  if (name.length < 2) throw new Bad(400, 'Enter your name.');
  if (!/^[+0-9][0-9\s-]{8,18}$/.test(phone)) throw new Bad(400, 'Enter a valid phone number.');
  if (city.length < 2) throw new Bad(400, 'Enter your city.');
  if (await tooMany(env, req, 'order', 8, 60) === true) throw new Bad(429, 'Too many orders from this connection. Message us on WhatsApp instead.');
  const q = await quote(env, b);
  if (q.unavailable.length) return json({ error: 'Some pieces in your bag are no longer available.', unavailable: q.unavailable }, 409);
  if (b.code && !q.code) throw new Bad(400, q.code_error || 'That code is not valid.');
  const S = q.settings, hold = Number(S.hold_hours) || 24;
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const ref = `ENZO-${String(d.getUTCFullYear()).slice(2)}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}-` + [...crypto.getRandomValues(new Uint8Array(4))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
  const key = phoneKey(phone);
  const stmts = [
    env.DB.prepare(`INSERT INTO orders (ref, name, phone, city, address, method, note, subtotal, discount_code, discount, shipping, shipping_note, total, hold_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`)
      .bind(ref, name, phone, city, address, q.method, note, q.subtotal, q.code || null, q.discount, q.shipping, q.shipping_note, q.total, `+${hold} hours`),
    ...q.lines.map(l => env.DB.prepare('INSERT INTO order_items (order_id, product_id, code, title, unit, qty, price, line_total) VALUES ((SELECT id FROM orders WHERE ref = ?), ?, ?, ?, ?, ?, ?, ?)').bind(ref, l.product_id, l.code, l.title, l.unit, l.qty, l.price, l.line_total)),
    // stock can never go below zero (CHECK constraint), so two buyers can never get the same last piece
    ...q.lines.map(l => env.DB.prepare(`UPDATE products SET ${l.unit === 'metre' ? 'stock_m = stock_m' : 'stock = stock'} - ?, updated_at = datetime('now') WHERE id = ?`).bind(l.qty, l.product_id)),
    env.DB.prepare(`INSERT INTO customers (phone, name, city, address, orders) VALUES (?, ?, ?, ?, 1) ON CONFLICT(phone) DO UPDATE SET name = excluded.name, city = excluded.city, address = CASE WHEN excluded.address != '' THEN excluded.address ELSE customers.address END, orders = customers.orders + 1, last_at = datetime('now')`).bind(key, name, city, address),
    env.DB.prepare("INSERT INTO order_events (order_id, text) VALUES ((SELECT id FROM orders WHERE ref = ?), 'Placed on the website')").bind(ref)
  ];
  if (q.code) stmts.push(env.DB.prepare('UPDATE discounts SET used = used + 1 WHERE code = ?').bind(q.code));
  try { await env.DB.batch(stmts); }
  catch (e) {
    if (/CHECK|UNIQUE/i.test(String(e.message))) throw new Bad(409, 'Someone reserved a piece in your bag a moment ago. Check your bag and try again.');
    throw e;
  }
  const bank = S.bank && (S.bank.iban || S.bank.account_no) ? [['Bank', S.bank.name], ['Account title', S.bank.account_title], ['Account no', S.bank.account_no], ['IBAN', S.bank.iban]].filter(r => r[1]) : [];
  return json({ ref, lines: q.lines, subtotal: q.subtotal, discount: q.discount, code: q.code, shipping: q.shipping, shipping_note: q.shipping_note, total: q.total, hold_hours: hold, raast: S.raast || {}, bank });
}

async function hit(req, env) {
  const ua = req.headers.get('user-agent') || '';
  if (/bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp/i.test(ua)) return new Response(null, { status: 204 });
  let b; try { b = await body(req, 1000); } catch { return new Response(null, { status: 204 }); }
  const path = text(b.p, 150).split(/[?#]/)[0];
  if (!path.startsWith('/') || path.startsWith(ADMIN)) return new Response(null, { status: 204 });
  let host = ''; try { host = b.r ? new URL(b.r).hostname.replace(/^www\./, '') : ''; } catch {}
  const utm = text(b.s, 40).toLowerCase();
  const pick = s => /google/.test(s) ? 'Google' : /bing/.test(s) ? 'Bing' : /instagram/.test(s) ? 'Instagram' : /facebook|^fb|\.fb\./.test(s) ? 'Facebook' : /whatsapp|wa\.me/.test(s) ? 'WhatsApp' : /tiktok/.test(s) ? 'TikTok' : /youtube/.test(s) ? 'YouTube' : '';
  const source = (utm && (pick(utm) || utm)) || (!host ? 'Direct' : host === 'shop.enzolhr.com' ? 'Inside the shop' : host === 'enzolhr.com' ? 'enzolhr.com' : pick(host) || host).slice(0, 40);
  const device = /ipad|tablet/i.test(ua) ? 'Tablet' : /mobi|android|iphone/i.test(ua) ? 'Phone' : 'Computer';
  const country = (req.cf && req.cf.country) || '??';
  await env.DB.prepare("INSERT INTO visits (day, path, source, country, device, views) VALUES (date('now'), ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET views = views + 1").bind(path, source, country, device).run();
  return new Response(null, { status: 204 });
}

async function image(req, env, id, small) {
  const cache = caches.default, hit = await cache.match(req);
  if (hit) return hit;
  const row = await env.DB.prepare(`SELECT ${small ? 'small' : 'big'} AS b FROM images WHERE id = ?`).bind(id).first();
  if (!row || !row.b) return new Response('Not found', { status: 404 });
  const res = new Response(new Uint8Array(row.b), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
  await cache.put(req, res.clone());
  return res;
}

/* ---------- admin ---------- */
const cookieOf = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).map(c => c.split('=')).find(c => c[0] === name)?.[1] || '';
const sessionCookie = (v, age) => `${COOKIE}=${v}; Path=${ADMIN}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;

async function signedIn(req, env) {
  const t = cookieOf(req, COOKIE);
  if (!/^[a-f0-9]{64}$/.test(t)) return false;
  return !!await env.DB.prepare("SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > datetime('now')").bind(await sha(t)).first();
}

const PAGE_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; style-src-attr 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store'
};

async function adminRoute(req, env, path) {
  if (path === ADMIN) return Response.redirect(new URL(ADMIN + '/', req.url).toString(), 301);
  if (path === ADMIN + '/') return new Response(adminHtml, { headers: { ...PAGE_HEADERS, 'content-type': 'text/html; charset=utf-8' } });
  if (path === ADMIN + '/app.js') return new Response(adminJs, { headers: { ...PAGE_HEADERS, 'content-type': 'text/javascript; charset=utf-8' } });
  if (path === ADMIN + '/app.css') return new Response(adminCss, { headers: { ...PAGE_HEADERS, 'content-type': 'text/css; charset=utf-8' } });
  if (!path.startsWith(ADMIN + '/api/')) throw new Bad(404, 'Not found.');

  const m = req.method, route = path.slice((ADMIN + '/api').length);
  if (m !== 'GET') {
    // only this page may change anything: custom header + same origin
    const origin = req.headers.get('origin');
    if (req.headers.get('x-enzo-admin') !== '1' || (origin && origin !== new URL(req.url).origin)) throw new Bad(403, 'Refused.');
  }
  if (route === '/login' && m === 'POST') return login(req, env);
  if (route === '/logout' && m === 'POST') {
    const t = cookieOf(req, COOKIE);
    if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }
  if (!await signedIn(req, env)) return json({ error: 'Sign in again.', signin: true, configured: !!env.ADMIN_PASSWORD }, 401);
  return adminApi(req, env, route, m);
}

async function login(req, env) {
  if (!env.ADMIN_PASSWORD) throw new Bad(503, 'No admin password is set yet. Set it with: npx wrangler secret put ADMIN_PASSWORD');
  const key = await tooMany(env, req, 'login', 5, 15, false);
  if (key === true) throw new Bad(429, 'Too many wrong passwords. Wait 15 minutes.');
  const b = await body(req, 1000);
  const enc = new TextEncoder();
  const [a, c] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(String(b.password || ''))), crypto.subtle.digest('SHA-256', enc.encode(env.ADMIN_PASSWORD))]);
  if (!crypto.subtle.timingSafeEqual(a, c)) {
    await env.DB.prepare('INSERT INTO limits (key) VALUES (?)').bind(key).run();
    throw new Bad(401, 'Wrong password.');
  }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
    env.DB.prepare('DELETE FROM limits WHERE key = ?').bind(key),
    env.DB.prepare("INSERT INTO sessions (token_hash, expires_at, agent) VALUES (?, datetime('now', ?), ?)").bind(await sha(token), `+${SESSION_HOURS} hours`, text(req.headers.get('user-agent'), 200))
  ]);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, SESSION_HOURS * 3600) });
}

function productFields(b) {
  const p = {
    title: text(b.title, 80), slug: slugify(b.slug || b.title || ''), code: text(b.code, 30).toUpperCase(), article: text(b.article, 60) || null,
    quality: text(b.quality, 60), finish: text(b.finish, 60) || null, colour: text(b.colour, 40), colour_hex: text(b.colour_hex, 7),
    length_m: b.length_m === '' || b.length_m == null ? null : Number(b.length_m), price_pkr: int(b.price_pkr, 1, 10000000), price_per_m: optInt(b.price_per_m, 1, 1000000),
    stock: int(b.stock || 0, 0, 100000), stock_m: Math.max(0, Number(b.stock_m) || 0), show_stock: b.show_stock ? 1 : 0, visible: b.visible === false || b.visible === 0 ? 0 : 1,
    description: longText(b.description, 1000), note: longText(b.note, 500), sort: int(b.sort || 0, -10000, 10000)
  };
  if (!p.title || !p.slug || !p.code || !p.quality || !p.colour) throw new Bad(400, 'Fill in title, code, category and colour.');
  if (!/^#[0-9a-f]{6}$/i.test(p.colour_hex)) throw new Bad(400, 'The colour swatch must look like #1F2F63.');
  if (p.length_m != null && !(p.length_m > 0 && p.length_m < 100)) throw new Bad(400, 'Piece length must be in metres, for example 4.5.');
  return p;
}

async function adminApi(req, env, route, m) {
  const DB = env.DB;
  let r;
  /* dashboard */
  if (route === '/dashboard' && m === 'GET') {
    const S = await getSettings(env);
    const [sales, open, late, enq, low, views, recent] = await DB.batch([
      DB.prepare(`SELECT
        COALESCE(SUM(CASE WHEN created_at >= date('now') THEN paid_amount - refunded END), 0) AS today,
        COALESCE(SUM(CASE WHEN created_at >= date('now', '-6 days') THEN paid_amount - refunded END), 0) AS week,
        COALESCE(SUM(CASE WHEN created_at >= date('now', '-29 days') THEN paid_amount - refunded END), 0) AS month,
        COUNT(CASE WHEN created_at >= date('now', '-29 days') AND status != 'cancelled' THEN 1 END) AS orders30
        FROM orders`),
      DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN paid_amount = 0 THEN 1 END), 0) AS unpaid FROM orders WHERE status IN ('new', 'confirmed', 'packed')"),
      DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE status NOT IN ('cancelled', 'delivered', 'shipped') AND paid_amount = 0 AND hold_until < datetime('now')"),
      DB.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'"),
      DB.prepare(`SELECT slug, title, stock, stock_m, price_per_m FROM products WHERE visible = 1 AND stock <= ? ORDER BY stock, title`).bind(Number(S.low_stock) || 1),
      DB.prepare("SELECT COALESCE(SUM(views), 0) AS n FROM visits WHERE day >= date('now', '-6 days')"),
      DB.prepare('SELECT ref, name, city, total, status, paid_amount, created_at FROM orders ORDER BY id DESC LIMIT 8')
    ]);
    return json({ sales: sales.results[0], open: open.results[0], late: late.results[0].n, enquiries: enq.results[0].n, low: low.results, views7: views.results[0].n, recent: recent.results });
  }
  /* notifications: cheap poll */
  if (route === '/pulse' && m === 'GET') {
    r = await DB.prepare("SELECT (SELECT COALESCE(MAX(id), 0) FROM orders) AS last_order, (SELECT COUNT(*) FROM orders WHERE status = 'new') AS new_orders, (SELECT COUNT(*) FROM enquiries WHERE status = 'new') AS new_enquiries").first();
    return json(r);
  }

  /* products */
  if (route === '/products' && m === 'GET') return json(await catalogue(env, true));
  if (route === '/products' && m === 'POST') {
    const p = productFields(await body(req));
    const keys = Object.keys(p);
    try { r = await DB.prepare(`INSERT INTO products (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')}) RETURNING id`).bind(...Object.values(p)).first(); }
    catch (e) { throw new Bad(409, /UNIQUE/i.test(e.message) ? 'That code or web address is already used by another product.' : e.message); }
    return json({ id: r.id });
  }
  let x = route.match(/^\/products\/(\d+)$/);
  if (x && m === 'PUT') {
    const p = productFields(await body(req));
    try { await DB.prepare(`UPDATE products SET ${Object.keys(p).map(k => k + ' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...Object.values(p), Number(x[1])).run(); }
    catch (e) { throw new Bad(409, /UNIQUE/i.test(e.message) ? 'That code or web address is already used by another product.' : e.message); }
    return json({ ok: true });
  }
  if (x && m === 'DELETE') {
    const used = await DB.prepare('SELECT COUNT(*) AS n FROM order_items WHERE product_id = ?').bind(Number(x[1])).first();
    if (used.n) throw new Bad(409, 'This product has orders, so it cannot be deleted. Hide it from the shop instead.');
    await DB.prepare('DELETE FROM products WHERE id = ?').bind(Number(x[1])).run();
    return json({ ok: true });
  }
  x = route.match(/^\/products\/(\d+)\/images$/);
  if (x && m === 'POST') return saveImage(req, env, Number(x[1]), null);
  if (x && m === 'PUT') {
    const order = (await body(req)).order;
    if (!Array.isArray(order)) throw new Bad(400, 'Send the photo order.');
    await DB.batch(order.map((id, i) => DB.prepare('UPDATE images SET pos = ? WHERE id = ? AND product_id = ?').bind(i, Number(id), Number(x[1]))));
    return json({ ok: true });
  }
  x = route.match(/^\/images\/(\d+)$/);
  if (x && m === 'DELETE') { await DB.prepare('DELETE FROM images WHERE id = ?').bind(Number(x[1])).run(); return json({ ok: true }); }
  x = route.match(/^\/banner\/(hero|hero-m)$/);
  if (x && m === 'POST') return saveImage(req, env, null, x[1]);

  /* orders */
  if (route === '/orders' && m === 'GET') {
    const u = new URL(req.url), st = u.searchParams.get('status') || '', q = text(u.searchParams.get('q'), 60);
    const where = [], args = [];
    if (st === 'unpaid') where.push("paid_amount = 0 AND status != 'cancelled'");
    else if (st === 'late') where.push("paid_amount = 0 AND status NOT IN ('cancelled', 'shipped', 'delivered') AND hold_until < datetime('now')");
    else if (STATUSES.includes(st)) { where.push('status = ?'); args.push(st); }
    if (q) { where.push('(ref LIKE ? OR name LIKE ? OR phone LIKE ? OR city LIKE ?)'); args.push(...Array(4).fill(`%${q}%`)); }
    r = await DB.prepare(`SELECT id, ref, created_at, name, phone, city, method, total, status, paid_amount, refunded, hold_until, (SELECT COUNT(*) FROM order_items WHERE order_id = orders.id) AS items FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`).bind(...args).all();
    return json(r.results);
  }
  if (route === '/orders.csv' && m === 'GET') {
    r = await DB.prepare("SELECT o.ref, o.created_at, o.name, o.phone, o.city, o.address, o.method, o.status, o.subtotal, o.discount_code, o.discount, o.shipping, o.total, o.paid_amount, o.refunded, o.payment_method, o.payment_ref, o.courier, o.tracking, (SELECT GROUP_CONCAT(title || ' x' || (CASE WHEN qty = CAST(qty AS INTEGER) THEN CAST(qty AS INTEGER) ELSE qty END) || ' ' || unit, '; ') FROM order_items WHERE order_id = o.id) AS items FROM orders o ORDER BY o.id").all();
    const cols = r.results.length ? Object.keys(r.results[0]) : ['ref'];
    const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return new Response([cols.join(','), ...r.results.map(row => cols.map(c => cell(row[c])).join(','))].join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="enzo-shop-orders.csv"', 'cache-control': 'no-store' } });
  }
  x = route.match(/^\/orders\/(\d+)(?:\/(pay|refund|cancel|status))?$/);
  if (x) {
    const id = Number(x[1]);
    const o = await DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
    if (!o) throw new Bad(404, 'That order does not exist.');
    if (!x[2] && m === 'GET') {
      const [items, events, cust] = await DB.batch([
        DB.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(id),
        DB.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id DESC').bind(id),
        DB.prepare('SELECT * FROM customers WHERE phone = ?').bind(phoneKey(o.phone))
      ]);
      return json({ ...o, items: items.results, events: events.results, customer: cust.results[0] || null });
    }
    if (m !== 'POST') throw new Bad(405, 'Not allowed.');
    const b = await body(req);
    const ev = t => DB.prepare('INSERT INTO order_events (order_id, text) VALUES (?, ?)').bind(id, t);
    if (x[2] === 'status') {
      const st = String(b.status || o.status);
      if (!STATUSES.includes(st) || st === 'cancelled') throw new Bad(400, 'Use Cancel order to cancel.');
      if (o.status === 'cancelled') throw new Bad(409, 'This order is cancelled.');
      const courier = text(b.courier ?? o.courier, 60), tracking = text(b.tracking ?? o.tracking, 80), notes = longText(b.admin_notes ?? o.admin_notes, 2000);
      const stmts = [DB.prepare("UPDATE orders SET status = ?, courier = ?, tracking = ?, admin_notes = ?, updated_at = datetime('now') WHERE id = ?").bind(st, courier, tracking, notes, id)];
      if (st !== o.status) stmts.push(ev(`Status: ${st}`));
      if (tracking !== o.tracking && tracking) stmts.push(ev(`Tracking: ${courier} ${tracking}`.trim()));
      await DB.batch(stmts);
      return json({ ok: true });
    }
    if (x[2] === 'pay') {
      if (o.status === 'cancelled') throw new Bad(409, 'This order is cancelled.');
      const amount = int(b.amount, 1, 100000000), method = text(b.method, 40), pref = text(b.reference, 80);
      await DB.batch([
        DB.prepare(`UPDATE orders SET paid_amount = paid_amount + ?, payment_method = ?, payment_ref = CASE WHEN ? != '' THEN ? ELSE payment_ref END, status = CASE WHEN status = 'new' THEN 'confirmed' ELSE status END, updated_at = datetime('now') WHERE id = ?`).bind(amount, method, pref, pref, id),
        DB.prepare('UPDATE customers SET spent = spent + ? WHERE phone = ?').bind(amount, phoneKey(o.phone)),
        ev(`Payment received: ${money(amount)}${method ? ' by ' + method : ''}${pref ? ', ref ' + pref : ''}`)
      ]);
      return json({ ok: true });
    }
    if (x[2] === 'refund') {
      const amount = int(b.amount, 1, 100000000);
      if (amount > o.paid_amount - o.refunded) throw new Bad(400, `You can refund up to ${money(o.paid_amount - o.refunded)}.`);
      await DB.batch([
        DB.prepare("UPDATE orders SET refunded = refunded + ?, updated_at = datetime('now') WHERE id = ?").bind(amount, id),
        DB.prepare('UPDATE customers SET spent = MAX(0, spent - ?) WHERE phone = ?').bind(amount, phoneKey(o.phone)),
        ev(`Refund: ${money(amount)}${b.note ? ', ' + text(b.note, 200) : ''}`)
      ]);
      return json({ ok: true });
    }
    if (x[2] === 'cancel') {
      if (o.status === 'cancelled') throw new Bad(409, 'This order is already cancelled.');
      const items = (await DB.prepare('SELECT * FROM order_items WHERE order_id = ? AND product_id IS NOT NULL').bind(id).all()).results;
      const restock = b.restock !== false && !['shipped', 'delivered'].includes(o.status);
      await DB.batch([
        DB.prepare("UPDATE orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").bind(id),
        ...(restock ? items.map(i => DB.prepare(`UPDATE products SET ${i.unit === 'metre' ? 'stock_m = stock_m' : 'stock = stock'} + ? WHERE id = ?`).bind(i.qty, i.product_id)) : []),
        ...(o.discount_code ? [DB.prepare('UPDATE discounts SET used = MAX(0, used - 1) WHERE code = ?').bind(o.discount_code)] : []),
        DB.prepare('UPDATE customers SET orders = MAX(0, orders - 1) WHERE phone = ?').bind(phoneKey(o.phone)),
        ev(`Cancelled${restock ? ', pieces put back on sale' : ''}${b.reason ? ': ' + text(b.reason, 200) : ''}`)
      ]);
      return json({ ok: true });
    }
  }

  /* customers */
  if (route === '/customers' && m === 'GET') {
    const q = text(new URL(req.url).searchParams.get('q'), 60);
    r = await DB.prepare(`SELECT * FROM customers ${q ? 'WHERE name LIKE ?1 OR phone LIKE ?1 OR city LIKE ?1' : ''} ORDER BY last_at DESC LIMIT 500`).bind(...(q ? [`%${q}%`] : [])).all();
    return json(r.results);
  }
  x = route.match(/^\/customers\/(\d+)$/);
  if (x && m === 'GET') {
    const c = await DB.prepare('SELECT * FROM customers WHERE phone = ?').bind(x[1]).first();
    if (!c) throw new Bad(404, 'Not found.');
    const orders = (await DB.prepare('SELECT id, ref, created_at, total, status, paid_amount, phone FROM orders ORDER BY id DESC LIMIT 1000').all()).results.filter(o => phoneKey(o.phone) === c.phone);
    return json({ ...c, orders });
  }
  if (x && m === 'PUT') {
    const b = await body(req);
    await DB.prepare('UPDATE customers SET name = ?, city = ?, address = ?, notes = ? WHERE phone = ?').bind(text(b.name, 80), text(b.city, 60), longText(b.address, 400), longText(b.notes, 2000), x[1]).run();
    return json({ ok: true });
  }

  /* discount codes */
  if (route === '/discounts' && m === 'GET') return json((await DB.prepare('SELECT * FROM discounts ORDER BY created_at DESC').all()).results);
  if (route === '/discounts' && m === 'POST') {
    const b = await body(req);
    const code = text(b.code, 30).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const kind = b.kind === 'fixed' ? 'fixed' : 'percent';
    const value = int(b.value, 1, kind === 'percent' ? 100 : 10000000);
    const date = v => v ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + ' 00:00:00' : (() => { throw new Bad(400, 'Dates must be picked from the calendar.'); })()) : null;
    if (code.length < 3) throw new Bad(400, 'Codes need at least 3 letters or numbers.');
    try {
      await DB.prepare('INSERT INTO discounts (code, kind, value, min_total, starts_at, ends_at, max_uses, active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
        .bind(code, kind, value, int(b.min_total || 0, 0, 100000000), date(b.starts_at), date(b.ends_at), optInt(b.max_uses, 1, 1000000)).run();
    } catch (e) { throw new Bad(409, /UNIQUE|PRIMARY/i.test(e.message) ? 'That code already exists.' : e.message); }
    return json({ ok: true });
  }
  x = route.match(/^\/discounts\/([A-Z0-9-]+)$/);
  if (x && m === 'PUT') { await DB.prepare('UPDATE discounts SET active = ? WHERE code = ?').bind((await body(req)).active ? 1 : 0, x[1]).run(); return json({ ok: true }); }
  if (x && m === 'DELETE') {
    const d = await DB.prepare('SELECT used FROM discounts WHERE code = ?').bind(x[1]).first();
    if (d && d.used) throw new Bad(409, 'This code has been used, so it is kept for your records. Switch it off instead.');
    await DB.prepare('DELETE FROM discounts WHERE code = ?').bind(x[1]).run();
    return json({ ok: true });
  }

  /* enquiries */
  if (route === '/enquiries' && m === 'GET') return json((await DB.prepare('SELECT * FROM enquiries ORDER BY id DESC LIMIT 500').all()).results);
  x = route.match(/^\/enquiries\/(\d+)$/);
  if (x && m === 'PUT') {
    const st = (await body(req)).status;
    if (!['new', 'replied', 'closed'].includes(st)) throw new Bad(400, 'Unknown status.');
    await DB.prepare('UPDATE enquiries SET status = ? WHERE id = ?').bind(st, Number(x[1])).run();
    return json({ ok: true });
  }

  /* settings, content, shipping and payment details */
  if (route === '/settings' && m === 'GET') {
    const S = await getSettings(env);
    const banner = (await DB.prepare("SELECT id, tag, url FROM images WHERE tag IN ('hero', 'hero-m') ORDER BY id DESC").all()).results;
    return json({ ...S, _banner: { hero: banner.find(i => i.tag === 'hero') ? imgUrls(banner.find(i => i.tag === 'hero')).src : '/img/hero.webp', 'hero-m': banner.find(i => i.tag === 'hero-m') ? imgUrls(banner.find(i => i.tag === 'hero-m')).src : '/img/hero-m.webp' }, _publish: !!env.GH_TOKEN });
  }
  if (route === '/settings' && m === 'PUT') {
    const b = await body(req, 50000), S = await getSettings(env);
    if (b.announcements) S.announcements = b.announcements.map(a => text(a, 90)).filter(Boolean).slice(0, 8);
    if (b.hero) S.hero = { ...S.hero, label: text(b.hero.label, 80), headline: text(b.hero.headline, 40), button: text(b.hero.button, 30), link: /^\/[a-z0-9\/-]*$/.test(b.hero.link) ? b.hero.link : S.hero.link, image_alt: text(b.hero.image_alt, 120) };
    if (b.collections) for (const [k, v] of Object.entries(b.collections)) S.collections[text(k, 60)] = { ...S.collections[k], title: text(v.title, 80), intro: longText(v.intro, 400) };
    if (b.hold_hours != null) S.hold_hours = int(b.hold_hours, 1, 240);
    if (b.low_stock != null) S.low_stock = int(b.low_stock, 0, 1000);
    if (b.shipping) S.shipping = {
      default_fee: optInt(b.shipping.default_fee, 0, 100000), free_over: optInt(b.shipping.free_over, 1, 100000000),
      rates: (b.shipping.rates || []).filter(r => r && text(r.city, 60)).slice(0, 100).map(r => ({ city: text(r.city, 60), fee: optInt(r.fee, 0, 100000) }))
    };
    if (b.raast) S.raast = { account_title: text(b.raast.account_title, 80), raast_id: text(b.raast.raast_id, 40) };
    if (b.bank) S.bank = checkBank(b.bank);
    if (b.whatsapp) { const w = String(b.whatsapp).replace(/\D/g, ''); if (!/^92\d{10}$/.test(w)) throw new Bad(400, 'WhatsApp number must look like 923001234567.'); S.whatsapp = w; }
    await DB.prepare("INSERT INTO settings (key, value) VALUES ('shop', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(S)).run();
    return json({ ok: true });
  }

  /* reports */
  if (route === '/reports' && m === 'GET') {
    const days = Math.min(365, Math.max(1, Number(new URL(req.url).searchParams.get('days')) || 30));
    const since = `-${days - 1} days`;
    const q = (sql, ...a) => DB.prepare(sql).bind(since, ...a);
    const [salesDay, visitsDay, top, pages, sources, countries, devices, totals] = await DB.batch([
      q("SELECT date(created_at) AS day, COUNT(*) AS orders, SUM(total) AS ordered, SUM(paid_amount - refunded) AS paid FROM orders WHERE created_at >= date('now', ?) AND status != 'cancelled' GROUP BY day ORDER BY day"),
      q("SELECT day, SUM(views) AS views FROM visits WHERE day >= date('now', ?) GROUP BY day ORDER BY day"),
      q("SELECT oi.title, oi.unit, SUM(oi.qty) AS qty, SUM(oi.line_total) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.created_at >= date('now', ?) AND o.status != 'cancelled' GROUP BY oi.title, oi.unit ORDER BY revenue DESC LIMIT 15"),
      q("SELECT path AS name, SUM(views) AS views FROM visits WHERE day >= date('now', ?) GROUP BY path ORDER BY views DESC LIMIT 15"),
      q("SELECT source AS name, SUM(views) AS views FROM visits WHERE day >= date('now', ?) GROUP BY source ORDER BY views DESC LIMIT 12"),
      q("SELECT country AS name, SUM(views) AS views FROM visits WHERE day >= date('now', ?) GROUP BY country ORDER BY views DESC LIMIT 12"),
      q("SELECT device AS name, SUM(views) AS views FROM visits WHERE day >= date('now', ?) GROUP BY device ORDER BY views DESC"),
      q("SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS ordered, COALESCE(SUM(paid_amount - refunded), 0) AS paid, COALESCE(SUM(refunded), 0) AS refunded, COALESCE(SUM(discount), 0) AS discounts FROM orders WHERE created_at >= date('now', ?) AND status != 'cancelled'")
    ]);
    return json({ days, sales: salesDay.results, visits: visitsDay.results, top: top.results, pages: pages.results, sources: sources.results, countries: countries.results, devices: devices.results, totals: totals.results[0] });
  }

  /* publish: rebuild the shop pages now instead of within the hour */
  if (route === '/publish' && m === 'POST') {
    if (!env.GH_TOKEN) return json({ ok: false, message: 'Changes reach the shop pages within an hour. Prices and stock update straight away.' });
    const res = await fetch(`https://api.github.com/repos/${env.GH_REPO}/actions/workflows/deploy.yml/dispatches`, { method: 'POST', headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'enzo-shop-admin' }, body: JSON.stringify({ ref: 'main' }) });
    return json({ ok: res.status === 204, message: res.status === 204 ? 'Publishing. The shop updates in about 2 minutes.' : 'GitHub refused the request (' + res.status + ').' });
  }
  throw new Bad(404, 'Not found.');
}

async function saveImage(req, env, productId, tag) {
  const form = await req.formData();
  const big = form.get('big'), small = form.get('small');
  const isWebp = async f => { if (!f || typeof f === 'string' || f.size > 1900000) return null; const b = new Uint8Array(await f.arrayBuffer()); return String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' ? b : null; };
  const [a, c] = await Promise.all([isWebp(big), isWebp(small)]);
  if (!a || !c) throw new Bad(400, 'Upload a photo under 1.9 MB.');
  if (productId != null) {
    const p = await env.DB.prepare('SELECT COALESCE(MAX(pos), -1) + 1 AS pos, (SELECT COUNT(*) FROM products WHERE id = ?1) AS ok FROM images WHERE product_id = ?1').bind(productId).first();
    if (!p.ok) throw new Bad(404, 'That product does not exist.');
    const r = await env.DB.prepare('INSERT INTO images (product_id, pos, big, small) VALUES (?, ?, ?, ?) RETURNING id').bind(productId, p.pos, a, c).first();
    return json({ id: r.id });
  }
  const r = await env.DB.prepare('INSERT INTO images (tag, big, small) VALUES (?, ?, ?) RETURNING id').bind(tag, a, c).first();
  await env.DB.prepare('DELETE FROM images WHERE tag = ? AND id != ?').bind(tag, r.id).run();
  return json({ id: r.id });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    try {
      if (path === ADMIN || path.startsWith(ADMIN + '/')) return await adminRoute(req, env, path);
      if (path.startsWith('/api/')) return await publicApi(req, env, path);
      return fetch(req); // not ours: let GitHub Pages answer
    } catch (e) {
      if (e instanceof Bad) return json({ error: e.message }, e.status);
      console.error(e && e.stack || e);
      return json({ error: 'Something went wrong. Try again in a moment.' }, 500);
    }
  }
};
