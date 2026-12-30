/* ENZO shop server. Runs only on shop.enzolhr.com/api/* and shop.enzolhr.com/secure-admin-portal*.
   Everything else on the shop (pages, photos) is still served by GitHub Pages. */
import adminHtml from './admin/index.html';
import adminJs from './admin/app.ui.js';
import adminCss from './admin/app.ui.css';
import { resolveSlides } from './slides.js';
import { Bad, json, text, longText, sha, hex, money, phoneKey, body, getSettings, tooMany, catalogue, imgUrls, quote, metreSaleStmts, notifyStmt, auditStmt, stockAlerts, hashPassword, sameBytes, ROLES, can, MAX_PIECES, metreRule, metreMode, cutPrices, cutsOf, perMetre, metrePrice } from './lib.js';
import { adminApi, PRINT_JS } from './admin.js';
import { posApi } from './pos.js';
import { accountApi, orderAccount, accountIdFor, checkoutSettings, bespokeSettings } from './account.js';
import { hqApi } from './hq.js';
import { twoStepOn, newTicket, useTicket, twoStepApi } from './twostep.js';
import { stockApi, ensureStock } from './stock.js';
import { siteApi, siteContent } from './site.js';
import { logVisit } from './visitors.js';
import { countedPath, countedMainPath, SITES, isBotUa, sourceOf, deviceOf } from './visit-rules.js';
import hqJs from './admin/hq.ui.js';
import stockJs from './admin/stock.ui.js';

const ADMIN = '/secure-admin-portal';
const COOKIE = 'enzo_admin';
const SESSION_HOURS = 12;

/* ---------- storefront export, read by the hourly build ---------- */
async function exportData(env) {
  const [S, list] = await Promise.all([getSettings(env), catalogue(env)]);
  S.slides = await resolveSlides(env, S);
  const first = S.slides.find(s => s.id === 'hero');
  if (S.hero && first) { if (first.image) S.hero.image = first.image; if (first.image_m) S.hero.image_m = first.image_m; }
  delete S.low_stock; delete S.low_stock_m;
  // bespoke prices for the public /bespoke/ page (customer-facing values only); skipped before the v4 database change
  try { const B = await bespokeSettings(env); S.bespoke = { enabled: B.enabled, standard_price: B.standard_price, designer_price: B.designer_price, standard_includes: B.standard_includes, designer_includes: B.designer_includes }; } catch {}
  return {
    settings: S,
    products: list.map(p => ({
      code: p.code, slug: p.slug, article: p.article || undefined, title: p.title, quality: p.quality, finish: p.finish || undefined, colour: p.colour, colour_hex: p.colour_hex,
      length_m: p.length_m, price_pkr: p.price_pkr, price_per_m: p.price_per_m || undefined, status: p.status_sale, pieces: p.show_stock && p.stock > 0 ? p.stock : undefined,
      per_m: metreMode(S) ? metrePrice(p, 1) : undefined, metres_left: metreMode(S) ? Math.round(p.stock_m * 100) / 100 : undefined,
      grade: p.grade === 'B' ? 'B' : undefined, seo_title: p.seo_title || undefined, seo_desc: p.seo_desc || undefined,
      description: p.description, note: p.note || undefined, images: p.images.length ? p.images.map(({ src, small }) => ({ src, small })) : undefined
    }))
  };
}

/* ---------- public API ---------- */
async function publicApi(req, env, path) {
  const m = req.method;
  // published enzolhr.com content, read by that site's "Website content" workflow (see site.js)
  if (path === '/api/site-content' && m === 'GET') return siteContent(env);
  if (path === '/api/stock' && m === 'GET') {
    const [list, S] = await Promise.all([catalogue(env), getSettings(env)]), R = metreRule(S), M = metreMode(S);
    // with metre stock the shop shows set cuts with their prices, and the metres left; cuts longer than what is left are off
    return json(list.map(p => ({ slug: p.slug, code: p.code, title: p.title, quality: p.quality, colour: p.colour, price: p.price_pkr, price_per_m: p.price_per_m || 0, status: p.status_sale, max: !M && p.status_sale === 'available' ? Math.min(p.stock, MAX_PIECES) : 0, max_m: M || p.price_per_m ? Math.round(p.stock_m * 100) / 100 : 0, m_step: R.step, m_min: R.min,
      ...(M ? { unit: 'metre', price: metrePrice(p, 1), piece_price: p.price_pkr, price_per_m: perMetre(p) } : {}), pieces: p.show_stock ? p.stock : undefined, image: p.images[0] ? (p.images[0].small || p.images[0].src) : `/images/products/${p.slug}/weave.svg` })), 200, { 'cache-control': 'public, max-age=20' });
  }
  if (path === '/api/export' && m === 'GET') return json(await exportData(env));
  if (path === '/api/quote' && m === 'POST') {
    const b = await body(req);
    // discount codes are checked here without placing an order, so limit guesses per connection
    let limited = false;
    if (text(b.code, 30) && await tooMany(env, req, 'code', 20, 60) === true) { b.code = ''; limited = true; }
    const q = await quote(env, b, String(b.code || '').toUpperCase().startsWith('EV-') ? await accountIdFor(req, env) : null);
    delete q.voucher;
    if (limited) q.code_error = 'Too many code attempts. Try again in an hour.';
    delete q.settings;
    q.lines = q.lines.map(({ unit_cost, grade, article, category, ...l }) => l);   // costs stay private
    return json(q);
  }
  if (path.startsWith('/api/account/')) return accountApi(req, env, path);
  if (path === '/api/orders' && m === 'POST') return placeOrder(req, env);
  if (path === '/api/enquiry' && m === 'POST') {
    const b = await body(req);
    const name = text(b.name, 80), phone = text(b.phone, 20), message = longText(b.message, 1500);
    if (name.length < 2 || !/^[+0-9][0-9\s-]{8,18}$/.test(phone) || message.length < 3) throw new Bad(400, 'Enter your name, phone and message.');
    if (await tooMany(env, req, 'enquiry', 5, 60) === true) throw new Bad(429, 'Too many messages. Try again later or message us on WhatsApp.');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO enquiries (name, phone, product, message) VALUES (?, ?, ?, ?)').bind(name, phone, text(b.product, 120), message),
      notifyStmt(env, 'enquiry', `Message from ${name}`, message.slice(0, 120), '#/enquiries')
    ]);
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
  if (!/^[+0-9][0-9\s-]{8,18}$/.test(phone)) throw new Bad(400, 'Enter your WhatsApp number, e.g. 0300 1234567.');
  if (city.length < 2) throw new Bad(400, 'Enter your city.');
  // reservations come from ENZO accounts with a confirmed email (switch in admin > Delivery & payment)
  const C = await checkoutSettings(env), who = await orderAccount(req, env);
  if (C.require_account && !who.id) return json({ error: who.reason === 'suspended' ? 'This account is suspended. Message us on WhatsApp.' : 'Sign in or create your ENZO account to reserve.', need: who.reason === 'suspended' ? 'suspended' : 'account' }, who.reason === 'suspended' ? 403 : 401);
  if (C.require_account && C.require_verified && !who.verified) return json({ error: 'Confirm your email first: open the link we emailed you.', need: 'verify' }, 403);
  if (await tooMany(env, req, 'order', 8, 60) === true) throw new Bad(429, 'Too many orders from this connection. Message us on WhatsApp instead.');
  const q = await quote(env, b, who.id || null);
  if (q.voucher && q.voucher.account_id !== who.id) throw new Bad(401, 'Sign in to the ENZO account that holds this voucher to use it.');
  if (q.unavailable.length) return json({ error: 'Some pieces in your bag are no longer available.', unavailable: q.unavailable }, 409);
  if (b.code && !q.code) throw new Bad(400, q.code_error || 'That code is not valid.');
  const S = q.settings, hold = Number(S.hold_hours) || 24;
  const accountId = who.id || null;   // signed-in customers see the order in My account
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const ref = `ENZO-${String(d.getUTCFullYear()).slice(2)}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}-` + [...crypto.getRandomValues(new Uint8Array(4))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
  const DB = env.DB, OID = '(SELECT id FROM orders WHERE ref = ?)';
  const stmts = [
    // account_id is written only for signed-in customers, so guest checkout never depends on the v4 database change
    accountId
      ? DB.prepare(`INSERT INTO orders (ref, name, phone, city, address, method, note, subtotal, discount_code, discount, shipping, shipping_note, total, hold_until, account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), ?)`)
        .bind(ref, name, phone, city, address, q.method, note, q.subtotal, q.code || null, q.discount, q.shipping, q.shipping_note, q.total, `+${hold} hours`, accountId)
      : DB.prepare(`INSERT INTO orders (ref, name, phone, city, address, method, note, subtotal, discount_code, discount, shipping, shipping_note, total, hold_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`)
        .bind(ref, name, phone, city, address, q.method, note, q.subtotal, q.code || null, q.discount, q.shipping, q.shipping_note, q.total, `+${hold} hours`)
  ];
  for (const l of q.lines) {
    stmts.push(DB.prepare(`INSERT INTO order_items (order_id, product_id, code, title, article, category, colour, grade, unit, qty, price, unit_cost, line_total) VALUES (${OID}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(ref, l.product_id, l.code, l.title, l.article, l.category, l.colour, l.grade, l.unit, l.qty, l.price, l.unit_cost, l.line_total));
    // stock can never go below zero (CHECK constraints), so two buyers can never get the same last piece or metre
    stmts.push(DB.prepare(`UPDATE products SET ${l.unit === 'metre' ? 'stock_m = ROUND(stock_m - ?, 2)' : 'stock = stock - ?'}, updated_at = datetime('now') WHERE id = ?`).bind(l.qty, l.product_id));
    if (l.unit === 'metre') stmts.push(...metreSaleStmts(env, l.product_id, l.qty, OID, ref, 'Order ' + ref));
    else stmts.push(DB.prepare(`INSERT INTO stock_moves (product_id, kind, unit, qty, order_id, note, user) VALUES (?, 'sale', 'piece', ?, ${OID}, ?, 'website')`).bind(l.product_id, -l.qty, ref, 'Order ' + ref));
  }
  stmts.push(
    DB.prepare(`INSERT INTO customers (phone, name, city, address, orders) VALUES (?, ?, ?, ?, 1) ON CONFLICT(phone) DO UPDATE SET name = excluded.name, city = excluded.city, address = CASE WHEN excluded.address != '' THEN excluded.address ELSE customers.address END, orders = customers.orders + 1, last_at = datetime('now')`).bind(phoneKey(phone), name, city, address),
    DB.prepare(`INSERT INTO order_events (order_id, text, user) VALUES (${OID}, 'Placed on the website', 'website')`).bind(ref),
    notifyStmt(env, 'order', `New order ${ref}`, `${name}, ${city}: ${money(q.total)}`, `#/orders?q=${ref}`)
  );
  if (q.voucher) stmts.push(   // voucher_uses has the code as its key, so the same voucher can never pay for two orders
    DB.prepare('INSERT INTO voucher_uses (code, order_ref) VALUES (?, ?)').bind(q.voucher.code, ref),
    DB.prepare("UPDATE vouchers SET status = 'used', used_at = datetime('now'), order_ref = ? WHERE code = ? AND status = 'issued'").bind(ref, q.voucher.code)
  );
  else if (q.code) stmts.push(DB.prepare('UPDATE discounts SET used = used + 1 WHERE code = ?').bind(q.code));
  if (accountId && !who.phone) stmts.push(DB.prepare("UPDATE accounts SET phone = ?, updated_at = datetime('now') WHERE id = ? AND phone = ''").bind(phone, accountId));
  try { await DB.batch(stmts); }
  catch (e) {
    if (/CHECK|UNIQUE|constraint/i.test(String(e.message))) throw new Bad(409, 'Someone reserved a piece in your bag a moment ago. Check your bag and try again.');
    throw e;
  }
  try { await stockAlerts(env, q.lines.map(l => l.product_id)); } catch (e) { console.error(e); }
  const bank = S.bank && (S.bank.iban || S.bank.account_no) ? [['Bank', S.bank.name], ['Account title', S.bank.account_title], ['Account no', S.bank.account_no], ['IBAN', S.bank.iban]].filter(r => r[1]) : [];
  return json({ ref, lines: q.lines.map(({ unit_cost, grade, article, category, ...l }) => l), subtotal: q.subtotal, discount: q.discount, code: q.code, shipping: q.shipping, shipping_note: q.shipping_note, total: q.total, hold_hours: hold, raast: S.raast || {}, bank });
}

// site: 'shop' (shop.enzolhr.com) or 'main' (enzolhr.com, whose only route to this server is /api/hit)
async function hit(req, env, site = 'shop') {
  const ua = req.headers.get('user-agent') || '';
  if (req.method !== 'POST' || isBotUa(ua)) return new Response(null, { status: 204 });
  let b; try { b = await body(req, 1000); } catch { return new Response(null, { status: 204 }); }
  const path = text(b.p, 150).split(/[?#]/)[0];
  // only real pages are counted, so made-up paths cannot fill the table (lists in visit-rules.js)
  if (!(site === 'main' ? countedMainPath(path) : countedPath(path))) return new Response(null, { status: 204 });
  let host = ''; try { host = b.r ? new URL(b.r).hostname : ''; } catch {}
  const source = sourceOf(text(b.s, 40), host);
  const device = deviceOf(ua);
  const country = (req.cf && req.cf.country) || 'XX';
  await env.DB.prepare(`INSERT INTO ${site === 'main' ? 'main_visits' : 'visits'} (day, path, source, country, device, views) VALUES (date('now', '+5 hours'), ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET views = views + 1`).bind(path, source, country, device).run();
  // the owner's visitor log (IP, place, device), kept 90 days; a failure here never stops the count above
  try { await logVisit(req, env, path, source, device, site); } catch (e) { console.error(e); }
  return new Response(null, { status: 204 });
}

async function image(req, env, id, small) {
  const cache = caches.default, cached = await cache.match(req);
  if (cached) return cached;
  const row = await env.DB.prepare(`SELECT ${small ? 'small' : 'big'} AS b FROM images WHERE id = ?`).bind(id).first();
  if (!row || !row.b) return new Response('Not found', { status: 404 });
  const res = new Response(new Uint8Array(row.b), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
  await cache.put(req, res.clone());
  return res;
}

/* ---------- admin: sign in, sessions, roles ---------- */
const cookieOf = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).map(c => c.split('=')).find(c => c[0] === name)?.[1] || '';
const sessionCookie = (v, age) => `${COOKIE}=${v}; Path=${ADMIN}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const OWNER = { id: 0, username: 'owner', name: 'Owner', role: 'super' };

async function currentUser(req, env) {
  const t = cookieOf(req, COOKIE);
  if (!/^[a-f0-9]{64}$/.test(t)) return null;
  const s = await env.DB.prepare("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > datetime('now')").bind(await sha(t)).first();
  if (!s) return null;
  if (s.user_id === 0) return env.ADMIN_PASSWORD ? OWNER : null;
  const u = await env.DB.prepare('SELECT id, username, name, role FROM users WHERE id = ? AND active = 1').bind(s.user_id).first();
  return u || null;
}

export const PAGE_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; style-src-attr 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store'
};

async function adminRoute(req, env, path) {
  if (path === ADMIN) return Response.redirect(new URL(ADMIN + '/', req.url).toString(), 301);
  if (path === ADMIN + '/') return new Response(adminHtml, { headers: { ...PAGE_HEADERS, 'content-type': 'text/html; charset=utf-8' } });
  if (path === ADMIN + '/app.js') return new Response(hqJs + '\n' + stockJs + '\n' + adminJs, { headers: { ...PAGE_HEADERS, 'content-type': 'text/javascript; charset=utf-8' } });
  if (path === ADMIN + '/app.css') return new Response(adminCss, { headers: { ...PAGE_HEADERS, 'content-type': 'text/css; charset=utf-8' } });
  if (path === ADMIN + '/print.js') return new Response(PRINT_JS, { headers: { ...PAGE_HEADERS, 'content-type': 'text/javascript; charset=utf-8' } });
  const isApi = path.startsWith(ADMIN + '/api/'), isPrint = path.startsWith(ADMIN + '/print/');
  if (!isApi && !isPrint) throw new Bad(404, 'Not found.');

  const m = req.method, route = path.slice((ADMIN + (isApi ? '/api' : '')).length);
  if (m !== 'GET') {
    // only this page may change anything: custom header + same origin (SameSite=Strict cookie as well)
    const origin = req.headers.get('origin');
    if (req.headers.get('x-enzo-admin') !== '1' || (origin && origin !== new URL(req.url).origin)) throw new Bad(403, 'Refused.');
  }
  if (route === '/login' && m === 'POST') return login(req, env);
  if (route === '/login/code' && m === 'POST') return loginCode(req, env);
  if (route === '/logout' && m === 'POST') {
    const t = cookieOf(req, COOKIE);
    if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha(t)).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }
  const user = await currentUser(req, env);
  if (!user) return isPrint ? new Response('Sign in to the admin first.', { status: 401, headers: PAGE_HEADERS }) : json({ error: 'Sign in again.', signin: true, configured: !!env.ADMIN_PASSWORD }, 401);
  if (route === '/me' && m === 'GET') return json({ user, role: ROLES[user.role].label, perms: ROLES[user.role].perms });
  // at most 60 changes a minute for each person (and device): far above normal use, it stops a runaway script or a stolen session
  if (m !== 'GET' && await tooMany(env, req, 'change:' + user.username, Number(env.CHANGE_LIMIT) || 60, 1) === true) throw new Bad(429, 'Too many changes in one minute. Wait a moment, then try again.');
  const ts = await twoStepApi(req, env, route, m, user, body);
  if (ts) return ts;
  const site = await siteApi(req, env, route, m, user, body);
  if (site) return site;
  const hq = await hqApi(req, env, route, m, user);
  if (hq) return hq;
  const stock = await stockApi(req, env, route, m, user);
  if (stock) return stock;
  const pos = await posApi(req, env, route, m, user);
  if (pos) return pos;
  return adminApi(req, env, route, m, user);
}

async function login(req, env) {
  const key = await tooMany(env, req, 'login', 5, 15, false);
  if (key === true) throw new Bad(429, 'Too many wrong passwords. Wait 15 minutes.');
  const b = await body(req, 1000);
  const username = text(b.username, 60).toLowerCase(), pw = String(b.password || '');
  let user = null;
  if (!username || username === 'owner') {
    if (!env.ADMIN_PASSWORD) throw new Bad(503, 'No owner password is set yet. Set ADMIN_PASSWORD in Cloudflare.');
    const [a, c] = await Promise.all([sha(pw), sha(env.ADMIN_PASSWORD)]);
    if (sameBytes(a, c)) user = OWNER;
  } else {
    const u = await env.DB.prepare('SELECT * FROM users WHERE username = ? AND active = 1').bind(username).first();
    const h = await hashPassword(pw, u ? u.pass_salt : undefined);   // same work whether or not the user exists
    if (u && sameBytes(h.hash, u.pass_hash)) user = u;
  }
  if (!user) {
    await env.DB.batch([env.DB.prepare('INSERT INTO limits (key) VALUES (?)').bind(key), auditStmt(env, username || 'owner', 'Failed sign-in', 'user', username || 'owner')]);
    throw new Bad(401, 'Wrong username or password.');
  }
  // two-step sign-in: the password was right, now the code from their authenticator app (see twostep.js)
  if (await twoStepOn(env, user.id)) {
    const ticket = await newTicket(env, user.id);
    await auditStmt(env, user, 'Password accepted, waiting for two-step code', 'user', user.username).run();
    return json({ two_step: true, ticket });
  }
  return startSession(req, env, user, key);
}
async function loginCode(req, env) {
  const key = await tooMany(env, req, 'login', 5, 15, false);
  if (key === true) throw new Bad(429, 'Too many wrong tries. Wait 15 minutes.');
  const b = await body(req, 1000);
  let r;
  try { r = await useTicket(env, b.ticket, b.code); }
  catch (e) { await env.DB.batch([env.DB.prepare('INSERT INTO limits (key) VALUES (?)').bind(key), auditStmt(env, 'unknown', 'Failed two-step code', 'user', '')]); throw e; }
  const user = r.userId === 0 ? (env.ADMIN_PASSWORD ? OWNER : null) : await env.DB.prepare('SELECT * FROM users WHERE id = ? AND active = 1').bind(r.userId).first();
  if (!user) throw new Bad(401, 'This account can no longer sign in.');
  if (r.backup) await auditStmt(env, user, 'Used a backup code to sign in', 'user', user.username).run();
  return startSession(req, env, user, key);
}
async function startSession(req, env, user, key) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
    env.DB.prepare('DELETE FROM limits WHERE key = ?').bind(key),
    env.DB.prepare("INSERT INTO sessions (token_hash, expires_at, agent, user_id) VALUES (?, datetime('now', ?), ?, ?)").bind(await sha(token), `+${SESSION_HOURS} hours`, text(req.headers.get('user-agent'), 200), user.id),
    ...(user.id ? [env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(user.id)] : []),
    auditStmt(env, user, 'Signed in', 'user', user.username)
  ]);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, SESSION_HOURS * 3600) });
}

/* Headers GitHub Pages cannot send. Used only if the Worker route is widened to shop.enzolhr.com/*;
   the pages' own CSP (in a meta tag) still applies, this adds what a meta tag cannot do. */
const SHOP_HEADERS = {
  'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()', 'content-security-policy': "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
  'strict-transport-security': 'max-age=31536000'
};
function withShopHeaders(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SHOP_HEADERS)) r.headers.set(k, v);
  return r;
}

// a server error puts one notification in the admin (bell), at most once in 30 minutes for the same address
async function reportError(env, path, e) {
  try {
    const title = 'Server error on ' + String(path).replace(/\d+/g, '#').slice(0, 80);
    const recent = await env.DB.prepare("SELECT 1 AS x FROM notifications WHERE kind = 'error' AND title = ? AND at > datetime('now', '-30 minutes')").bind(title).first();
    if (!recent) await notifyStmt(env, 'error', title, text(String(e && e.message || e), 300), '#/notifications').run();
  } catch (x) { /* never let the alert make things worse */ }
}

/* One-time stock clear the owner asked for on 24 Dec 2026 (backup in the project files, and every quantity is logged
   in stock_moves). Runs once, on the first request after this deploy; a settings row marks it done. */
let stockCleared = false;
async function clearStockOnce(env) {
  if (stockCleared || env.SKIP_ONE_TIME) return;
  if (await env.DB.prepare("SELECT 1 FROM settings WHERE key = 'stock_cleared_20261224'").first()) { stockCleared = true; return; }
  const note = "Cleared all stock on the owner's instruction, 24 Dec (backup kept)", rest = "ROUND(p.stock_m - COALESCE((SELECT SUM(t.metres_left) FROM thaans t WHERE t.product_id = p.id), 0), 2)";
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO settings (key, value) VALUES ('stock_cleared_20261224', ?)").bind(JSON.stringify({ at: new Date().toISOString() })),   // a second run fails here, so nothing is done twice
      env.DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, note, user) SELECT product_id, id, 'adjust', 'metre', -metres_left, ?, 'owner' FROM thaans WHERE metres_left > 0").bind(note),
      env.DB.prepare(`INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) SELECT p.id, 'adjust', 'metre', -${rest}, ?, 'owner' FROM products p WHERE ${rest} > 0`).bind(note),
      env.DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) SELECT id, 'adjust', 'piece', -stock, ?, 'owner' FROM products WHERE stock > 0").bind(note),
      env.DB.prepare('UPDATE thaans SET metres_left = 0 WHERE metres_left > 0'),
      env.DB.prepare("UPDATE products SET stock = 0, stock_m = 0, updated_at = datetime('now') WHERE stock > 0 OR stock_m > 0"),
      auditStmt(env, 'owner', 'Cleared all stock', 'inventory', '', note)
    ]);
  } catch (e) { if (!/UNIQUE|constraint/i.test(e.message)) throw e; }
  stockCleared = true;
}

/* One-time opening stock the owner asked for on 30 Dec 2026: 80 suits (320 m, A quality) of each shade that had never had
   stock entered. It goes through Fabric receiving like any other entry, so it is logged and can be cancelled there. The fixed
   batch name means it can only ever be saved once; a shade that already has stock or a receipt is left alone. */
const OPENING = ['ayrish-black', 'ayrish-navy', 'moses-teal', 'moses-navy', 'moses-black', 'moses-plum', 'moses-forest-green', 'moses-brown', 'moses-royal-blue'];
let openingTried = false;
export async function openingStockOnce(env) {
  if (openingTried) return;
  openingTried = true;   // one try per server start: a problem here must never slow or break the shop
  try {
    if (await env.DB.prepare("SELECT 1 FROM settings WHERE key = 'opening_stock_20261230'").first()) return;
    await ensureStock(env);
    const rows = (await env.DB.prepare(`SELECT p.id FROM products p WHERE p.slug IN (${OPENING.map(() => '?').join(',')}) AND p.stock_m = 0 AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.product_id = p.id AND r.voided_at IS NULL) ORDER BY p.id`).bind(...OPENING).all()).results;
    if (rows.length) await stockApi(new Request('https://shop.enzolhr.com/receiving', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      batch: 'opening-80-suits-20261230', type: 'dyeing', supplier_name: 'Source to confirm (Ayrish, Moses)', received_on: '2026-12-30',
      ref: "80 suits a shade on the owner's instruction, 30 Dec. Source and cost to confirm.", lines: rows.map(r => ({ product_id: r.id, metres: '320' })) }) }), env, '/receiving', 'POST', OWNER);
    await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('opening_stock_20261230', ?)").bind(JSON.stringify({ at: new Date().toISOString(), shades: rows.length })).run();
  } catch (e) { console.error('opening stock', e && e.message); }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    try {
      await clearStockOnce(env);
      if (!env.SKIP_ONE_TIME) await openingStockOnce(env);
      // enzolhr.com reaches this server only for its visit counter; anything else there is GitHub Pages' to answer
      if (SITES[url.hostname] === 'main') return path === '/api/hit' ? await hit(req, env, 'main') : await fetch(req);
      if (path === ADMIN || path.startsWith(ADMIN + '/')) return await adminRoute(req, env, path);
      if (path.startsWith('/api/')) return await publicApi(req, env, path);
      return withShopHeaders(await fetch(req)); // not ours: let GitHub Pages answer
    } catch (e) {
      if (e instanceof Bad) return json({ error: e.message, ...(e.suspended ? { suspended: true } : {}), ...(e.revoked ? { revoked: true } : {}) }, e.status);
      console.error(e && e.stack || e);
      await reportError(env, path, e);
      return json({ error: 'Something went wrong. Try again in a moment.' }, 500);
    }
  }
};
export { can };
