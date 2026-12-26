/* Admin API. Every route checks the signed-in user's role on the server. */
import { resolveSlides, cleanSlides, slideTags, SLIDE_TAG, TONES, BUILTIN } from './slides.js';
import { metreMode, cutsOf, cutPrices, pieceLen, DEFAULT_CUTS } from './lib.js';
import { Bad, json, text, longText, int, optInt, num, slugify, money, phoneKey, body, csv, esc, getSettings, checkBank, catalogue, imgUrls, auditStmt, notifyStmt, stockAlerts, hashPassword, ROLES, can, need, range, DAY, SPEC_FIELDS, cleanSpecs, metresIn, piecesIn, METRE_STEPS } from './lib.js';
import { dashboard, analytics, analyticsCsv, finance } from './reports.js';
import { visitors, visitorsCsv } from './visitors.js';
import { earnStmts, voucherBackStmts } from './rewards.js';

const STATUSES = ['pending', 'confirmed', 'processing', 'ready', 'dispatched', 'delivered', 'cancelled', 'refunded'];
const OPEN = "('pending', 'confirmed', 'processing', 'ready')";
// forward moves an order may make by hand; cancelling and refunding have their own actions
const NEXT = { pending: ['confirmed', 'processing', 'ready', 'dispatched'], confirmed: ['processing', 'ready', 'dispatched'], processing: ['ready', 'dispatched'], ready: ['dispatched'], dispatched: ['delivered'], delivered: [], cancelled: [], refunded: [] };
const LABEL = { pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing', ready: 'Ready for dispatch', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded' };
export const PRINT_JS = "document.querySelectorAll('[data-print]').forEach(function(b){b.onclick=function(){print()}})";

// with stock in metres there is one way in and one way out (stock.js); the older routes below only serve piece stock
const ONE_WAY = 'Stock is entered in Fabric receiving and Stock issuance now. Reload the admin to see them.';

/* ---------- products ---------- */
function productFields(b, user, old = {}) {
  const status = ['active', 'draft', 'archived'].includes(b.status) ? b.status : (old.status || 'active');
  const p = {
    title: text(b.title, 80), slug: slugify(b.slug || b.title || ''), code: text(b.code, 30).toUpperCase(), article: text(b.article, 60) || null,
    quality: text(b.quality, 60), fabric_type: text(b.fabric_type, 60) || null, finish: text(b.finish, 60) || null, colour: text(b.colour, 40), colour_hex: text(b.colour_hex, 7),
    grade: b.grade === 'A' || b.grade === 'B' ? b.grade : null, status,
    length_m: b.length_m === '' || b.length_m == null ? null : metresIn(b.length_m, 0.25, 100), price_pkr: int(b.price_pkr, 1, 10000000), price_per_m: optInt(b.price_per_m, 1, 1000000),
    show_stock: b.show_stock ? 1 : 0, visible: b.visible === false || b.visible === 0 ? 0 : 1,
    description: longText(b.description, 1000), note: longText(b.note, 500), sort: int(b.sort || 0, -10000, 10000),
    seo_title: text(b.seo_title, 70) || null, seo_desc: text(b.seo_desc, 170) || null
  };
  // only when sent: the fabric form no longer has cost boxes (cost comes from Fabric receiving)
  if (can(user, 'products.cost')) { if ('cost_price' in b) p.cost_price = optInt(b.cost_price, 0, 10000000); if ('cost_per_m' in b) p.cost_per_m = optInt(b.cost_per_m, 0, 1000000); }
  if (!p.title || !p.slug || !p.code || !p.quality || !p.colour) throw new Bad(400, 'Fill in the fabric name, SKU, fabric quality and shade name.');
  if (!/^#[0-9a-f]{6}$/i.test(p.colour_hex)) throw new Bad(400, 'The shade swatch must look like #1F2F63.');
  return p;
}
const uniqueMsg = e => /UNIQUE/i.test(e.message) ? 'That SKU or web address is already used by another product.' : e.message;
const hideCost = (user, p) => { if (!can(user, 'products.cost')) { delete p.cost_price; delete p.cost_per_m; } return p; };

/* sold / reserved / damaged per product, from orders and the stock log */
async function stockFigures(env, productId) {
  const where = productId ? 'WHERE oi.product_id = ?' : '';
  const args = productId ? [productId] : [];
  const [ord, dmg] = await env.DB.batch([
    env.DB.prepare(`SELECT oi.product_id, oi.unit,
      SUM(CASE WHEN o.status IN ('dispatched', 'delivered') OR (o.status IN ${OPEN} AND o.paid_amount >= o.total) THEN oi.qty ELSE 0 END) AS sold,
      SUM(CASE WHEN o.status IN ${OPEN} AND o.paid_amount < o.total THEN oi.qty ELSE 0 END) AS reserved
      FROM order_items oi JOIN orders o ON o.id = oi.order_id ${where} GROUP BY oi.product_id, oi.unit`).bind(...args),
    env.DB.prepare(`SELECT product_id, unit, -SUM(qty) AS damaged FROM stock_moves WHERE kind IN ('damage', 'wastage') ${productId ? 'AND product_id = ?' : ''} GROUP BY product_id, unit`).bind(...args)
  ]);
  const f = {};
  const get = (id, unit) => (f[id] = f[id] || { piece: { sold: 0, reserved: 0, damaged: 0 }, metre: { sold: 0, reserved: 0, damaged: 0 } })[unit];
  ord.results.forEach(r => Object.assign(get(r.product_id, r.unit), { sold: r.sold || 0, reserved: r.reserved || 0 }));
  dmg.results.forEach(r => { get(r.product_id, r.unit).damaged = r.damaged || 0; });
  return id => f[id] || { piece: { sold: 0, reserved: 0, damaged: 0 }, metre: { sold: 0, reserved: 0, damaged: 0 } };
}

/* ---------- orders ---------- */
// undo the stock taken by an order: each sale line back to its product (and thaan), once
export async function releaseStmts(env, orderId, user, why) {
  const done = await env.DB.prepare("SELECT 1 FROM stock_moves WHERE order_id = ? AND kind = 'release' LIMIT 1").bind(orderId).first();
  if (done) return [];
  const sales = (await env.DB.prepare("SELECT m.*, p.length_m FROM stock_moves m JOIN products p ON p.id = m.product_id WHERE m.order_id = ? AND m.kind = 'sale'").bind(orderId).all()).results;
  const s = [], M = metreMode(await getSettings(env));
  for (const m of sales) {
    // a piece sold before stock was counted in metres goes back as metres: one piece length each
    if (M && m.unit === 'piece') { m.unit = 'metre'; m.qty = Math.round(m.qty * pieceLen(m) * 100) / 100; m.thaan_id = null; }
    s.push(env.DB.prepare(`UPDATE products SET ${m.unit === 'metre' ? 'stock_m = ROUND(stock_m + ?, 2)' : 'stock = stock + ?'} WHERE id = ?`).bind(-m.qty, m.product_id));
    if (m.thaan_id) s.push(env.DB.prepare('UPDATE thaans SET metres_left = ROUND(metres_left + ?, 2) WHERE id = ?').bind(-m.qty, m.thaan_id));
    s.push(env.DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, order_id, note, user) VALUES (?, ?, 'release', ?, ?, ?, ?, ?)").bind(m.product_id, m.thaan_id, m.unit, -m.qty, orderId, why, user.username));
  }
  return s;
}

function orderFilter(u) {
  const q = u.searchParams, where = [], args = [];
  const st = q.get('status') || '', pay = q.get('pay') || '', term = text(q.get('q'), 60);
  if (STATUSES.includes(st)) { where.push('o.status = ?'); args.push(st); }
  if (st === 'open') where.push(`o.status IN ${OPEN}`);
  if (st === 'late') where.push(`o.paid_amount = 0 AND o.status IN ${OPEN} AND o.hold_until < datetime('now')`);
  if (pay === 'unpaid') where.push("o.paid_amount = 0 AND o.status NOT IN ('cancelled', 'refunded')");
  if (pay === 'partial') where.push('o.paid_amount > 0 AND o.paid_amount < o.total');
  if (pay === 'paid') where.push('o.paid_amount >= o.total');
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '')) { where.push(`${DAY('o.created_at')} >= ?`); args.push(q.get('from')); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '')) { where.push(`${DAY('o.created_at')} <= ?`); args.push(q.get('to')); }
  if (term) { where.push('(o.ref LIKE ? OR o.name LIKE ? OR o.phone LIKE ? OR o.city LIKE ? OR o.email LIKE ?)'); args.push(...Array(5).fill(`%${term}%`)); }
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
}

async function printDoc(env, id, kind) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  if (!o) throw new Bad(404, 'That order does not exist.');
  const items = (await env.DB.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(id).all()).results;
  const S = await getSettings(env), slip = kind === 'slip';
  const qty = i => i.unit === 'metre' ? `${i.qty} m` : `${i.qty} ${i.qty === 1 ? 'piece' : 'pieces'}`;
  const date = new Date(o.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${slip ? 'Packing slip' : 'Invoice'} ${esc(o.ref)}</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/secure-admin-portal/app.css"><script src="/secure-admin-portal/print.js" defer></script></head>
<body class="doc"><div class="doc-tools"><button type="button" data-print>Print</button></div><article class="doc-page">
<header class="doc-h"><img src="/img/logo.webp" alt="ENZO Textiles" width="320" height="122"><div><h1>${slip ? 'Packing slip' : 'Invoice'}</h1><p>${esc(o.ref)}<br>${date}</p></div></header>
<section class="doc-two"><div><p class="eyebrow">${slip ? 'Ship to' : 'Bill to'}</p><p><b>${esc(o.name)}</b><br>${esc(o.phone)}${o.email ? '<br>' + esc(o.email) : ''}<br>${esc(o.address)}${o.address ? '<br>' : ''}${esc(o.city)}</p><p>${o.method === 'pickup' ? 'Pickup in Lahore' : 'Delivery'}${o.courier ? ` · ${esc(o.courier)} ${esc(o.tracking)}` : ''}</p></div>
<div><p class="eyebrow">From</p><p><b>ENZO Textiles</b><br>Lahore, Pakistan<br>+${esc(S.whatsapp || '')}<br>${esc(S.email || '')}</p></div></section>
<table><thead><tr><th>Item</th><th>Shade</th>${slip ? '' : '<th>Grade</th>'}<th class="num">Quantity</th>${slip ? '<th>Packed</th>' : '<th class="num">Price</th><th class="num">Amount</th>'}</tr></thead><tbody>
${items.map(i => `<tr><td>${esc(i.title)}<br><small>${esc(i.code)}</small></td><td>${esc(i.colour || '')}</td>${slip ? '' : `<td>${esc(i.grade || '')}</td>`}<td class="num">${qty(i)}</td>${slip ? '<td>☐</td>' : `<td class="num">${money(i.price)}${i.unit === 'metre' ? ' / m' : ''}</td><td class="num">${money(i.line_total)}</td>`}</tr>`).join('')}
</tbody></table>
${slip ? `<p class="doc-note">${esc(o.note)}</p>` : `<table class="doc-sum"><tbody><tr><td>Subtotal</td><td class="num">${money(o.subtotal)}</td></tr>${o.discount ? `<tr><td>Discount ${esc(o.discount_code || '')}</td><td class="num">−${money(o.discount)}</td></tr>` : ''}<tr><td>${esc(o.shipping_note || 'Delivery')}</td><td class="num">${money(o.shipping)}</td></tr><tr class="doc-total"><td>Total</td><td class="num">${money(o.total)}</td></tr><tr><td>Paid</td><td class="num">${money(o.paid_amount - o.refunded)}</td></tr><tr><td><b>Balance due</b></td><td class="num"><b>${money(Math.max(0, o.total - (o.paid_amount - o.refunded)))}</b></td></tr></tbody></table>`}
<footer class="doc-f">You receive unstitched fabric. Thank you for shopping with ENZO Textiles.</footer></article></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self'; frame-ancestors 'none'" } });
}

/* ---------- customers: built from orders, matched by phone ---------- */
async function customerStats(env) {
  const [cust, ords] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM customers'),
    env.DB.prepare("SELECT id, ref, phone, total, paid_amount, refunded, status, created_at FROM orders ORDER BY created_at")
  ]);
  const by = {};
  for (const o of ords.results) (by[phoneKey(o.phone)] = by[phoneKey(o.phone)] || []).push(o);
  const now = Date.now();
  const list = cust.results.map(c => {
    const os = (by[c.phone] || []), live = os.filter(o => o.status !== 'cancelled');
    const spent = live.reduce((s, o) => s + o.paid_amount - o.refunded, 0), ordered = live.reduce((s, o) => s + o.total, 0);
    const last = os.length ? os[os.length - 1].created_at : c.last_at;
    return { ...c, orders: live.length, spent, ordered, aov: live.length ? Math.round(ordered / live.length) : 0, last_order: last, first_order: os.length ? os[0].created_at : c.first_at, days_since: Math.floor((now - new Date(last.replace(' ', 'T') + 'Z')) / 864e5) };
  });
  const vip = new Set(list.filter(c => c.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, Math.max(1, Math.ceil(list.length * 0.1))).map(c => c.phone));
  list.forEach(c => { c.segment = c.days_since > 90 && c.orders ? 'lapsed' : vip.has(c.phone) ? 'vip' : c.orders > 1 ? 'returning' : 'new'; });
  return { list, by };
}

/* ---------- photos ---------- */
export async function saveImage(req, env, productId, tag) {
  const form = await req.formData();
  const isWebp = async f => { if (!f || typeof f === 'string' || f.size > 1900000) return null; const b = new Uint8Array(await f.arrayBuffer()); return String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' ? b : null; };
  const [a, c] = await Promise.all([isWebp(form.get('big')), isWebp(form.get('small'))]);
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


/* The users table's role list is fixed by a CHECK rule. Roles added later (the website roles) need it widened, which SQLite
   does by copying the table. Done once, in one transaction, only when someone is first given a newer role. */
async function ensureRoleList(env, role) {
  const t = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").first();
  if (!t || t.sql.includes(`'${role}'`)) return;
  const list = Object.keys(ROLES).map(k => `'${k}'`).join(', ');
  await env.DB.batch([
    env.DB.prepare('DROP TABLE IF EXISTS users_v6'),
    env.DB.prepare(`CREATE TABLE users_v6 (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN (${list})), pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT)`),
    env.DB.prepare('INSERT INTO users_v6 (id, username, name, role, pass_hash, pass_salt, active, created_at, last_login_at) SELECT id, username, name, role, pass_hash, pass_salt, active, created_at, last_login_at FROM users'),
    env.DB.prepare('DROP TABLE users'),
    env.DB.prepare('ALTER TABLE users_v6 RENAME TO users')
  ]);
}

export async function adminApi(req, env, route, m, user) {
  const DB = env.DB, url = new URL(req.url), A = (...a) => auditStmt(env, user, ...a);
  let x, r;

  /* print documents (GET /print/...) */
  if ((x = route.match(/^\/print\/(invoice|slip)\/(\d+)$/))) { need(user, 'orders'); return printDoc(env, Number(x[2]), x[1]); }

  /* overview */
  if (route === '/dashboard' && m === 'GET') { need(user, 'dashboard'); return json(await dashboard(env, req, user)); }
  if (route === '/analytics' && m === 'GET') { need(user, 'reports'); return json(await analytics(env, req, user)); }
  if (route === '/analytics.csv' && m === 'GET') { need(user, 'reports'); return analyticsCsv(env, req, user); }
  // owner: everything; website roles with site.analytics: the same figures without IP addresses
  if (route === '/visitors' && m === 'GET') { if (!can(user, 'visitors')) need(user, 'site.analytics'); return visitors(env, req, { ips: can(user, 'visitors') }); }
  if (route === '/visitors.csv' && m === 'GET') { need(user, 'visitors'); await auditStmt(env, user, 'Downloaded visitor log', 'visitors', '', new URL(req.url).search.slice(0, 120)).run(); return visitorsCsv(env, req); }
  if (route === '/finance' && m === 'GET') { need(user, 'finance'); return json(await finance(env, req)); }
  if (route === '/pulse' && m === 'GET') {
    if (!can(user, 'dashboard')) return json({ last: 0, unread: 0, new_orders: 0, new_enquiries: 0 });
    r = await DB.prepare("SELECT (SELECT COALESCE(MAX(id), 0) FROM notifications) AS last, (SELECT COUNT(*) FROM notifications WHERE read = 0) AS unread, (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS new_orders, (SELECT COUNT(*) FROM enquiries WHERE status = 'new') AS new_enquiries").first();
    return json(r);
  }

  /* notifications */
  if (route.startsWith('/notifications')) need(user, 'dashboard');
  if (route === '/notifications' && m === 'GET') return json((await DB.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 60').all()).results);
  if (route === '/notifications/read' && m === 'POST') {
    const b = await body(req);
    if (b.all) await DB.prepare('UPDATE notifications SET read = 1 WHERE read = 0').run();
    else await DB.prepare('UPDATE notifications SET read = 1 WHERE id = ?').bind(int(b.id, 1)).run();
    return json({ ok: true });
  }

  /* products */
  if (route === '/products' && m === 'GET') {
    need(user, 'products');
    const fig = await stockFigures(env), list = await catalogue(env, true);
    const thaans = (await DB.prepare('SELECT product_id, COUNT(*) AS n FROM thaans WHERE metres_left > 0 GROUP BY product_id').all()).results;
    return json(list.map(p => hideCost(user, { ...p, figures: fig(p.id), thaans: (thaans.find(t => t.product_id === p.id) || {}).n || 0 })));
  }
  if (route === '/products' && m === 'POST') {
    need(user, 'products');
    const b = await body(req), p = productFields(b, user);
    let stock = b.stock === '' || b.stock == null || String(b.stock).trim() === '0' ? 0 : piecesIn(b.stock, 0, 100000);
    let stockM = b.stock_m === '' || b.stock_m == null || /^\s*0*(\.0*)?\s*$/.test(String(b.stock_m)) ? 0 : metresIn(b.stock_m, 0, 1000000);
    if ((stock || stockM) && metreMode(await getSettings(env))) throw new Bad(400, 'Save the fabric first, then record its metres in Fabric receiving.');
    const keys = Object.keys(p);
    try { r = await DB.prepare(`INSERT INTO products (${keys.join(', ')}, stock, stock_m) VALUES (${keys.map(() => '?').join(', ')}, ?, ?) RETURNING id`).bind(...Object.values(p), stock, stockM).first(); }
    catch (e) { throw new Bad(409, uniqueMsg(e)); }
    const s = [A('Created product', 'product', r.id, `${p.title} (${p.code}) at ${money(p.price_pkr)}`)];
    if (stock) s.push(DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) VALUES (?, 'receive', 'piece', ?, 'Opening stock for a new product', ?)").bind(r.id, stock, user.username));
    if (stockM) s.push(DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) VALUES (?, 'receive', 'metre', ?, 'Opening stock for a new product', ?)").bind(r.id, stockM, user.username));
    await DB.batch(s);
    return json({ id: r.id, slug: p.slug });
  }
  if (route === '/products/bulk' && m === 'POST') {
    need(user, 'products');
    const b = await body(req), ids = (b.ids || []).map(Number).filter(n => n > 0).slice(0, 500);
    if (!ids.length) throw new Bad(400, 'Select at least one product.');
    const IN = `id IN (${ids.map(() => '?').join(',')})`;
    let sql, args = [], what;
    if (b.action === 'status' && ['active', 'draft', 'archived'].includes(b.value)) { sql = `status = ?`; args = [b.value]; what = `Status set to ${b.value}`; }
    else if (b.action === 'visible') { sql = 'visible = ?'; args = [b.value ? 1 : 0]; what = b.value ? 'Shown in the shop' : 'Hidden from the shop'; }
    else if (b.action === 'category' && text(b.value, 60)) { sql = 'quality = ?'; args = [text(b.value, 60)]; what = `Category set to ${text(b.value, 60)}`; }
    else if (b.action === 'grade' && ['A', 'B', ''].includes(b.value)) { sql = 'grade = ?'; args = [b.value || null]; what = `Grade set to ${b.value || 'not set'}`; }
    else if (b.action === 'price_pct') { const v = num(b.value, -90, 500); sql = 'price_pkr = MAX(1, CAST(ROUND(price_pkr * (1 + ? / 100.0)) AS INTEGER)), price_per_m = CASE WHEN price_per_m IS NULL THEN NULL ELSE MAX(1, CAST(ROUND(price_per_m * (1 + ? / 100.0)) AS INTEGER)) END'; args = [v, v]; what = `Prices changed by ${v}%`; }
    else if (b.action === 'price_set') { const v = int(b.value, 1, 10000000); sql = 'price_pkr = ?'; args = [v]; what = `Piece price set to ${money(v)}`; }
    else throw new Bad(400, 'Choose what to change from the list.');
    const before = b.action.startsWith('price') ? (await DB.prepare(`SELECT id, title, price_pkr FROM products WHERE ${IN}`).bind(...ids).all()).results : [];
    await DB.batch([DB.prepare(`UPDATE products SET ${sql}, updated_at = datetime('now') WHERE ${IN}`).bind(...args, ...ids), A('Bulk update', 'product', ids.join(','), what + (before.length ? '. Before: ' + before.map(p => `${p.title} ${money(p.price_pkr)}`).join('; ') : ''))]);
    return json({ ok: true, count: ids.length });
  }
  if ((x = route.match(/^\/products\/(\d+)$/))) {
    const id = Number(x[1]);
    if (m === 'GET') {
      need(user, 'products');
      const p = (await catalogue(env, true)).find(p => p.id === id);
      if (!p) throw new Bad(404, 'That fabric no longer exists. It may have been deleted.');
      return json(hideCost(user, { ...p, figures: (await stockFigures(env, id))(id) }));
    }
    if (m === 'PUT') {
      need(user, 'products');
      const old = await DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
      if (!old) throw new Bad(404, 'That fabric no longer exists. It may have been deleted.');
      const p = productFields(await body(req), user, old);
      const changes = Object.keys(p).filter(k => String(p[k] ?? '') !== String(old[k] ?? '') && !['description', 'note'].includes(k)).map(k => `${k}: ${old[k] ?? '—'} → ${p[k] ?? '—'}`);
      try { await DB.batch([DB.prepare(`UPDATE products SET ${Object.keys(p).map(k => k + ' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...Object.values(p), id), A(changes.some(c => /^price|^cost/.test(c)) ? 'Changed price' : 'Edited product', 'product', id, `${p.title}: ${changes.join('; ') || 'text only'}`)]); }
      catch (e) { throw new Bad(409, uniqueMsg(e)); }
      return json({ ok: true, slug: p.slug });
    }
    if (m === 'DELETE') {
      need(user, 'products.delete');
      const used = await DB.prepare('SELECT COUNT(*) AS n FROM order_items WHERE product_id = ?').bind(id).first();
      if (used.n) throw new Bad(409, 'This product has orders, so it is kept for your records. Archive it instead.');
      const p = await DB.prepare('SELECT title, code FROM products WHERE id = ?').bind(id).first();
      await DB.batch([DB.prepare('DELETE FROM products WHERE id = ?').bind(id), A('Deleted product', 'product', id, p ? `${p.title} (${p.code})` : '')]);
      return json({ ok: true });
    }
  }
  if ((x = route.match(/^\/products\/(\d+)\/images$/))) {
    need(user, 'products');
    if (m === 'POST') return saveImage(req, env, Number(x[1]), null);
    if (m === 'PUT') {
      const order = (await body(req)).order;
      if (!Array.isArray(order)) throw new Bad(400, 'The new photo order did not arrive. Reload the page and try again.');
      await DB.batch(order.map((id, i) => DB.prepare('UPDATE images SET pos = ? WHERE id = ? AND product_id = ?').bind(i, Number(id), Number(x[1]))));
      return json({ ok: true });
    }
  }
  if ((x = route.match(/^\/images\/(\d+)$/)) && m === 'DELETE') { need(user, 'products'); await DB.prepare("DELETE FROM images WHERE id = ? AND (tag IS NULL OR tag != 'site')").bind(Number(x[1])).run(); return json({ ok: true }); }
  if ((x = route.match(/^\/banner\/([a-z0-9-]{1,22})$/)) && m === 'POST' && SLIDE_TAG.test(x[1])) { need(user, 'content'); return saveImage(req, env, null, x[1]); }
  if ((x = route.match(/^\/banner\/([a-z0-9-]{1,22})$/)) && m === 'DELETE' && SLIDE_TAG.test(x[1])) {
    need(user, 'content');
    await DB.batch([DB.prepare('DELETE FROM images WHERE tag = ?').bind(x[1]), A('Removed slide photo', 'settings', x[1], '')]);
    return json({ ok: true });
  }

  /* inventory */
  if (route === '/inventory' && m === 'GET') {
    need(user, 'inventory');
    const fig = await stockFigures(env), costs = can(user, 'products.cost');
    const [prods, th] = await DB.batch([
      DB.prepare('SELECT id, slug, code, title, article, quality, colour, colour_hex, grade, status, stock, stock_m, price_pkr, price_per_m, cost_price, cost_per_m FROM products ORDER BY quality, article, sort, id'),
      DB.prepare('SELECT product_id, grade, COUNT(*) AS n, SUM(metres_left) AS left, SUM(metres_left * cost_per_m) AS cost, SUM(CASE WHEN cost_per_m IS NULL THEN metres_left ELSE 0 END) AS uncosted FROM thaans GROUP BY product_id, grade')
    ]);
    return json(prods.results.map(p => {
      const t = th.results.filter(t => t.product_id === p.id), onThaans = t.reduce((s, x) => s + (x.left || 0), 0);
      const metreCost = t.reduce((s, x) => s + (x.cost || 0), 0) + ((p.stock_m - onThaans) + t.reduce((s, x) => s + (x.uncosted || 0), 0)) * (p.cost_per_m || 0);
      const valued = p.cost_price != null || p.cost_per_m != null || t.some(x => x.cost);
      const row = { ...p, figures: fig(p.id), thaans: t.reduce((s, x) => s + x.n, 0), b_metres: t.filter(x => x.grade === 'B').reduce((s, x) => s + (x.left || 0), 0), untracked_m: Math.max(0, Math.round((p.stock_m - onThaans) * 100) / 100), retail_value: p.stock * p.price_pkr + p.stock_m * (p.price_per_m || 0), cost_value: valued ? Math.round(p.stock * (p.cost_price || 0) + metreCost) : null };
      if (!costs) { delete row.cost_price; delete row.cost_per_m; delete row.cost_value; }
      return row;
    }));
  }
  if (route === '/inventory/moves' && m === 'GET') {
    need(user, 'inventory');
    const q = url.searchParams, where = [], args = [];
    if (q.get('product')) { where.push('m.product_id = ?'); args.push(Number(q.get('product'))); }
    if (q.get('kind')) { where.push('m.kind = ?'); args.push(text(q.get('kind'), 20)); }
    if (q.get('thaan')) { where.push('m.thaan_id = ?'); args.push(Number(q.get('thaan'))); }
    const rows = (await DB.prepare(`SELECT m.*, p.title, p.code, t.code AS thaan_code, o.ref FROM stock_moves m LEFT JOIN products p ON p.id = m.product_id LEFT JOIN thaans t ON t.id = m.thaan_id LEFT JOIN orders o ON o.id = m.order_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.id DESC LIMIT 1000`).bind(...args).all()).results;
    return q.get('format') === 'csv' ? csv(rows, ['at', 'code', 'title', 'thaan_code', 'kind', 'unit', 'qty', 'ref', 'note', 'user'], 'enzo-stock-movements') : json(rows);
  }
  if ((x = route.match(/^\/inventory\/(\d+)$/)) && m === 'GET') {
    need(user, 'inventory');
    const id = Number(x[1]);
    const p = await DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!p) throw new Bad(404, 'That fabric no longer exists. It may have been deleted.');
    const thaans = (await DB.prepare('SELECT * FROM thaans WHERE product_id = ? ORDER BY metres_left = 0, received_at, id').bind(id).all()).results;
    if (!can(user, 'products.cost')) { delete p.cost_price; delete p.cost_per_m; thaans.forEach(t => delete t.cost_per_m); }
    return json({ product: p, thaans, figures: (await stockFigures(env, id))(id) });
  }
  // receive / damage / wastage / adjust / return, for whole pieces or metres
  if ((x = route.match(/^\/inventory\/(\d+)\/move$/)) && m === 'POST') {
    need(user, 'inventory');
    const id = Number(x[1]), b = await body(req);
    const p = await DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!p) throw new Bad(404, 'That fabric no longer exists. It may have been deleted.');
    if (metreMode(await getSettings(env))) throw new Bad(410, ONE_WAY);
    const unit = b.unit === 'metre' ? 'metre' : 'piece', kind = String(b.kind);
    if (!['receive', 'damage', 'wastage', 'adjust', 'return'].includes(kind)) throw new Bad(400, 'Choose what happened to the stock.');
    if (kind === 'wastage' && unit === 'piece') throw new Bad(400, 'Wastage is recorded in metres.');
    let qty = unit === 'metre' ? metresIn(b.qty, -100000, 100000, kind === 'adjust') : piecesIn(b.qty, kind === 'adjust' ? -100000 : 1, 100000);
    if (!qty) throw new Bad(400, 'Enter a quantity above zero.');
    if (kind !== 'adjust') qty = ['damage', 'wastage'].includes(kind) ? -Math.abs(qty) : Math.abs(qty);
    const note = longText(b.note, 300);
    if (kind === 'adjust' && note.length < 3) throw new Bad(400, 'Give a reason for the adjustment.');
    const thaan = b.thaan_id ? await DB.prepare('SELECT * FROM thaans WHERE id = ? AND product_id = ?').bind(Number(b.thaan_id), id).first() : null;
    if (b.thaan_id && !thaan) throw new Bad(404, 'That thaan does not belong to this product.');
    if (thaan && unit !== 'metre') throw new Bad(400, 'Thaans are counted in metres.');
    const col = unit === 'metre' ? 'stock_m' : 'stock', current = p[col];
    const s = [
      DB.prepare(`UPDATE products SET ${col} = ${col === 'stock_m' ? 'ROUND(stock_m + ?, 2)' : 'stock + ?'}, updated_at = datetime('now') WHERE id = ?`).bind(qty, id),
      ...(thaan ? [DB.prepare('UPDATE thaans SET metres_left = ROUND(metres_left + ?, 2) WHERE id = ?').bind(qty, thaan.id)] : []),
      DB.prepare('INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, note, user) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, thaan ? thaan.id : null, kind, unit, qty, note, user.username),
      A(`Stock ${kind}`, 'product', id, `${p.title}${thaan ? ' thaan ' + thaan.code : ''}: ${qty > 0 ? '+' : ''}${qty} ${unit === 'metre' ? 'm' : 'pieces'}${note ? ' (' + note + ')' : ''}`)
    ];
    const big = unit === 'metre' ? Math.abs(qty) >= 50 : Math.abs(qty) >= 20;
    if (kind !== 'receive' && (big || (qty < 0 && current > 0 && Math.abs(qty) / current > 0.25))) s.push(notifyStmt(env, 'stock_unusual', `Large stock ${kind}: ${p.title}`, `${qty} ${unit === 'metre' ? 'm' : 'pieces'} by ${user.name}${note ? ': ' + note : ''}`, `#/stock/${id}`));
    try { await DB.batch(s); } catch (e) { if (/CHECK/i.test(e.message)) throw new Bad(409, 'There is not that much in stock. Stock cannot go below zero.'); throw e; }
    await stockAlerts(env, [id]);
    return json({ ok: true });
  }
  if (route === '/thaans' && m === 'POST') {
    need(user, 'inventory');
    if (metreMode(await getSettings(env))) throw new Bad(410, ONE_WAY);
    const b = await body(req), id = int(b.product_id, 1);
    const p = await DB.prepare('SELECT title FROM products WHERE id = ?').bind(id).first();
    if (!p) throw new Bad(404, 'That product does not exist.');
    const code = text(b.code, 40).toUpperCase(), metres = metresIn(b.metres, 0.5, 10000), grade = b.grade === 'B' ? 'B' : 'A';
    if (code.length < 2) throw new Bad(400, 'Enter the thaan number.');
    const cost = can(user, 'products.cost') ? optInt(b.cost_per_m, 0, 1000000) : null;
    // one transaction: the thaan, the product's metres and the log row are saved together or not at all
    try {
      await DB.batch([
        DB.prepare('INSERT INTO thaans (product_id, code, grade, metres_in, metres_left, cost_per_m, location, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, code, grade, metres, metres, cost, text(b.location, 60), longText(b.note, 300)),
        DB.prepare("UPDATE products SET stock_m = ROUND(stock_m + ?, 2), updated_at = datetime('now') WHERE id = ?").bind(metres, id),
        DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, note, user) SELECT ?, id, 'receive', 'metre', ?, ?, ? FROM thaans WHERE code = ?").bind(id, metres, `Thaan ${code} received, grade ${grade}`, user.username, code),
        A('Received thaan', 'thaan', code, `${p.title}: thaan ${code}, ${metres} m, grade ${grade}`)
      ]);
    } catch (e) { throw new Bad(409, /UNIQUE/i.test(e.message) ? 'That thaan number is already recorded.' : e.message); }
    return json({ ok: true });
  }
  if ((x = route.match(/^\/thaans\/(\d+)\/transfer$/)) && m === 'POST') {
    need(user, 'inventory');
    const t = await DB.prepare('SELECT * FROM thaans WHERE id = ?').bind(Number(x[1])).first();
    if (!t) throw new Bad(404, 'That thaan does not exist.');
    const to = text((await body(req)).location, 60);
    if (!to) throw new Bad(400, 'Enter where the thaan is going.');
    await DB.batch([
      DB.prepare('UPDATE thaans SET location = ? WHERE id = ?').bind(to, t.id),
      DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, note, user) VALUES (?, ?, 'transfer', 'metre', 0, ?, ?)").bind(t.product_id, t.id, `${t.location || 'Unassigned'} → ${to}`, user.username),
      A('Moved thaan', 'thaan', t.id, `${t.code}: ${t.location || 'Unassigned'} → ${to}`)
    ]);
    return json({ ok: true });
  }

  /* orders */
  if (route === '/orders' && m === 'GET') {
    need(user, 'orders');
    const f = orderFilter(url);
    r = await DB.prepare(`SELECT o.id, o.ref, o.created_at, o.name, o.phone, o.city, o.method, o.total, o.status, o.paid_amount, o.refunded, o.hold_until, (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS items FROM orders o ${f.sql} ORDER BY o.id DESC LIMIT 500`).bind(...f.args).all();
    return json(r.results);
  }
  if (route === '/orders.csv' && m === 'GET') {
    need(user, 'orders');
    const f = orderFilter(url);
    r = await DB.prepare(`SELECT o.ref, o.created_at, o.name, o.phone, o.email, o.city, o.address, o.method, o.status, o.subtotal, o.discount_code, o.discount, o.shipping, o.total, o.paid_amount, o.refunded, (o.total - o.paid_amount + o.refunded) AS balance, o.payment_method, o.payment_ref, o.courier, o.tracking, (SELECT GROUP_CONCAT(title || ' ' || COALESCE(colour, '') || ' x' || (CASE WHEN qty = CAST(qty AS INTEGER) THEN CAST(qty AS INTEGER) ELSE qty END) || ' ' || unit, '; ') FROM order_items WHERE order_id = o.id) AS items FROM orders o ${f.sql} ORDER BY o.id`).bind(...f.args).all();
    return csv(r.results, null, 'enzo-orders');
  }
  if ((x = route.match(/^\/orders\/(\d+)(?:\/(pay|failed|refund|cancel|status))?$/))) {
    need(user, 'orders');
    const id = Number(x[1]);
    const o = await DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
    if (!o) throw new Bad(404, 'That order does not exist.');
    const ev = t => DB.prepare('INSERT INTO order_events (order_id, text, user) VALUES (?, ?, ?)').bind(id, t, user.username);
    if (!x[2] && m === 'GET') {
      const [items, events, cust, pays, moves] = await DB.batch([
        DB.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(id),
        DB.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id DESC').bind(id),
        DB.prepare('SELECT * FROM customers WHERE phone = ?').bind(phoneKey(o.phone)),
        DB.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC').bind(id),
        DB.prepare('SELECT m.*, t.code AS thaan_code FROM stock_moves m LEFT JOIN thaans t ON t.id = m.thaan_id WHERE m.order_id = ? ORDER BY m.id').bind(id)
      ]);
      if (!can(user, 'products.cost')) items.results.forEach(i => delete i.unit_cost);
      return json({ ...o, items: items.results, events: events.results, customer: cust.results[0] || null, payments: pays.results, moves: moves.results, next: NEXT[o.status], can_pay: can(user, 'orders.pay'), can_refund: can(user, 'orders.refund') });
    }
    if (!x[2] && m === 'PUT') {
      const b = await body(req);
      const f = { name: text(b.name ?? o.name, 80), phone: text(b.phone ?? o.phone, 20), email: text(b.email ?? o.email, 120), city: text(b.city ?? o.city, 60), address: longText(b.address ?? o.address, 400), courier: text(b.courier ?? o.courier, 60), tracking: text(b.tracking ?? o.tracking, 80), admin_notes: longText(b.admin_notes ?? o.admin_notes, 2000), shipping: b.shipping === undefined || b.shipping === '' ? o.shipping : int(b.shipping, 0, 100000) };
      if (f.name.length < 2 || !/^[+0-9][0-9\s-]{8,18}$/.test(f.phone)) throw new Bad(400, 'Enter the customer’s name and a phone number such as 0300 1234567.');
      if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) throw new Bad(400, 'That email address does not look right.');
      const changed = Object.keys(f).filter(k => String(f[k]) !== String(o[k] ?? ''));
      if (!changed.length) return json({ ok: true });
      const total = o.subtotal - o.discount + f.shipping;
      await DB.batch([
        DB.prepare(`UPDATE orders SET ${Object.keys(f).map(k => k + ' = ?').join(', ')}, total = ?, updated_at = datetime('now') WHERE id = ?`).bind(...Object.values(f), total, id),
        ev('Edited: ' + changed.map(k => k === 'admin_notes' ? 'notes' : k === 'shipping' ? `delivery charge ${money(o.shipping)} → ${money(f.shipping)}` : k).join(', ')),
        A('Edited order', 'order', id, `${o.ref}: ` + changed.map(k => `${k}: ${k === 'admin_notes' ? '…' : o[k]} → ${k === 'admin_notes' ? '…' : f[k]}`).join('; '))
      ]);
      return json({ ok: true });
    }
    if (m !== 'POST') throw new Bad(405, 'Not allowed.');
    const b = await body(req);
    if (x[2] === 'status') {
      const st = String(b.status);
      if (!(NEXT[o.status] || []).includes(st)) throw new Bad(409, `An order that is ${LABEL[o.status].toLowerCase()} cannot become ${(LABEL[st] || st).toLowerCase()}.`);
      const earn = st === 'delivered' ? await earnStmts(env, o, user) : [];
      await DB.batch([DB.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(st, id), ev(`Status: ${LABEL[st]}`), A('Changed order status', 'order', id, `${o.ref}: ${LABEL[o.status]} → ${LABEL[st]}`), ...earn, ...(earn.length ? [ev('Loyalty points added to the customer account')] : [])]);
      return json({ ok: true });
    }
    if (x[2] === 'pay') {
      need(user, 'orders.pay');
      if (['cancelled', 'refunded'].includes(o.status)) throw new Bad(409, 'This order is closed.');
      const due = o.total - (o.paid_amount - o.refunded), amount = int(b.amount, 1, 100000000), method = text(b.method, 40), ref = text(b.reference, 80);
      if (amount > due) throw new Bad(400, `The balance due is ${money(due)}.`);
      if (!method) throw new Bad(400, 'Choose how it was paid.');
      await DB.batch([
        DB.prepare('INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, 'payment', amount, method, ref, longText(b.note, 300), user.username),
        DB.prepare(`UPDATE orders SET paid_amount = paid_amount + ?, payment_method = ?, payment_ref = CASE WHEN ? != '' THEN ? ELSE payment_ref END, status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END, updated_at = datetime('now') WHERE id = ?`).bind(amount, method, ref, ref, id),
        DB.prepare('UPDATE customers SET spent = spent + ? WHERE phone = ?').bind(amount, phoneKey(o.phone)),
        ev(`Payment confirmed: ${money(amount)} by ${method}${ref ? ', ref ' + ref : ''}`),
        A('Recorded payment', 'order', id, `${o.ref}: ${money(amount)} by ${method}${ref ? ', ref ' + ref : ''}`),
        notifyStmt(env, 'payment', `Payment recorded for ${o.ref}`, `${money(amount)} by ${method}, recorded by ${user.name}`, `#/orders/${id}`)
      ]);
      return json({ ok: true });
    }
    if (x[2] === 'failed') {
      need(user, 'orders.pay');
      const amount = int(b.amount || 0, 0, 100000000), method = text(b.method, 40), note = longText(b.note, 300);
      await DB.batch([
        DB.prepare("INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (?, 'failed', ?, ?, ?, ?, ?)").bind(id, amount, method, text(b.reference, 80), note, user.username),
        ev(`Payment failed${amount ? ': ' + money(amount) : ''}${method ? ' by ' + method : ''}${note ? ' (' + note + ')' : ''}`),
        A('Recorded failed payment', 'order', id, `${o.ref}: ${note}`),
        notifyStmt(env, 'payment_failed', `Payment failed for ${o.ref}`, note || method, `#/orders/${id}`)
      ]);
      return json({ ok: true });
    }
    if (x[2] === 'refund') {
      need(user, 'orders.refund');
      const amount = int(b.amount, 1, 100000000), room = o.paid_amount - o.refunded, note = longText(b.note, 300);
      if (amount > room) throw new Bad(400, `You can refund up to ${money(room)}.`);
      if (note.length < 3) throw new Bad(400, 'Give a reason for the refund.');
      const full = amount === room, restock = full && b.restock === true;
      const s = [
        DB.prepare("INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (?, 'refund', ?, ?, ?, ?, ?)").bind(id, amount, text(b.method, 40), text(b.reference, 80), note, user.username),
        DB.prepare(`UPDATE orders SET refunded = refunded + ?, status = CASE WHEN ? THEN 'refunded' ELSE status END, updated_at = datetime('now') WHERE id = ?`).bind(amount, full ? 1 : 0, id),
        DB.prepare('UPDATE customers SET spent = MAX(0, spent - ?) WHERE phone = ?').bind(amount, phoneKey(o.phone)),
        ev(`Refund: ${money(amount)}, ${note}${full ? '. Order refunded in full' : ''}${restock ? ', stock returned' : ''}`),
        A('Recorded refund', 'order', id, `${o.ref}: ${money(amount)} (${note})`),
        notifyStmt(env, 'refund', `Refund on ${o.ref}`, `${money(amount)}: ${note}`, `#/orders/${id}`),
        ...(restock ? await releaseStmts(env, id, user, `Returned with refund of ${o.ref}`) : [])
      ];
      await DB.batch(s);
      return json({ ok: true });
    }
    if (x[2] === 'cancel') {
      if (['cancelled', 'refunded', 'delivered'].includes(o.status)) throw new Bad(409, `This order is already ${LABEL[o.status].toLowerCase()}.`);
      const reason = longText(b.reason, 300), restock = b.restock !== false && o.status !== 'dispatched';
      await DB.batch([
        DB.prepare("UPDATE orders SET status = 'cancelled', cancel_reason = ?, updated_at = datetime('now') WHERE id = ?").bind(reason, id),
        ...(restock ? await releaseStmts(env, id, user, `Order ${o.ref} cancelled`) : []),
        ...(o.discount_code ? [DB.prepare('UPDATE discounts SET used = MAX(0, used - 1) WHERE code = ?').bind(o.discount_code)] : []),
        ...voucherBackStmts(env, o),
        DB.prepare('UPDATE customers SET orders = MAX(0, orders - 1) WHERE phone = ?').bind(phoneKey(o.phone)),
        ev(`Cancelled${restock ? ', stock put back on sale' : ''}${reason ? ': ' + reason : ''}`),
        A('Cancelled order', 'order', id, `${o.ref}${reason ? ': ' + reason : ''}`),
        notifyStmt(env, 'cancelled', `${o.ref} cancelled`, (reason || 'No reason given') + (o.paid_amount - o.refunded > 0 ? `. ${money(o.paid_amount - o.refunded)} was paid and may need a refund.` : ''), `#/orders/${id}`)
      ]);
      return json({ ok: true });
    }
  }

  /* customers */
  if (route === '/customers' && m === 'GET') {
    need(user, 'customers');
    const { list } = await customerStats(env), q = text(url.searchParams.get('q'), 60).toLowerCase(), seg = url.searchParams.get('segment');
    const out = list.filter(c => (!q || `${c.name} ${c.phone} ${c.city} ${c.email}`.toLowerCase().includes(q)) && (!seg || c.segment === seg)).sort((a, b) => b.last_order.localeCompare(a.last_order));
    return url.searchParams.get('format') === 'csv' ? csv(out, ['name', 'phone', 'email', 'city', 'address', 'segment', 'orders', 'ordered', 'spent', 'aov', 'first_order', 'last_order'], 'enzo-customers') : json(out);
  }
  if ((x = route.match(/^\/customers\/(\d+)$/))) {
    need(user, 'customers');
    const { list, by } = await customerStats(env), c = list.find(c => c.phone === x[1]);
    if (!c) throw new Bad(404, 'No customer has that phone number.');
    if (m === 'GET') return json({ ...c, history: (by[c.phone] || []).slice().reverse() });
    if (m === 'PUT') {
      const b = await body(req), email = text(b.email, 120);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Bad(400, 'That email address does not look right.');
      await DB.batch([DB.prepare('UPDATE customers SET name = ?, email = ?, city = ?, address = ?, notes = ? WHERE phone = ?').bind(text(b.name, 80), email, text(b.city, 60), longText(b.address, 400), longText(b.notes, 2000), x[1]), A('Edited customer', 'customer', x[1], text(b.name, 80))]);
      return json({ ok: true });
    }
  }

  /* finance: expenses */
  if (route === '/expenses' && m === 'POST') {
    need(user, 'finance');
    const b = await body(req), day = String(b.day || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Bad(400, 'Choose the date the expense was paid.');
    const cat = text(b.category, 40), amount = int(b.amount, 1, 100000000);
    if (!cat) throw new Bad(400, 'Choose a category.');
    await DB.batch([DB.prepare('INSERT INTO expenses (day, category, amount, note, user) VALUES (?, ?, ?, ?, ?)').bind(day, cat, amount, longText(b.note, 300), user.username), A('Recorded expense', 'expense', '', `${day} ${cat} ${money(amount)}`)]);
    return json({ ok: true });
  }
  if ((x = route.match(/^\/expenses\/(\d+)$/)) && m === 'DELETE') {
    need(user, 'finance');
    const e = await DB.prepare('SELECT * FROM expenses WHERE id = ?').bind(Number(x[1])).first();
    if (!e) throw new Bad(404, 'That expense was already deleted.');
    await DB.batch([DB.prepare('DELETE FROM expenses WHERE id = ?').bind(e.id), A('Deleted expense', 'expense', e.id, `${e.day} ${e.category} ${money(e.amount)}`)]);
    return json({ ok: true });
  }
  if (route === '/payments.csv' && m === 'GET') {
    need(user, 'finance');
    const R = range(req.url);
    r = await DB.prepare(`SELECT p.at, o.ref, o.name, p.kind, p.amount, p.method, p.reference, p.note, p.user FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.at >= ? AND p.at < ? ORDER BY p.at`).bind(R.start, R.end).all();
    return csv(r.results, ['at', 'ref', 'name', 'kind', 'amount', 'method', 'reference', 'note', 'user'], `enzo-payments-${R.from}-to-${R.to}`);
  }

  /* discount codes */
  if (route === '/discounts' && m === 'GET') { need(user, 'discounts'); return json((await DB.prepare('SELECT * FROM discounts ORDER BY created_at DESC').all()).results); }
  if (route === '/discounts' && m === 'POST') {
    need(user, 'discounts');
    const b = await body(req), code = text(b.code, 30).toUpperCase().replace(/[^A-Z0-9-]/g, ''), kind = b.kind === 'fixed' ? 'fixed' : 'percent';
    const value = int(b.value, 1, kind === 'percent' ? 100 : 10000000);
    const date = v => { if (!v) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Bad(400, 'Pick dates from the calendar.'); return v + ' 00:00:00'; };
    if (code.length < 3) throw new Bad(400, 'A code needs at least 3 letters or numbers, e.g. EID10.');
    try { await DB.batch([DB.prepare('INSERT INTO discounts (code, kind, value, min_total, starts_at, ends_at, max_uses, active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').bind(code, kind, value, int(b.min_total || 0, 0, 100000000), date(b.starts_at), date(b.ends_at), optInt(b.max_uses, 1, 1000000)), A('Created discount code', 'discount', code, `${kind === 'percent' ? value + '%' : money(value)} off`)]); }
    catch (e) { throw new Bad(409, /UNIQUE|PRIMARY/i.test(e.message) ? 'That code already exists.' : e.message); }
    return json({ ok: true });
  }
  if ((x = route.match(/^\/discounts\/([A-Z0-9-]+)$/))) {
    need(user, 'discounts');
    if (m === 'PUT') { const on = (await body(req)).active ? 1 : 0; await DB.batch([DB.prepare('UPDATE discounts SET active = ? WHERE code = ?').bind(on, x[1]), A(on ? 'Switched on discount code' : 'Switched off discount code', 'discount', x[1])]); return json({ ok: true }); }
    if (m === 'DELETE') {
      const d = await DB.prepare('SELECT used FROM discounts WHERE code = ?').bind(x[1]).first();
      if (d && d.used) throw new Bad(409, 'This code has been used, so it is kept for your records. Switch it off instead.');
      await DB.batch([DB.prepare('DELETE FROM discounts WHERE code = ?').bind(x[1]), A('Deleted discount code', 'discount', x[1])]);
      return json({ ok: true });
    }
  }

  /* enquiries */
  if (route === '/enquiries' && m === 'GET') { need(user, 'enquiries'); return json((await DB.prepare('SELECT * FROM enquiries ORDER BY id DESC LIMIT 500').all()).results); }
  if ((x = route.match(/^\/enquiries\/(\d+)$/)) && m === 'PUT') {
    need(user, 'enquiries');
    const st = (await body(req)).status;
    if (!['new', 'replied', 'closed'].includes(st)) throw new Bad(400, 'That order stage does not exist. Reload the page and try again.');
    await DB.prepare('UPDATE enquiries SET status = ? WHERE id = ?').bind(st, Number(x[1])).run();
    return json({ ok: true });
  }

  /* Count stock in metres: every whole piece becomes its length in metres, in one transaction, logged per shade.
     GET shows what would change and the price of each cut; POST does it (owner and Super Administrators only). */
  if (route === '/stock-unit' && m === 'GET') {
    need(user, 'inventory');
    const S = await getSettings(env), cuts = cutsOf(S);
    const rows = (await DB.prepare('SELECT id, code, title, colour, stock, stock_m, length_m, price_pkr, price_per_m, status FROM products ORDER BY quality, sort, id').all()).results;
    return json({ mode: metreMode(S) ? 'metre' : 'piece', cuts, can_switch: user.role === 'super', shades: rows.map(p => ({ id: p.id, code: p.code, title: p.title, status: p.status, pieces: p.stock, length_m: pieceLen(p), metres_now: p.stock_m, metres_after: Math.round((p.stock_m + p.stock * pieceLen(p)) * 100) / 100, cut_prices: cutPrices(p, S) })) });
  }
  if (route === '/stock-unit' && m === 'POST') {
    if (user.role !== 'super') throw new Bad(403, 'Only the owner or a Super Administrator can change how stock is counted.');
    const b = await body(req), S = await getSettings(env);
    const cuts = Array.isArray(b.cuts) ? [...new Set(b.cuts.map(c => metresIn(c, 0.5, 20)))].sort((a, c) => a - c).slice(0, 8) : cutsOf(S);
    if (!cuts.length) throw new Bad(400, 'Keep at least one cut length.');
    const s = [];
    if (!metreMode(S)) {
      const rows = (await DB.prepare('SELECT id, title, stock, length_m FROM products WHERE stock > 0').all()).results;
      for (const p of rows) {
        const add = Math.round(p.stock * pieceLen(p) * 100) / 100, note = `Counted in metres: ${p.stock} ${p.stock === 1 ? 'piece' : 'pieces'} of ${pieceLen(p)} m`;
        s.push(DB.prepare("UPDATE products SET stock_m = ROUND(stock_m + ?, 2), stock = 0, updated_at = datetime('now') WHERE id = ? AND stock = ?").bind(add, p.id, p.stock),
          DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) VALUES (?, 'adjust', 'piece', ?, ?, ?)").bind(p.id, -p.stock, note, user.username),
          DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) VALUES (?, 'adjust', 'metre', ?, ?, ?)").bind(p.id, add, note, user.username));
      }
      S.stock_unit = 'metre';
    }
    const before = cutsOf(S).join(', ');
    S.cuts = cuts;
    s.push(DB.prepare("INSERT INTO settings (key, value) VALUES ('shop', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(S)),
      A(s.length ? 'Counted stock in metres' : 'Changed cut lengths', 'settings', 'stock_unit', `Cuts ${cuts.join(', ')} m (before ${before} m)`));
    await DB.batch(s);
    return json({ ok: true, mode: 'metre', cuts });
  }

  /* settings, content, delivery and payment details */
  if (route === '/settings' && m === 'GET') {
    if (!can(user, 'content') && !can(user, 'settings')) throw new Bad(403, 'Your role does not allow this.');
    const S = await getSettings(env);
    const banner = (await DB.prepare("SELECT id, tag, url FROM images WHERE tag IN ('hero', 'hero-m') ORDER BY id DESC").all()).results;
    const pick = t => { const b = banner.find(i => i.tag === t); return b ? imgUrls(b).src : t === 'hero' ? '/img/hero.webp' : '/img/hero-m.webp'; };
    if (!can(user, 'settings')) { delete S.bank; delete S.raast; }
    const arts = (await DB.prepare("SELECT DISTINCT COALESCE(NULLIF(article, ''), quality) AS a FROM products ORDER BY a").all()).results.map(r => r.a).filter(Boolean);
    return json({ ...S, _slides: await resolveSlides(env, S), _slide_opts: { tones: TONES, builtin: BUILTIN }, _banner: { hero: pick('hero'), 'hero-m': pick('hero-m') }, _publish: !!env.GH_TOKEN, _articles: arts, _spec_fields: SPEC_FIELDS });
  }
  if (route === '/settings' && m === 'PUT') {
    const b = await body(req, 50000), S = await getSettings(env), changed = [];
    const content = ['announcements', 'hero', 'slides', 'collections', 'specs'].some(k => b[k]), settings = ['hold_hours', 'low_stock', 'low_stock_m', 'metre_step', 'metre_min', 'shipping', 'raast', 'bank', 'whatsapp'].some(k => b[k] != null);
    if (content) need(user, 'content');
    if (settings) need(user, 'settings');
    if (b.announcements) { S.announcements = b.announcements.map(a => text(a, 90)).filter(Boolean).slice(0, 8); changed.push('announcements'); }
    if (b.hero) { S.hero = { ...S.hero, label: text(b.hero.label, 80), headline: text(b.hero.headline, 40), button: text(b.hero.button, 30), link: /^\/[a-z0-9\/-]*$/.test(b.hero.link) ? b.hero.link : S.hero.link, image_alt: text(b.hero.image_alt, 120) }; changed.push('homepage banner'); }
    let dropTags = [];
    if (b.slides) {
      const before = (Array.isArray(S.slides) ? S.slides : []).map(s => s.id), next = cleanSlides(b.slides);
      // photos of slides that were removed go too, so nothing is left behind to reappear later
      dropTags = before.filter(id => id !== 'hero' && !next.some(s => s.id === id)).flatMap(slideTags);
      S.slides = next; changed.push('home page slides (' + next.filter(s => s.on).length + ' shown)');
    }
    if (b.collections) { for (const [k, v] of Object.entries(b.collections)) S.collections[text(k, 60)] = { ...S.collections[k], title: text(v.title, 80), intro: longText(v.intro, 400) }; changed.push('category pages'); }
    if (b.specs) { S.specs = { ...S.specs, ...cleanSpecs(b.specs) }; changed.push('fabric specs'); }
    if (b.hold_hours != null) { S.hold_hours = int(b.hold_hours, 1, 240); changed.push('hold hours'); }
    if (b.low_stock != null) { S.low_stock = int(b.low_stock, 0, 1000); changed.push('low stock level'); }
    if (b.low_stock_m != null) { S.low_stock_m = int(b.low_stock_m, 0, 100000); changed.push('low metres level'); }
    if (b.metre_step != null) { const st = Number(b.metre_step); if (!METRE_STEPS.includes(st)) throw new Bad(400, 'Choose how customers can buy metres from the list.'); if (st !== (S.metre_step || 0.5)) { S.metre_step = st; changed.push('metre steps ' + st + ' m'); } }
    if (b.metre_min != null) { const mn = metresIn(b.metre_min, 0.01, 10); if (mn !== (S.metre_min || 1)) { S.metre_min = mn; changed.push('smallest metre order ' + mn + ' m'); } }
    if (b.shipping) { S.shipping = { default_fee: optInt(b.shipping.default_fee, 0, 100000), free_over: optInt(b.shipping.free_over, 1, 100000000), rates: (b.shipping.rates || []).filter(r => r && text(r.city, 60)).slice(0, 100).map(r => ({ city: text(r.city, 60), fee: optInt(r.fee, 0, 100000) })) }; changed.push('delivery charges'); }
    if (b.raast) { S.raast = { account_title: text(b.raast.account_title, 80), raast_id: text(b.raast.raast_id, 40) }; changed.push('Raast details'); }
    if (b.bank) { S.bank = checkBank(b.bank); changed.push('bank details'); }
    if (b.whatsapp) { const w = String(b.whatsapp).replace(/\D/g, ''); if (!/^92\d{10}$/.test(w)) throw new Bad(400, 'WhatsApp number must look like 923001234567.'); S.whatsapp = w; changed.push('WhatsApp number'); }
    await DB.batch([DB.prepare("INSERT INTO settings (key, value) VALUES ('shop', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(S)), A('Changed settings', 'settings', '', changed.join(', ')), ...dropTags.map(t => DB.prepare('DELETE FROM images WHERE tag = ?').bind(t))]);
    return json({ ok: true });
  }

  /* staff accounts (Super Administrator only) */
  if (route === '/users' && m === 'GET') {
    need(user, 'users');
    const rows = (await DB.prepare('SELECT id, username, name, role, active, created_at, last_login_at FROM users ORDER BY active DESC, name').all()).results;
    return json({ users: rows, roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])) });
  }
  if (route === '/users' && m === 'POST') {
    need(user, 'users');
    const b = await body(req), username = text(b.username, 40).toLowerCase(), name = text(b.name, 80), role = String(b.role), pw = String(b.password || '');
    if (!/^[a-z0-9._-]{3,40}$/.test(username) || username === 'owner') throw new Bad(400, 'Usernames use 3 to 40 letters, numbers, dots or dashes, and cannot be "owner".');
    if (!ROLES[role]) throw new Bad(400, 'Choose a role.');
    await ensureRoleList(env, role);
    if (role === 'super' && user.id !== 0) throw new Bad(403, 'Only the owner account can create a Super Administrator.');
    if (pw.length < 10) throw new Bad(400, 'Passwords need at least 10 characters.');
    if (!name) throw new Bad(400, 'Enter their name.');
    const h = await hashPassword(pw);
    try { await DB.batch([DB.prepare('INSERT INTO users (username, name, role, pass_hash, pass_salt) VALUES (?, ?, ?, ?, ?)').bind(username, name, role, h.hash, h.salt), A('Created staff account', 'user', username, `${name}, ${ROLES[role].label}`)]); }
    catch (e) { throw new Bad(409, /UNIQUE/i.test(e.message) ? 'That username is taken.' : e.message); }
    return json({ ok: true });
  }
  if ((x = route.match(/^\/users\/(\d+)$/)) && m === 'PUT') {
    need(user, 'users');
    const u = await DB.prepare('SELECT * FROM users WHERE id = ?').bind(Number(x[1])).first();
    if (!u) throw new Bad(404, 'That staff account does not exist.');
    const b = await body(req), role = b.role && ROLES[b.role] ? b.role : u.role, active = b.active === undefined ? u.active : (b.active ? 1 : 0), name = text(b.name ?? u.name, 80);
    if (role !== u.role) await ensureRoleList(env, role);
    const s = [DB.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').bind(name, role, active, u.id)];
    const what = [];
    if (role !== u.role && (role === 'super' || u.role === 'super') && user.id !== 0) throw new Bad(403, 'Only the owner account can grant or remove Super Administrator.');
    if (u.id === user.id && role !== u.role) throw new Bad(403, 'You cannot change your own role.');
    if (role !== u.role) what.push(`role ${ROLES[u.role].label} → ${ROLES[role].label}`);
    if (active !== u.active) what.push(active ? 'reactivated' : 'deactivated');
    if (b.password) {
      if (String(b.password).length < 10) throw new Bad(400, 'Passwords need at least 10 characters.');
      const h = await hashPassword(String(b.password));
      s.push(DB.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(h.hash, h.salt, u.id));
      what.push('password reset');
    }
    if (role !== u.role || !active || b.password) s.push(DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id));   // signs them out
    s.push(A('Changed staff account', 'user', u.username, what.join(', ') || 'name'));
    await DB.batch(s);
    return json({ ok: true });
  }
  if (route === '/audit' && m === 'GET') {
    need(user, 'audit');
    const q = url.searchParams, where = [], args = [];
    if (q.get('entity')) { where.push('entity = ?'); args.push(text(q.get('entity'), 20)); }
    if (q.get('id')) { where.push('entity_id = ?'); args.push(text(q.get('id'), 40)); }
    if (q.get('q')) { where.push('(action LIKE ? OR detail LIKE ? OR user LIKE ?)'); args.push(...Array(3).fill(`%${text(q.get('q'), 60)}%`)); }
    const rows = (await DB.prepare(`SELECT * FROM audit ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`).bind(...args).all()).results;
    return q.get('format') === 'csv' ? csv(rows, ['at', 'user', 'action', 'entity', 'entity_id', 'detail'], 'enzo-audit-log') : json(rows);
  }

  /* publish: rebuild the shop pages now instead of within the hour */
  if (route === '/publish' && m === 'POST') {
    if (!can(user, 'products') && !can(user, 'content')) throw new Bad(403, 'Your role does not allow this.');
    if (!env.GH_TOKEN) return json({ ok: false, message: 'Changes reach the shop pages within an hour. Prices and stock update straight away.' });
    const res = await fetch(`https://api.github.com/repos/${env.GH_REPO}/actions/workflows/deploy.yml/dispatches`, { method: 'POST', headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'enzo-shop-admin' }, body: JSON.stringify({ ref: 'main' }) });
    return json({ ok: res.status === 204, message: res.status === 204 ? 'Publishing. The shop updates in about 2 minutes.' : 'GitHub refused the request (' + res.status + ').' });
  }
  throw new Bad(404, 'That page does not exist in the admin.');
}
