/* Shared helpers for the ENZO shop server. */
import seedSpecs from '../../data/specs.json';

export class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers }
});
export const text = (s, max = 200) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
export const longText = (s, max = 2000) => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
export const int = (v, min = 0, max = 1e9) => { const n = Math.round(Number(v)); if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw new Bad(400, 'A number is missing or out of range.'); return n; };
export const optInt = (v, min, max) => v === '' || v == null ? null : int(v, min, max);
export const num = (v, min, max) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw new Bad(400, 'A quantity is missing or out of range.'); return Math.round(n * 100) / 100; };
/* Metres and pieces, read the way people type them. Metres: "2", "2.5", "3.78", ".78" (= 0.78); up to 2 decimals, never
   rounded behind anyone's back. Pieces: whole numbers only. Both reject negatives (unless allowed), zero, commas and words. */
export const parseMetres = (v, signed = false) => {
  let s = String(v ?? '').trim();
  const neg = signed && s.startsWith('-'); if (neg) s = s.slice(1).trim();
  if (s.startsWith('.')) s = '0' + s;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return NaN;
  const cm = Math.round(Number(s) * 100); // whole centimetres, so sums never drift (0.78 + 1.22 = 2.00)
  return (neg ? -cm : cm) / 100;
};
export const metresIn = (v, min, max, signed = false) => {
  const n = parseMetres(v, signed);
  if (!Number.isFinite(n)) throw new Bad(400, 'Enter metres as a number with up to 2 decimals, for example 2.5, 3.78 or .78.');
  if (n === 0) throw new Bad(400, 'Enter a quantity above zero.');
  if (n < min || n > max) throw new Bad(400, `Enter between ${min} and ${max} metres.`);
  return n;
};
export const piecesIn = (v, min, max) => {
  const s = String(v ?? '').trim();
  if (!/^-?\d{1,6}$/.test(s)) throw new Bad(400, 'Pieces are counted in whole numbers, for example 1 or 4.');
  const n = Number(s);
  if (n < min || n > max) throw new Bad(400, `Enter between ${min} and ${max} pieces.`);
  return n;
};
// How the shop sells by the metre (admin > Delivery & payment). Defaults keep the rule the shop has always used.
export const METRE_STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1];
export const metreRule = S => ({ step: METRE_STEPS.includes(S && S.metre_step) ? S.metre_step : 0.5, min: S && S.metre_min > 0 && S.metre_min <= 10 ? S.metre_min : 1 });
export const onStep = (q, step) => Math.round(q * 100) % Math.round(step * 100) === 0;
/* Metre stock (admin > Inventory > Count stock in metres). With S.stock_unit === 'metre' every shade is one pool of
   metres (stock_m), sold online in set cuts (S.cuts, default 4, 4.5, 5 and 6 m) and at the till in any amount.
   A cut's price follows the piece price: piece price / piece length x cut, unless a metre price is set. A shade with
   metres left but less than the smallest cut is a remnant: no cuts online, sold at the till. */
export const DEFAULT_CUTS = [4, 4.5, 5, 6];
export const metreMode = S => !!S && S.stock_unit === 'metre';
export const cutsOf = S => (Array.isArray(S && S.cuts) && S.cuts.length ? S.cuts : DEFAULT_CUTS).map(Number).filter(n => n > 0 && n <= 20).sort((a, b) => a - b);
export const pieceLen = p => Number(p.length_m) > 0 ? Number(p.length_m) : 4;
// rupees for this many metres of this shade, worked in whole centimetres
export const metrePrice = (p, metres) => p.price_per_m ? Math.round(p.price_per_m * Math.round(metres * 100) / 100) : Math.round(p.price_pkr * Math.round(metres * 100) / Math.round(pieceLen(p) * 100));
// how many suits of this shade are left: whole pieces, or with metre stock, the piece length from the metres left
export const suitsLeft = (p, S) => metreMode(S) ? Math.floor(Math.round(p.stock_m * 100) / Math.round(pieceLen(p) * 100)) : p.stock;
// metres only (Dec 25): the price of one metre, exact (piece price / piece length unless a metre price is set)
export const perMetre = p => p.price_per_m || p.price_pkr / pieceLen(p);
export const cutPrices = (p, S) => Object.fromEntries(cutsOf(S).map(c => [c, metrePrice(p, c)]));
export const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const money = n => 'PKR ' + Math.round(Number(n) || 0).toLocaleString('en-US');
/* One key per phone number, so the same customer is one row however the number was typed. Pakistan:
   0300 1234567, 0300-1234567, +92 300 1234567, 0092 300 1234567, 92 0300 1234567 and 300 1234567 all become 923001234567;
   a landline 042-35761234 becomes 924235761234. 00 before another country code is dropped (00971… → 971…).
   Nothing is padded or guessed beyond that, so two different short or foreign numbers never become one key. */
export const phoneKey = p => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '92' + d.slice(1);
  else if (/^3\d{9}$/.test(d)) d = '92' + d;
  if (/^920\d{9,10}$/.test(d)) d = '92' + d.slice(3);
  return d;
};
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function body(req, max = 20000) {
  if (!(req.headers.get('content-type') || '').includes('application/json')) throw new Bad(415, 'Send JSON.');
  const t = await req.text();
  if (t.length > max) throw new Bad(413, 'That request is too large.');
  try { return JSON.parse(t || '{}'); } catch { throw new Bad(400, 'That request is not valid JSON.'); }
}

export function csv(rows, cols, name) {
  cols = cols || (rows.length ? Object.keys(rows[0]) : ['empty']);
  const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return new Response('﻿' + [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"`, 'cache-control': 'no-store' }
  });
}

/* ---------- dates: ranges are whole days in Pakistan time, stored times are UTC ---------- */
const PKT = 5 * 3600 * 1000;
export const pkDay = (d = new Date()) => new Date(d.getTime() + PKT).toISOString().slice(0, 10);
const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const utcStart = day => new Date(new Date(day + 'T00:00:00Z').getTime() - PKT).toISOString().slice(0, 19).replace('T', ' ');
export function range(url) {
  const q = new URL(url).searchParams, today = pkDay();
  let to = /^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '') ? q.get('to') : today;
  let from = /^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '') ? q.get('from') : addDays(to, -29);
  if (from > to) [from, to] = [to, from];
  const days = Math.round((new Date(to) - new Date(from)) / 864e5) + 1;
  if (days > 1100) throw new Bad(400, 'Pick a range of three years or less.');
  const pFrom = addDays(from, -days), pTo = addDays(from, -1);
  return {
    from, to, days, pFrom, pTo,
    start: utcStart(from), end: utcStart(addDays(to, 1)), pStart: utcStart(pFrom), pEnd: utcStart(from),
    list: Array.from({ length: days }, (_, i) => addDays(from, i))
  };
}
// SQL for "the Pakistan day of a stored UTC time"
export const DAY = col => `date(${col}, '+5 hours')`;

/* ---------- fabric specs: one set per article, edited in Homepage & content ---------- */
// [key, label on the product page, example shown in the empty admin box]
export const SPEC_FIELDS = [
  ['fibre', 'Fibre', 'Polyester-viscose (PV) blend'], ['blend', 'Blend', '90% polyester, 10% viscose'], ['weave', 'Weave', 'Plain'],
  ['construction', 'Construction', '64 x 64 / 26s x 26s'], ['yarn', 'Yarn', '20/1, doubled'], ['loom', 'Woven on', 'Shuttleless loom'],
  ['made', 'Made', 'By ENZO, from yarn to finished fabric'], ['process', 'Dyeing & finish', 'Dyed, normal finish'],
  ['width', 'Width', '54 inches or more'], ['weight', 'Weight', '180 GSM (measured)'], ['length', 'Piece length', '4 m'],
  ['makes', 'One piece makes', 'One shalwar kameez (checked)'], ['care', 'Care (separate with ;)', 'Wash in cold water; Do not bleach; Dry in the shade']
];
// Only checked facts are stored: empty boxes and [VERIFY ...] notes are dropped, so they never reach the shop.
export function cleanSpecs(src) {
  const out = {};
  for (const [a, f] of Object.entries(src || {}).slice(0, 100)) {
    const name = text(a, 60);
    if (!name || name.startsWith('_') || !f || typeof f !== 'object') continue;
    const o = {};
    for (const [k] of SPEC_FIELDS) { const v = text(f[k], 160); if (v && !/^\[VERIFY/i.test(v)) o[k] = v; }
    out[name] = o;
  }
  return out;
}

/* ---------- settings ---------- */
export async function getSettings(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'shop'").first();
  const S = row ? JSON.parse(row.value) : {};
  if (!S.specs) S.specs = cleanSpecs(seedSpecs); // first run: start from data/specs.json
  return S;
}
export async function salt(env) {
  let row = await env.DB.prepare("SELECT value FROM settings WHERE key = '_salt'").first();
  if (row) return JSON.parse(row.value);
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('_salt', ?)").bind(JSON.stringify(hex(crypto.getRandomValues(new Uint8Array(16))))).run();
  row = await env.DB.prepare("SELECT value FROM settings WHERE key = '_salt'").first();
  return JSON.parse(row.value);
}
export function checkBank(bank) {
  const iban = String(bank.iban || '').replace(/\s/g, '').toUpperCase();
  const acc = String(bank.account_no || '').replace(/\s/g, '');
  if (iban) {
    const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
    if (!(/^PK\d{2}[A-Z]{4}\d{16}$/.test(iban) && BigInt(digits) % 97n === 1n)) throw new Bad(400, 'The IBAN is mistyped. Check it against your bank app.');
    if (acc && !iban.endsWith(acc)) throw new Bad(400, 'The IBAN does not end with the account number. Check both.');
  }
  return { name: text(bank.name, 60), account_title: text(bank.account_title, 80), account_no: acc.slice(0, 30), iban };
}

/* ---------- rate limits (salted hash of the address, never the address) ---------- */
export async function tooMany(env, req, kind, max, minutes, record = true) {
  const key = kind + ':' + await sha(await salt(env) + (req.headers.get('cf-connecting-ip') || 'local'));
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM limits WHERE key = ? AND at > datetime('now', ?)").bind(key, `-${minutes} minutes`).first();
  if (r.n >= max) return true;
  if (record) await env.DB.prepare('INSERT INTO limits (key) VALUES (?)').bind(key).run();
  if (Math.random() < 0.05) await env.DB.prepare("DELETE FROM limits WHERE at < datetime('now', '-1 day')").run();
  return key;
}

/* ---------- passwords for staff accounts: PBKDF2-SHA256 ---------- */
const ITER = 100000;
export async function hashPassword(pw, saltHex) {
  saltHex = saltHex || hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16))), iterations: ITER }, key, 256);
  return { hash: hex(bits), salt: saltHex };
}
export function sameBytes(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
}

/* ---------- roles: checked on the server for every request ---------- */
export const ROLES = {
  super: { label: 'Super Administrator', perms: ['*'] },
  system: { label: 'System Administrator', perms: ['dashboard', 'system', 'security', 'audit'] },
  store: { label: 'Store Manager', perms: ['dashboard', 'pos', 'pos.void', 'pos.report', 'products.delete', 'finance.view', 'orders', 'orders.pay', 'orders.refund', 'products', 'products.cost', 'inventory', 'customers', 'discounts', 'content', 'settings', 'reports', 'finance', 'enquiries', 'audit', 'accounts', 'accounts.export', 'bespoke', 'measurements'] },
  inventory: { label: 'Inventory Manager', perms: ['dashboard', 'products', 'products.delete', 'products.cost', 'inventory', 'reports'] },
  orders: { label: 'Order Manager', perms: ['dashboard', 'orders', 'customers', 'enquiries'] },
  finance: { label: 'Finance Manager', perms: ['dashboard', 'pos.report', 'finance.view', 'orders', 'orders.pay', 'orders.refund', 'finance', 'reports', 'customers', 'products.cost', 'bespoke', 'bespoke.pay'] },
  content: { label: 'Content Manager', perms: ['dashboard', 'products', 'products.delete', 'content', 'discounts', 'enquiries'] },
  // the shop counter: sells at the till, adds and edits fabrics, changes stock, takes bespoke orders and payments.
  // No dashboard, customer list or notifications: those show other sales, payments and customers' details.
  // Voids and refunds need the owner's PIN; deleting fabrics, the till dashboard and staff accounts stay with the owner and managers.
  cashier: { label: 'Cashier', perms: ['pos', 'products', 'inventory', 'bespoke', 'bespoke.pay'] },
  customer: { label: 'Customer Manager', perms: ['dashboard', 'accounts', 'accounts.manage', 'accounts.export', 'customers', 'enquiries', 'bespoke', 'membership'] },
  sales: { label: 'Sales Manager', perms: ['dashboard', 'orders', 'customers', 'enquiries', 'discounts', 'accounts', 'bespoke', 'bespoke.pay'] },
  tailoring: { label: 'Tailoring Manager', perms: ['dashboard', 'bespoke', 'bespoke.manage', 'bespoke.config', 'measurements'] },
  support: { label: 'Support Staff', perms: ['dashboard', 'accounts', 'enquiries', 'bespoke'] },
  viewer: { label: 'Viewer / Auditor', perms: ['dashboard', 'accounts', 'bespoke', 'audit'] },
  // enzolhr.com roles (Website section of the admin). site.content and site.publish open the website editor when it ships;
  // site.analytics opens Visitors without IP addresses.
  web_admin: { label: 'Website Administrator', perms: ['dashboard', 'site.content', 'site.publish', 'site.analytics', 'reports'] },
  web_editor: { label: 'Website Editor', perms: ['dashboard', 'site.content'] },
  analyst: { label: 'Analyst', perms: ['dashboard', 'reports', 'site.analytics'] }
};
export const can = (user, perm) => { const p = (ROLES[user.role] || { perms: [] }).perms; return p.includes('*') || p.includes(perm); };
export const need = (user, perm) => { if (!can(user, perm)) throw new Bad(403, 'Your role does not allow this.'); };

/* ---------- audit log and notifications: prepared statements, so they join the same transaction ---------- */
export const auditStmt = (env, user, action, entity = '', id = '', detail = '') =>
  env.DB.prepare('INSERT INTO audit (user, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)').bind(user.username || String(user), action, entity, String(id), typeof detail === 'string' ? detail : JSON.stringify(detail));
export const notifyStmt = (env, kind, title, bodyText = '', link = '') =>
  env.DB.prepare('INSERT INTO notifications (kind, title, body, link) VALUES (?, ?, ?, ?)').bind(kind, title, bodyText, link);

/* ---------- catalogue ---------- */
export const imgUrls = im => im.url ? { src: im.url, small: im.small_url || '' } : { src: `/api/img/${im.id}.webp`, small: `/api/img/${im.id}-800.webp` };
export const HELD = `(SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status NOT IN ('cancelled', 'refunded') AND o.paid_amount = 0)`;
export const statusOf = (p, S) => metreMode(S)
  ? (p.stock_m >= metreRule(S).min ? 'available' : p.stock_m > 0 ? 'remnant' : p.held ? 'reserved' : 'sold')
  : (p.stock > 0 || (p.price_per_m && p.stock_m >= 1) ? 'available' : p.held ? 'reserved' : 'sold');
export const ON_SALE = "status = 'active' AND visible = 1";

export async function catalogue(env, all = false) {
  const S = await getSettings(env);
  const [prods, imgs] = await env.DB.batch([
    env.DB.prepare(`SELECT p.*, ${HELD} AS held FROM products p ${all ? '' : 'WHERE ' + ON_SALE} ORDER BY sort, id`),
    env.DB.prepare('SELECT id, product_id, tag, pos, url, small_url FROM images ORDER BY pos, id')
  ]);
  return prods.results.map(p => ({ ...p, status_sale: statusOf(p, S), images: imgs.results.filter(i => i.product_id === p.id).map(i => ({ id: i.id, ...imgUrls(i) })) }));
}

/* Low or empty stock after a change: one notice per product per day. */
export async function stockAlerts(env, ids) {
  ids = [...new Set(ids.filter(Boolean))];
  if (!ids.length) return;
  const S = await getSettings(env), low = Number(S.low_stock) || 0, lowM = Number(S.low_stock_m) || 0;
  const rows = (await env.DB.prepare(`SELECT id, title, stock, stock_m, price_per_m, price_pkr, length_m FROM products WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'active'`).bind(...ids).all()).results;
  const stmts = [];
  for (const p of rows) {
    if (metreMode(S)) p.price_per_m = perMetre(p);   // in metres every shade is sold by the metre
    const out = p.stock <= 0 && (!p.price_per_m || p.stock_m < 1);
    const isLow = !out && (p.stock <= low && (!p.price_per_m || p.stock_m <= lowM));
    if (!out && !isLow) continue;
    const kind = out ? 'out_of_stock' : 'low_stock', link = `#/stock/${p.id}`;
    const seen = await env.DB.prepare("SELECT 1 FROM notifications WHERE kind = ? AND link = ? AND at > datetime('now', '-1 day')").bind(kind, link).first();
    if (!seen) stmts.push(notifyStmt(env, kind, out ? `${p.title} is out of stock` : `${p.title} is running low`, out ? 'No pieces or metres left to sell.' : `${p.stock} pieces${p.price_per_m ? `, ${p.stock_m} m` : ''} left.`, link));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

/* Most pieces of one product in one order. The shop's bag offers up to 10, so one unpaid order can hold no more than that. */
export const MAX_PIECES = 10;

/* ---------- price a bag: used for the live total and again when the order is placed ---------- */
export async function quote(env, b, accountId = null, opts = {}) {
  const S = await getSettings(env);
  const want = new Map();
  for (const i of (Array.isArray(b.items) ? b.items : []).slice(0, 30)) {
    const unit = i.unit === 'metre' ? 'metre' : 'piece';
    const k = String(i.slug || '') + '|' + unit;
    // metres are counted in whole centimetres and pieces in whole pieces; anything else is left out, never rounded
    const qty = unit === 'metre' ? Math.round(parseMetres(i.qty) * 100) : (i.qty == null || i.qty === '' ? 1 : Number(i.qty));
    if (Number.isInteger(qty) && qty > 0) want.set(k, (want.get(k) || 0) + qty);
  }
  if (!want.size) throw new Bad(400, 'Your bag is empty.');
  const slugs = [...new Set([...want.keys()].map(k => k.split('|')[0]))];
  const rows = (await env.DB.prepare(`SELECT * FROM products WHERE ${ON_SALE} AND slug IN (${slugs.map(() => '?').join(',')})`).bind(...slugs).all()).results;
  const lines = [], unavailable = [], coster = await rollCoster(env, rows.map(r => r.id));
  for (const [k, qty] of want) {
    const [slug, unit] = k.split('|'), p = rows.find(r => r.slug === slug);
    if (!p) { unavailable.push({ slug, unit, title: slug }); continue; }
    const cm = unit === 'metre' ? qty : 0, base = { product_id: p.id, slug, code: p.code, title: p.title, article: p.article, category: p.quality, colour: p.colour, grade: p.grade, unit, qty: unit === 'metre' ? cm / 100 : qty };
    if (unit === 'metre') {
      const R = metreRule(S), left = Math.round(p.stock_m * 100), M = metreMode(S);
      const fits = M ? (opts.anyMetres ? cm > 0 : cm >= Math.round(R.min * 100) && onStep(cm / 100, R.step)) : (p.price_per_m && cm >= Math.round(R.min * 100) && onStep(cm / 100, R.step));
      if (!fits || cm > 10000) { unavailable.push({ slug, unit, title: p.title }); continue; }
      if (cm > left) { unavailable.push({ slug, unit, title: p.title, left: left / 100 }); continue; }
      lines.push({ ...base, price: p.price_per_m || Math.round(p.price_pkr / pieceLen(p)), unit_cost: coster(p, cm / 100), line_total: metrePrice(p, cm / 100) });
    } else {
      if (metreMode(S) || qty > MAX_PIECES || qty > p.stock) { unavailable.push({ slug, unit, title: p.title, left: p.stock }); continue; }
      lines.push({ ...base, price: p.price_pkr, unit_cost: p.cost_price, line_total: p.price_pkr * qty });
    }
  }
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  let discount = 0, code = text(b.code, 30).toUpperCase(), codeError = '';
  let voucher = null;
  if (code.startsWith('EV-')) {
    // a points voucher: belongs to one ENZO account, works once, money off ENZO products only
    let v = null;
    try { v = await env.DB.prepare("SELECT * FROM vouchers WHERE code = ? AND kind = 'enzo'").bind(code).first(); } catch { v = null; }
    if (!v || v.status === 'cancelled') { codeError = 'That voucher is not valid.'; code = ''; }
    else if (v.status === 'used') { codeError = 'That voucher has already been used.'; code = ''; }
    else if (Date.parse(v.expires_at.replace(' ', 'T') + 'Z') < Date.now()) { codeError = 'That voucher has expired.'; code = ''; }
    else if (accountId && v.account_id !== accountId) { codeError = 'That voucher belongs to another ENZO account.'; code = ''; }
    else if (subtotal < v.min_total) { codeError = `That voucher needs a total of ${money(v.min_total)} or more.`; code = ''; }
    else { discount = Math.min(v.value_pkr, subtotal); voucher = { code: v.code, account_id: v.account_id }; }
  } else if (code) {
    const d = await env.DB.prepare("SELECT * FROM discounts WHERE code = ? AND active = 1 AND (starts_at IS NULL OR starts_at <= datetime('now')) AND (ends_at IS NULL OR ends_at > datetime('now')) AND (max_uses IS NULL OR used < max_uses)").bind(code).first();
    if (!d) { codeError = 'That code is not valid.'; code = ''; }
    else if (subtotal < d.min_total) { codeError = `That code needs a total of ${money(d.min_total)} or more.`; code = ''; }
    else discount = d.kind === 'percent' ? Math.floor(subtotal * d.value / 100) : Math.min(d.value, subtotal);
  }
  const method = b.method === 'pickup' ? 'pickup' : 'delivery';
  const city = text(b.city, 60), ship = S.shipping || {};
  let shipping = 0, shippingNote = '';
  if (method === 'pickup') shippingNote = 'Pickup in Lahore';
  else if (ship.free_over && subtotal - discount >= ship.free_over) shippingNote = 'Free delivery';
  else {
    const rate = (ship.rates || []).find(r => r.city && r.city.toLowerCase() === city.toLowerCase());
    const fee = rate ? rate.fee : ship.default_fee;
    if (fee == null || fee === '') shippingNote = 'Delivery charge confirmed on WhatsApp';
    else { shipping = Number(fee); shippingNote = shipping ? 'Delivery' : 'Free delivery'; }
  }
  return { lines, unavailable, subtotal, discount, code, voucher, code_error: codeError, method, shipping, shipping_note: shippingNote, total: subtotal - discount + shipping, settings: S };
}

/* Statements that take metres from a product's thaans, oldest first, worked out INSIDE the order's transaction,
   so simultaneous orders never draw on the same metres twice. Metres not on any thaan (stock entered before thaans
   were used) are taken last and logged with no thaan. The product's own stock_m CHECK still guards the total.
   Order matters: the log rows are written from the thaans as they stand, then the thaans are reduced. */
const ALLOC = `SELECT id, ROUND(MIN(metres_left, MAX(0, ?1 - (SUM(metres_left) OVER (ORDER BY received_at, id) - metres_left))), 2) AS take
  FROM thaans WHERE product_id = ?2 AND metres_left > 0`;
/* The cost per metre of what a sale takes, from the rolls (thaans) it takes it from: oldest roll first, the same order
   as metreSaleStmts. Metres no roll covers cost the shade's own cost per metre. Returns null when a part has no known
   cost, so margin reports leave the line out rather than guess. The picker remembers what earlier lines took. */
export async function rollCoster(env, ids) {
  const rolls = ids.length ? (await env.DB.prepare(`SELECT product_id, metres_left, cost_per_m FROM thaans WHERE metres_left > 0 AND product_id IN (${ids.map(() => '?').join(',')}) ORDER BY received_at, id`).bind(...ids).all()).results : [];
  return (p, metres) => {
    const cm = Math.round(metres * 100); let need = cm, cost = 0, known = true;
    for (const r of rolls) {
      if (r.product_id !== p.id || need <= 0) continue;
      const left = Math.round(r.metres_left * 100), take = Math.min(left, need), c = r.cost_per_m ?? p.cost_per_m;
      if (!take) continue;
      r.metres_left = (left - take) / 100; need -= take;
      if (c == null) known = false; else cost += take * c;
    }
    if (need > 0) { if (p.cost_per_m == null) known = false; else cost += need * p.cost_per_m; }
    return known && cm ? Math.round(cost / cm) : null;
  };
}
export function metreSaleStmts(env, productId, qty, orderIdSql, orderArg, note) {
  const DB = env.DB;
  return [
    DB.prepare(`INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, order_id, note, user) SELECT ?2, a.id, 'sale', 'metre', -a.take, ${orderIdSql.replace('?', '?3')}, ?4, 'website' FROM (${ALLOC}) a WHERE a.take > 0`).bind(qty, productId, orderArg, note),
    DB.prepare(`INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, order_id, note, user) SELECT ?2, NULL, 'sale', 'metre', -x.rest, ${orderIdSql.replace('?', '?3')}, ?4, 'website' FROM (SELECT ROUND(?1 - COALESCE((SELECT SUM(metres_left) FROM thaans WHERE product_id = ?2 AND metres_left > 0), 0), 2) AS rest) x WHERE x.rest > 0`).bind(qty, productId, orderArg, note),
    DB.prepare(`UPDATE thaans SET metres_left = ROUND(metres_left - a.take, 2) FROM (${ALLOC}) a WHERE thaans.id = a.id AND a.take > 0`).bind(qty, productId)
  ];
}
/* The same, for fabric that leaves without a shop order (issued by hand, a count correction, a bespoke order):
   metres come off the oldest lots first, then off metres on no lot, each part logged with its lot. */
export function takeStmts(env, productId, qty, { kind, reason = '', note = '', user = '', tailoringId = null }) {
  const DB = env.DB;
  return [
    DB.prepare(`INSERT INTO stock_moves (product_id, thaan_id, kind, reason, unit, qty, tailoring_id, note, user) SELECT ?2, a.id, ?3, ?4, 'metre', -a.take, ?5, ?6, ?7 FROM (${ALLOC}) a WHERE a.take > 0`).bind(qty, productId, kind, reason, tailoringId, note, user),
    DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, reason, unit, qty, tailoring_id, note, user) SELECT ?2, NULL, ?3, ?4, 'metre', -x.rest, ?5, ?6, ?7 FROM (SELECT ROUND(?1 - COALESCE((SELECT SUM(metres_left) FROM thaans WHERE product_id = ?2 AND metres_left > 0), 0), 2) AS rest) x WHERE x.rest > 0").bind(qty, productId, kind, reason, tailoringId, note, user),
    DB.prepare(`UPDATE thaans SET metres_left = ROUND(metres_left - a.take, 2) FROM (${ALLOC}) a WHERE thaans.id = a.id AND a.take > 0`).bind(qty, productId)
  ];
}
