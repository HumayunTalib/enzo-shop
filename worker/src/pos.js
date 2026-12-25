/* ENZO till (point of sale) at the shop counter: admin > Till (#/pos).
   It sells from the same stock rows as the website, in one database transaction per sale, so the till and the
   website can never both take the last metres: the stock_m >= 0 rule refuses the second sale.
   Every sale carries a one-time number from the till (order_uuid). Sending the same sale twice, for example after a
   dropped connection, returns the first sale and takes no stock again.
   Stock must be counted in metres (admin > Inventory > Count stock in metres) before the till sells. */
import { Bad, json, text, longText, body, money, phoneKey, csv, tooMany, hashPassword, sameBytes, getSettings, catalogue, metreMode, cutsOf, metrePrice, pieceLen, metresIn, metreSaleStmts, rollCoster, auditStmt, notifyStmt, stockAlerts, need, can, pkDay, imgUrls } from './lib.js';

import { releaseStmts } from './admin.js';

export const PAY = { cash: 'Cash', card: 'Card', bank: 'Bank transfer' };

// orders get a channel (website or till) and the till's one-time sale number; added once, on first use
let ready = false;
export async function ensurePosColumns(env) {
  if (ready) return;
  const cols = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map(c => c.name);
  const s = [];
  if (!cols.includes('channel')) s.push(env.DB.prepare("ALTER TABLE orders ADD COLUMN channel TEXT NOT NULL DEFAULT 'online'"));
  if (!cols.includes('order_uuid')) s.push(env.DB.prepare('ALTER TABLE orders ADD COLUMN order_uuid TEXT'));
  s.push(env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS orders_uuid ON orders(order_uuid) WHERE order_uuid IS NOT NULL'));
  // a refunded till line is marked, so it is never refunded or put back in stock twice
  const icols = (await env.DB.prepare('PRAGMA table_info(order_items)').all()).results.map(c => c.name);
  if (!icols.includes('refunded')) s.push(env.DB.prepare('ALTER TABLE order_items ADD COLUMN refunded INTEGER NOT NULL DEFAULT 0'));
  // one shift is open at a time: open is 1 while the shift runs and empty once it is closed (UNIQUE allows many empties)
  s.push(env.DB.prepare(`CREATE TABLE IF NOT EXISTS pos_shifts (id INTEGER PRIMARY KEY AUTOINCREMENT, open INTEGER UNIQUE, opened_at TEXT NOT NULL DEFAULT (datetime('now')), opened_by TEXT NOT NULL,
    opening_cash INTEGER NOT NULL DEFAULT 0, closed_at TEXT, closed_by TEXT, counted_cash INTEGER, expected_cash INTEGER, note TEXT NOT NULL DEFAULT '',
    start_pay INTEGER, start_bsp INTEGER, end_pay INTEGER, end_bsp INTEGER)`));
  // shift edges as payment row numbers (added after phase 2; older shifts keep using times)
  const scols = (await env.DB.prepare('PRAGMA table_info(pos_shifts)').all()).results.map(c => c.name);
  if (scols.length) for (const c of ['start_pay', 'start_bsp', 'end_pay', 'end_bsp']) if (!scols.includes(c)) s.push(env.DB.prepare(`ALTER TABLE pos_shifts ADD COLUMN ${c} INTEGER`));
  // the owner's till PIN, kept as a PBKDF2 hash, never the PIN itself
  s.push(env.DB.prepare('CREATE TABLE IF NOT EXISTS pos_config (k TEXT PRIMARY KEY, v TEXT NOT NULL)'));
  // bespoke deposits and balances paid at the counter: one row per payment method, so the drawer count and the
  // dashboard know how each was paid; the till's one-time number makes a repeated payment count once
  s.push(env.DB.prepare(`CREATE TABLE IF NOT EXISTS pos_bespoke_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')),
    order_id INTEGER NOT NULL, ref TEXT NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0), uuid TEXT NOT NULL, user TEXT NOT NULL DEFAULT '', UNIQUE (uuid, method))`));
  await env.DB.batch(s);
  ready = true;
}

const shade = (p, S) => {
  const left = Math.round(p.stock_m * 100) / 100, cuts = cutsOf(S);
  return {
    id: p.id, slug: p.slug, code: p.code, title: p.title, quality: p.quality, colour: p.colour, colour_hex: p.colour_hex, grade: p.grade || '',
    metres: left, remnant: left > 0 && left < cuts[0], price_pkr: p.price_pkr, price_per_m: p.price_per_m || 0, length_m: pieceLen(p), per_m: p.price_per_m || Math.round(p.price_pkr / pieceLen(p)),
    cuts: cuts.map(c => ({ m: c, price: metrePrice(p, c), ok: c <= left })), image: p.images && p.images[0] ? (p.images[0].small || p.images[0].src) : ''
  };
};

async function receipt(env, where, arg) {
  const o = await env.DB.prepare(`SELECT * FROM orders WHERE ${where} = ?`).bind(arg).first();
  if (!o) return null;
  const [items, pays, ev] = await env.DB.batch([
    env.DB.prepare('SELECT id, code, title, colour, unit, qty, price, line_total, refunded FROM order_items WHERE order_id = ? ORDER BY id').bind(o.id),
    env.DB.prepare("SELECT kind, method, amount FROM payments WHERE order_id = ? AND kind IN ('payment', 'refund') ORDER BY id").bind(o.id),
    env.DB.prepare('SELECT user FROM order_events WHERE order_id = ? ORDER BY id LIMIT 1').bind(o.id)
  ]);
  return { ref: o.ref, at: o.created_at, name: o.name, phone: o.phone, note: o.note, total: o.total, refunded: o.refunded || 0, status: o.status, channel: o.channel || 'online', lines: items.results, payments: pays.results.filter(p => p.kind === 'payment'), refunds: pays.results.filter(p => p.kind === 'refund'), cashier: ev.results[0] ? ev.results[0].user : '' };
}


/* ---------- shifts: the cash drawer from opening to closing ---------- */
const openShift = DB => DB.prepare('SELECT * FROM pos_shifts WHERE open = 1').first();
// cash taken and paid back at the till between two times (refunds paid in cash take money out of the drawer)
// cash taken and paid back at the till during one shift. A shift remembers the last payment row when it opened and
// when it closed, so every payment belongs to exactly one shift, even two in the same second. (Shifts opened before
// that was added fall back to the times.)
async function drawer(DB, sh) {
  const byId = sh.start_pay != null;
  const w = byId ? 'p.id > ? AND p.id <= ?' : 'p.at >= ? AND p.at <= ?', wb = byId ? 'id > ? AND id <= ?' : 'at >= ? AND at <= ?';
  const a = byId ? [sh.start_pay, sh.end_pay ?? 1e15] : [sh.opened_at, sh.closed_at || '9999-12-31'], ab = byId ? [sh.start_bsp, sh.end_bsp ?? 1e15] : a;
  const r = await DB.prepare(`SELECT COALESCE(SUM(CASE WHEN p.kind = 'payment' THEN p.amount ELSE 0 END), 0) AS cash_in, COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN p.amount ELSE 0 END), 0) AS cash_out
    FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.channel = 'pos' AND p.method = 'Cash' AND p.kind IN ('payment', 'refund') AND ${w}`).bind(...a).first();
  const bsp = await DB.prepare(`SELECT COALESCE(SUM(amount), 0) AS n FROM pos_bespoke_payments WHERE method = 'Cash' AND ${wb}`).bind(...ab).first();
  const last = sh.closed_at ? {} : await DB.prepare('SELECT (SELECT COALESCE(MAX(id), 0) FROM payments) AS p, (SELECT COALESCE(MAX(id), 0) FROM pos_bespoke_payments) AS b').first();
  return { cash_in: r.cash_in + bsp.n, cash_out: r.cash_out, bespoke_cash: bsp.n, last_pay: last.p, last_bsp: last.b };
}
async function shiftView(DB, sh) {
  if (!sh) return null;
  const d = await drawer(DB, sh), expected = sh.opening_cash + d.cash_in - d.cash_out;
  return { ...sh, open: !!sh.open, ...d, last_pay: d.last_pay, last_bsp: d.last_bsp, expected_now: sh.closed_at ? sh.expected_cash : expected, difference: sh.closed_at ? sh.counted_cash - sh.expected_cash : null };
}

/* ---------- the owner's PIN: voids and refunds by staff who cannot approve them alone ---------- */
const PIN_RE = /^\d{4,8}$/;
async function approve(env, req, user, pin) {
  if (can(user, 'pos.void')) return user.name;
  if (await tooMany(env, req, 'pospin', 5, 15, false) === true) throw new Bad(429, 'Too many wrong PINs. Wait 15 minutes, or ask the owner or a manager.');
  const row = await env.DB.prepare("SELECT v FROM pos_config WHERE k = 'pin'").first();
  if (!row) throw new Bad(403, 'This needs the owner’s PIN, and no PIN is set yet. Ask the owner to set one in Till dashboard.');
  const saved = JSON.parse(row.v), tried = String(pin || '');
  const ok = PIN_RE.test(tried) && sameBytes((await hashPassword(tried, saved.salt)).hash, saved.hash);
  if (!ok) { await tooMany(env, req, 'pospin', 5, 15, true); throw new Bad(403, 'That PIN is not right.'); }
  return `${user.name} with the owner’s PIN`;
}
const tillOrder = async (DB, ref) => {
  const o = await DB.prepare("SELECT * FROM orders WHERE ref = ? AND channel = 'pos'").bind(String(ref || '')).first();
  if (!o) throw new Bad(404, 'No till sale with that number.');
  if (['cancelled', 'refunded'].includes(o.status)) throw new Bad(409, `${o.ref} is already ${o.status === 'cancelled' ? 'voided' : 'refunded in full'}.`);
  return o;
};

/* ---------- the till dashboard: sales between two days, by cut length and payment method ---------- */
const DAYRE = /^\d{4}-\d{2}-\d{2}$/;
async function tillSales(env, q) {
  const DB = env.DB, from = DAYRE.test(q.get('from') || '') ? q.get('from') : pkDay(), to = DAYRE.test(q.get('to') || '') ? q.get('to') : from;
  const where = ["o.channel = 'pos'", "date(o.created_at, '+5 hours') >= ?", "date(o.created_at, '+5 hours') <= ?"], args = [from, to];
  const cut = Number(q.get('cut'));
  if (cut > 0) { where.push('EXISTS (SELECT 1 FROM order_items c WHERE c.order_id = o.id AND ROUND(c.qty, 2) = ROUND(?, 2))'); args.push(cut); }
  const meth = q.get('method');
  if (PAY[meth]) { where.push("EXISTS (SELECT 1 FROM payments c WHERE c.order_id = o.id AND c.kind = 'payment' AND c.method = ?)"); args.push(PAY[meth]); }
  const rows = (await DB.prepare(`SELECT o.id, o.ref, o.created_at, o.name, o.phone, o.total, o.refunded, o.status, o.payment_method,
      (SELECT e.user FROM order_events e WHERE e.order_id = o.id ORDER BY e.id LIMIT 1) AS cashier,
      (SELECT GROUP_CONCAT(i.title || ' ' || (CASE WHEN i.qty = CAST(i.qty AS INTEGER) THEN CAST(i.qty AS INTEGER) ELSE i.qty END) || ' m', ', ') FROM order_items i WHERE i.order_id = o.id) AS items
    FROM orders o WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT 2000`).bind(...args).all()).results;
  const ids = rows.map(r => r.id);
  const lines = ids.length ? (await DB.prepare(`SELECT order_id, qty, line_total, refunded FROM order_items WHERE order_id IN (SELECT id FROM orders o WHERE ${where.join(' AND ')})`).bind(...args).all()).results : [];
  const pays = ids.length ? (await DB.prepare(`SELECT kind, method, SUM(amount) AS amount FROM payments WHERE order_id IN (SELECT id FROM orders o WHERE ${where.join(' AND ')}) GROUP BY kind, method`).bind(...args).all()).results : [];
  const live = rows.filter(r => r.status !== 'cancelled'), byCut = {};
  for (const l of lines) { if (l.refunded) continue; const k = String(Math.round(l.qty * 100) / 100); byCut[k] = byCut[k] || { cuts: 0, metres: 0, total: 0 }; byCut[k].cuts++; byCut[k].metres = Math.round((byCut[k].metres + l.qty) * 100) / 100; byCut[k].total += l.line_total; }
  const bsp = (await DB.prepare(`SELECT b.ref, b.at, b.method, b.amount, b.user, t.customer FROM pos_bespoke_payments b LEFT JOIN tailoring_orders t ON t.id = b.order_id
    WHERE date(b.at, '+5 hours') >= ? AND date(b.at, '+5 hours') <= ?${PAY[meth] ? ' AND b.method = ?' : ''} ORDER BY b.id DESC LIMIT 500`).bind(from, to, ...(PAY[meth] ? [PAY[meth]] : [])).all()).results
    .map(b => ({ ref: b.ref, at: b.at, method: b.method, amount: b.amount, user: b.user, name: (() => { try { return JSON.parse(b.customer).name || ''; } catch (e) { return ''; } })() }));
  const bspTotal = cut > 0 ? 0 : bsp.reduce((t, b) => t + b.amount, 0);
  for (const b of cut > 0 ? [] : bsp) pays.push({ kind: 'payment', method: b.method, amount: b.amount });
  const sum = k => pays.filter(p => p.kind === k).reduce((t, p) => t + p.amount, 0);
  return { from, to, cut: cut > 0 ? cut : null, method: PAY[meth] ? meth : null, rows: rows.map(({ id, ...r }) => ({ ...r, status: r.status === 'cancelled' ? 'voided' : r.status })),
    bespoke: cut > 0 ? [] : bsp, bespoke_total: bspTotal,
    count: live.length, voided: rows.length - live.length, taken: sum('payment'), refunds: sum('refund'), net: sum('payment') - sum('refund'),
    by_method: Object.fromEntries(Object.values(PAY).map(m => [m, pays.filter(p => p.method === m).reduce((t, p) => t + (p.kind === 'payment' ? p.amount : -p.amount), 0)])),
    by_cut: Object.entries(byCut).sort((a, b) => Number(a[0]) - Number(b[0])).map(([m, v]) => ({ m: Number(m), ...v })) };
}

export async function posApi(req, env, route, m, user) {
  if (!route.startsWith('/pos')) return null;
  const DB = env.DB, url = new URL(req.url);
  await ensurePosColumns(env);

  if (route === '/pos/stock' && m === 'GET') {
    need(user, 'pos');
    const [S, list] = await Promise.all([getSettings(env), catalogue(env)]);
    return json({ metre_mode: metreMode(S), cuts: cutsOf(S), shades: list.map(p => shade(p, S)), at: new Date().toISOString() });
  }

  if (route === '/pos/sale' && m === 'POST') {
    need(user, 'pos');
    const b = await body(req), S = await getSettings(env);
    if (!metreMode(S)) throw new Bad(409, 'Count stock in metres first (Inventory > Count stock in metres). The till sells by the metre.');
    const uuid = String(b.order_uuid || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid)) throw new Bad(400, 'This sale lost its number. Reload the till and try again.');
    // the same sale sent twice (a slow connection, a double tap, or a sale kept while offline) is answered with the first
    const seen = await receipt(env, 'order_uuid', uuid);
    if (seen) return json({ ...seen, repeat: true });
    if (!(await openShift(DB))) throw new Bad(409, 'Open the shift first: count the cash in the drawer, then press Open shift.');

    // each cut stays its own line (a 4.5 m cut and a 0.78 m cut are two lengths of cloth on the slip); stock is checked per shade
    const cuts = (Array.isArray(b.lines) ? b.lines : []).slice(0, 40).map(l => {
      const id = Number(l.product_id); if (!(id > 0)) throw new Bad(400, 'A line lost its fabric. Remove it and add it again.');
      return { id, cm: Math.round(metresIn(l.metres, 0.01, 100) * 100) };
    });
    if (!cuts.length) throw new Bad(400, 'Add a cut to the sale first.');
    const ids = [...new Set(cuts.map(c => c.id))];
    const rows = (await DB.prepare(`SELECT * FROM products WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
    for (const id of ids) {
      const p = rows.find(r => r.id === id); if (!p) throw new Bad(409, 'A fabric in this sale was deleted. Remove it and try again.');
      const need_ = cuts.filter(c => c.id === id).reduce((t, c) => t + c.cm, 0);
      if (Math.round(p.stock_m * 100) < need_) throw new Bad(409, `Only ${Math.round(p.stock_m * 100) / 100} m of ${p.title} is left.`);
    }
    const coster = await rollCoster(env, ids);
    const lines = cuts.map(c => { const p = rows.find(r => r.id === c.id), metres = c.cm / 100; return { p, metres, total: metrePrice(p, metres), cost: coster(p, metres) }; });
    const total = lines.reduce((s, l) => s + l.total, 0);
    const pays = (Array.isArray(b.payments) ? b.payments : []).map(x => ({ method: String(x.method), amount: Math.round(Number(x.amount)) })).filter(x => x.amount > 0);
    if (!pays.length) throw new Bad(400, 'Enter how the customer paid.');
    if (pays.some(x => !PAY[x.method] || !Number.isFinite(x.amount))) throw new Bad(400, 'Choose cash, card or bank transfer for each payment.');
    const paid = pays.reduce((s, x) => s + x.amount, 0);
    if (paid !== total) throw new Bad(400, `The payments add up to ${money(paid)}, but the sale is ${money(total)}.`);

    const name = text(b.name, 80) || 'Walk-in customer', phone = text(b.phone, 20), note = longText(b.note, 300);
    if (phone && !/^[+0-9][0-9\s-]{8,18}$/.test(phone)) throw new Bad(400, 'Check the phone number, e.g. 0300 1234567, or leave it empty.');
    const d = new Date(), two = n => String(n).padStart(2, '0');
    const ref = `POS-${String(d.getUTCFullYear()).slice(2)}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}-` + [...crypto.getRandomValues(new Uint8Array(4))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
    const OID = '(SELECT id FROM orders WHERE ref = ?)', method = pays.length > 1 ? 'Split' : PAY[pays[0].method];
    const s = [DB.prepare(`INSERT INTO orders (ref, name, phone, city, address, method, note, subtotal, discount, shipping, total, status, payment_method, paid_amount, channel, order_uuid) VALUES (?, ?, ?, 'Lahore', '', 'pickup', ?, ?, 0, 0, ?, 'delivered', ?, ?, 'pos', ?)`)
      .bind(ref, name, phone, note, total, total, method, total, uuid)];
    for (const l of lines) {
      const p = l.p;
      s.push(DB.prepare(`INSERT INTO order_items (order_id, product_id, code, title, article, category, colour, grade, unit, qty, price, unit_cost, line_total) VALUES (${OID}, ?, ?, ?, ?, ?, ?, ?, 'metre', ?, ?, ?, ?)`)
        .bind(ref, p.id, p.code, p.title, p.article, p.quality, p.colour, p.grade, l.metres, p.price_per_m || Math.round(p.price_pkr / pieceLen(p)), l.cost, l.total),
        // the same guard as the website: stock_m can never go below zero, so the last metres are sold once
        DB.prepare("UPDATE products SET stock_m = ROUND(stock_m - ?, 2), updated_at = datetime('now') WHERE id = ?").bind(l.metres, p.id),
        ...metreSaleStmts(env, p.id, l.metres, OID, ref, 'Till sale ' + ref));
    }
    for (const x of pays) s.push(DB.prepare(`INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (${OID}, 'payment', ?, ?, '', 'Till', ?)`).bind(ref, x.amount, PAY[x.method], user.username));
    s.push(DB.prepare(`INSERT INTO order_events (order_id, text, user) VALUES (${OID}, ?, ?)`).bind(ref, `Sold at the till by ${user.name}, paid ${method.toLowerCase()}`, user.username));
    if (phone) s.push(DB.prepare(`INSERT INTO customers (phone, name, city, orders, spent) VALUES (?, ?, 'Lahore', 1, ?) ON CONFLICT(phone) DO UPDATE SET name = excluded.name, orders = customers.orders + 1, spent = customers.spent + excluded.spent, last_at = datetime('now')`).bind(phoneKey(phone), name, total));
    s.push(auditStmt(env, user, 'Till sale', 'order', ref, `${lines.map(l => `${l.p.title} ${l.metres} m`).join(', ')}; ${money(total)} ${method}`));
    try { await DB.batch(s); }
    catch (e) {
      const msg = String(e.message);
      if (/UNIQUE/i.test(msg) && /uuid/i.test(msg)) { const again = await receipt(env, 'order_uuid', uuid); if (again) return json({ ...again, repeat: true }); }
      if (/CHECK|constraint/i.test(msg)) throw new Bad(409, 'Not enough metres left for this sale. Someone may have bought the same fabric a moment ago. Check the stock and try again.');
      throw e;
    }
    try { await stockAlerts(env, ids); } catch (e) { console.error(e); }
    return json(await receipt(env, 'ref', ref));
  }

  let x;
  if ((x = route.match(/^\/pos\/receipt\/([A-Z0-9-]{6,30})$/)) && m === 'GET') {
    need(user, 'pos');
    const r = await receipt(env, 'ref', x[1]);
    if (!r) throw new Bad(404, 'No sale with that number.');
    return json(r);
  }

  // the day's sales at the till and on the website, newest first (Pakistan time)
  if (route === '/pos/day' && m === 'GET') {
    need(user, 'pos');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('day') || '') ? url.searchParams.get('day') : pkDay();
    const rows = (await DB.prepare(`SELECT o.ref, o.created_at, o.name, o.total, o.status, o.payment_method, COALESCE(o.channel, 'online') AS channel,
        (SELECT GROUP_CONCAT(i.title || ' ' || (CASE WHEN i.qty = CAST(i.qty AS INTEGER) THEN CAST(i.qty AS INTEGER) ELSE i.qty END) || CASE i.unit WHEN 'metre' THEN ' m' ELSE ' pc' END, ', ') FROM order_items i WHERE i.order_id = o.id) AS items
      FROM orders o WHERE date(o.created_at, '+5 hours') = ? ORDER BY o.id DESC LIMIT 300`).bind(day).all()).results;
    const till = rows.filter(r => r.channel === 'pos' && r.status !== 'cancelled' && r.status !== 'refunded');
    const by = {}; for (const r of till) by[r.payment_method] = (by[r.payment_method] || 0) + r.total;
    const bsp = (await DB.prepare("SELECT ref, at, method, amount, user FROM pos_bespoke_payments WHERE date(at, '+5 hours') = ? ORDER BY id DESC").bind(day).all()).results;
    for (const b of bsp) by[b.method] = (by[b.method] || 0) + b.amount;
    return json({ day, sales: rows, bespoke: bsp, bespoke_total: bsp.reduce((t, b) => t + b.amount, 0), till_total: till.reduce((s, r) => s + r.total, 0), till_count: till.length, by_method: by, can_void: true, needs_pin: !can(user, 'pos.void'), can_report: can(user, 'pos.report') });
  }

  /* shifts */
  if (route === '/pos/shift' && m === 'GET') {
    need(user, 'pos');
    const recent = (await DB.prepare('SELECT * FROM pos_shifts WHERE open IS NULL ORDER BY id DESC LIMIT 30').all()).results;
    return json({ shift: await shiftView(DB, await openShift(DB)), recent: await Promise.all(recent.map(r => shiftView(DB, r))) });
  }
  if (route === '/pos/shift/open' && m === 'POST') {
    need(user, 'pos');
    const b = await body(req), cash = Math.round(Number(String(b.opening_cash ?? '').replace(/,/g, '')));
    if (!Number.isFinite(cash) || cash < 0 || cash > 100000000) throw new Bad(400, 'Enter the cash in the drawer in rupees, e.g. 5000, or 0.');
    try {
      await DB.batch([DB.prepare('INSERT INTO pos_shifts (open, opened_by, opening_cash, start_pay, start_bsp) VALUES (1, ?, ?, (SELECT COALESCE(MAX(id), 0) FROM payments), (SELECT COALESCE(MAX(id), 0) FROM pos_bespoke_payments))').bind(user.name, cash),
        auditStmt(env, user, 'Opened till shift', 'shift', '', `${money(cash)} in the drawer`)]);
    } catch (e) { if (/UNIQUE/i.test(String(e.message))) throw new Bad(409, 'A shift is already open. Close it first.'); throw e; }
    return json({ shift: await shiftView(DB, await openShift(DB)) });
  }
  if (route === '/pos/shift/close' && m === 'POST') {
    need(user, 'pos');
    const b = await body(req), sh = await openShift(DB);
    if (!sh) throw new Bad(409, 'No shift is open.');
    const counted = Math.round(Number(String(b.counted_cash ?? '').replace(/,/g, '')));
    if (!Number.isFinite(counted) || counted < 0 || counted > 100000000 || String(b.counted_cash ?? '').trim() === '') throw new Bad(400, 'Count the cash in the drawer and enter it in rupees.');
    const v = await shiftView(DB, sh), diff = counted - v.expected_now, note = longText(b.note, 300);
    if (diff !== 0 && note.length < 3) throw new Bad(400, `The drawer is ${money(Math.abs(diff))} ${diff > 0 ? 'over' : 'short'}. Add a note saying why.`);
    await DB.batch([
      DB.prepare("UPDATE pos_shifts SET open = NULL, closed_at = datetime('now'), closed_by = ?, counted_cash = ?, expected_cash = ?, note = ?, end_pay = ?, end_bsp = ? WHERE id = ? AND open = 1").bind(user.name, counted, v.expected_now, note, v.last_pay, v.last_bsp, sh.id),
      auditStmt(env, user, 'Closed till shift', 'shift', String(sh.id), `Expected ${money(v.expected_now)}, counted ${money(counted)}${diff ? `, ${money(Math.abs(diff))} ${diff > 0 ? 'over' : 'short'}` : ''}`),
      ...(diff ? [notifyStmt(env, 'till', `Till drawer ${diff > 0 ? 'over' : 'short'} by ${money(Math.abs(diff))}`, `Shift closed by ${user.name}: ${note}`, '#/pos-admin')] : [])
    ]);
    return json({ shift: await shiftView(DB, await DB.prepare('SELECT * FROM pos_shifts WHERE id = ?').bind(sh.id).first()) });
  }

  /* the owner's PIN */
  if (route === '/pos/pin' && m === 'GET') {
    need(user, 'pos');
    return json({ set: !!(await DB.prepare("SELECT 1 FROM pos_config WHERE k = 'pin'").first()), can_set: user.role === 'super', needs_pin: !can(user, 'pos.void') });
  }
  if (route === '/pos/pin' && m === 'POST') {
    if (user.role !== 'super') throw new Bad(403, 'Only the owner or a Super Administrator can set the till PIN.');
    const b = await body(req), pin = String(b.pin || '');
    if (!PIN_RE.test(pin)) throw new Bad(400, 'The PIN is 4 to 8 digits.');
    if (/^(\d)\1+$/.test(pin) || '0123456789012345678'.includes(pin) || '9876543210987654321'.includes(pin)) throw new Bad(400, 'Choose a PIN that is harder to guess than repeated or running digits.');
    const h = await hashPassword(pin);
    await DB.batch([DB.prepare("INSERT INTO pos_config (k, v) VALUES ('pin', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(h)),
      auditStmt(env, user, 'Set till PIN', 'pos', '', 'The PIN for voids and refunds was set or changed')]);
    return json({ ok: true });
  }

  /* void a whole till sale: every payment is paid back and every cut goes back on sale */
  if (route === '/pos/void' && m === 'POST') {
    need(user, 'pos');
    const b = await body(req), o = await tillOrder(DB, b.ref), reason = longText(b.reason, 300);
    if (reason.length < 3) throw new Bad(400, 'Give a reason for the void.');
    if (o.refunded > 0) throw new Bad(409, 'Part of this sale was refunded already. Refund the other cuts instead.');
    const who = await approve(env, req, user, b.pin);
    const paid = (await DB.prepare("SELECT method, SUM(amount) AS amount FROM payments WHERE order_id = ? AND kind = 'payment' GROUP BY method").bind(o.id).all()).results;
    await DB.batch([
      DB.prepare("UPDATE orders SET status = 'cancelled', cancel_reason = ?, refunded = paid_amount, updated_at = datetime('now') WHERE id = ? AND status NOT IN ('cancelled', 'refunded')").bind('Voided at the till: ' + reason, o.id),
      ...paid.map(p => DB.prepare("INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (?, 'refund', ?, ?, '', ?, ?)").bind(o.id, p.amount, p.method, 'Void: ' + reason, user.username)),
      DB.prepare('UPDATE order_items SET refunded = 1 WHERE order_id = ?').bind(o.id),
      ...(await releaseStmts(env, o.id, user, `Till sale ${o.ref} voided`)),
      DB.prepare('UPDATE customers SET orders = MAX(0, orders - 1), spent = MAX(0, spent - ?) WHERE phone = ?').bind(o.paid_amount, phoneKey(o.phone)),
      DB.prepare('INSERT INTO order_events (order_id, text, user) VALUES (?, ?, ?)').bind(o.id, `Voided by ${who}: ${reason}. ${money(o.paid_amount)} paid back, cuts put back on sale`, user.username),
      auditStmt(env, user, 'Voided till sale', 'order', o.ref, `${money(o.paid_amount)}; ${reason}; approved by ${who}`),
      notifyStmt(env, 'refund', `${o.ref} voided`, `${money(o.paid_amount)} paid back by ${who}: ${reason}`, '#/pos-admin')
    ]);
    return json(await receipt(env, 'ref', o.ref));
  }

  /* refund some cuts of a till sale, paid back one way; the cuts go back on sale unless they are kept (e.g. damaged) */
  if (route === '/pos/refund' && m === 'POST') {
    need(user, 'pos');
    const b = await body(req), o = await tillOrder(DB, b.ref), reason = longText(b.reason, 300);
    const ids = [...new Set((Array.isArray(b.items) ? b.items : []).map(Number).filter(n => n > 0))].slice(0, 40);
    if (!ids.length) throw new Bad(400, 'Tick the cuts to refund.');
    if (!PAY[b.method]) throw new Bad(400, 'Choose how the money goes back: cash, card or bank transfer.');
    if (reason.length < 3) throw new Bad(400, 'Give a reason for the refund.');
    const items = (await DB.prepare(`SELECT * FROM order_items WHERE order_id = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(o.id, ...ids).all()).results;
    if (items.length !== ids.length) throw new Bad(400, 'A ticked cut is not on this sale. Reload and try again.');
    if (items.some(i => i.refunded)) throw new Bad(409, 'A ticked cut was refunded already.');
    const amount = items.reduce((t, i) => t + i.line_total, 0), room = o.paid_amount - o.refunded, restock = b.restock !== false;
    if (amount > room) throw new Bad(400, `You can refund up to ${money(room)} on this sale.`);
    const who = await approve(env, req, user, b.pin), full = amount === room, label = items.map(i => `${i.title} ${i.qty} m`).join(', ');
    const s = [
      DB.prepare("INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (?, 'refund', ?, ?, '', ?, ?)").bind(o.id, amount, PAY[b.method], 'Refund: ' + reason, user.username),
      DB.prepare(`UPDATE orders SET refunded = refunded + ?, status = CASE WHEN ? THEN 'refunded' ELSE status END, updated_at = datetime('now') WHERE id = ?`).bind(amount, full ? 1 : 0, o.id),
      DB.prepare(`UPDATE order_items SET refunded = 1 WHERE order_id = ? AND refunded = 0 AND id IN (${ids.map(() => '?').join(',')})`).bind(o.id, ...ids),
      DB.prepare('UPDATE customers SET spent = MAX(0, spent - ?) WHERE phone = ?').bind(amount, phoneKey(o.phone)),
      DB.prepare('INSERT INTO order_events (order_id, text, user) VALUES (?, ?, ?)').bind(o.id, `Refunded ${money(amount)} by ${PAY[b.method].toLowerCase()} for ${label}, approved by ${who}: ${reason}${restock ? '. Cuts put back on sale' : '. Cuts kept off sale'}`, user.username),
      auditStmt(env, user, 'Refunded till sale', 'order', o.ref, `${money(amount)} ${PAY[b.method]} for ${label}; ${reason}; approved by ${who}`),
      notifyStmt(env, 'refund', `Refund on ${o.ref}`, `${money(amount)} for ${label}, approved by ${who}: ${reason}`, '#/pos-admin')
    ];
    if (restock) {
      // what this sale took from each roll, less what earlier refunds or a release already put back
      const moves = (await DB.prepare('SELECT product_id, thaan_id, qty FROM stock_moves WHERE order_id = ? AND thaan_id IS NOT NULL ORDER BY id').bind(o.id).all()).results;
      const onRoll = new Map();
      for (const mv of moves) { const r = onRoll.get(mv.thaan_id) || { product_id: mv.product_id, cm: 0 }; r.cm -= Math.round(mv.qty * 100); onRoll.set(mv.thaan_id, r); }
      for (const i of items) {
        if (!i.product_id) continue;
        s.push(DB.prepare("UPDATE products SET stock_m = ROUND(stock_m + ?, 2), updated_at = datetime('now') WHERE id = ?").bind(i.qty, i.product_id));
        let need = Math.round(i.qty * 100);
        for (const [thaan, r] of onRoll) {
          if (r.product_id !== i.product_id || r.cm <= 0 || need <= 0) continue;
          const back = Math.min(r.cm, need); r.cm -= back; need -= back;
          s.push(DB.prepare('UPDATE thaans SET metres_left = ROUND(metres_left + ?, 2) WHERE id = ?').bind(back / 100, thaan),
            DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, order_id, note, user) VALUES (?, ?, 'return', 'metre', ?, ?, ?, ?)").bind(i.product_id, thaan, back / 100, o.id, `Refund of ${o.ref}`, user.username));
        }
        if (need > 0) s.push(DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, order_id, note, user) VALUES (?, NULL, 'return', 'metre', ?, ?, ?, ?)").bind(i.product_id, need / 100, o.id, `Refund of ${o.ref}`, user.username));
      }
    }
    await DB.batch(s);
    return json(await receipt(env, 'ref', o.ref));
  }

  /* till dashboard (owner and managers) */
  if (route === '/pos/sales' && m === 'GET') {
    if (!can(user, 'pos.report')) throw new Bad(403, 'Your role does not allow this.');
    const d = await tillSales(env, url.searchParams);
    if (url.searchParams.get('format') === 'csv') return csv(d.rows.map(r => ({ ...r, created_at: r.created_at })), ['ref', 'created_at', 'name', 'phone', 'items', 'payment_method', 'total', 'refunded', 'status', 'cashier'], `enzo-till-${d.from}-to-${d.to}`);
    return json({ ...d, can_set_pin: user.role === 'super' });
  }

  /* bespoke deposits and balances paid at the till (open shift; counted in the drawer) */
  if (route === '/pos/bespoke-pay' && m === 'POST') {
    need(user, 'pos'); need(user, 'bespoke.pay');
    const b = await body(req), uuid = String(b.uuid || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid)) throw new Bad(400, 'This payment lost its number. Reload the till and try again.');
    const bspReceipt = async () => {
      const rows = (await DB.prepare('SELECT * FROM pos_bespoke_payments WHERE uuid = ? ORDER BY id').bind(uuid).all()).results;
      if (!rows.length) return null;
      const t = await DB.prepare('SELECT ref, customer, fabric, suits, total, paid_amount, status FROM tailoring_orders WHERE id = ?').bind(rows[0].order_id).first();
      const cu = JSON.parse(t.customer || '{}'), fa = JSON.parse(t.fabric || '{}');
      return { kind: 'bespoke', ref: t.ref, at: rows[0].at, name: cu.name || '', phone: cu.phone || '', fabric: `${t.suits} × ${fa.title || ''}`, total: t.total, paid_amount: t.paid_amount, due: Math.max(0, t.total - t.paid_amount),
        paid_now: rows.reduce((s, r) => s + r.amount, 0), payments: rows.map(r => ({ method: r.method, amount: r.amount })), cashier: rows[0].user };
    };
    const seen = await bspReceipt();
    if (seen) return json({ ...seen, repeat: true });
    if (!(await openShift(DB))) throw new Bad(409, 'Open the shift first: count the cash in the drawer, then press Open shift.');
    const o = await DB.prepare('SELECT * FROM tailoring_orders WHERE ref = ?').bind(String(b.ref || '')).first();
    if (!o) throw new Bad(404, 'No bespoke order with that number.');
    if (['cancelled', 'delivered'].includes(o.status)) throw new Bad(409, `${o.ref} is ${o.status}. It takes no more payments.`);
    const pays = (Array.isArray(b.payments) ? b.payments : []).map(x => ({ method: String(x.method), amount: Math.round(Number(String(x.amount ?? '').replace(/,/g, ''))) })).filter(x => x.amount > 0);
    if (!pays.length) throw new Bad(400, 'Enter the amount paid.');
    if (pays.some(x => !PAY[x.method] || !Number.isFinite(x.amount))) throw new Bad(400, 'Choose cash, card or bank transfer for each payment.');
    if (new Set(pays.map(x => x.method)).size !== pays.length) throw new Bad(400, 'Enter each payment method once.');
    const amount = pays.reduce((t, x) => t + x.amount, 0), due = o.total - o.paid_amount;
    if (amount > due) throw new Bad(400, `That is more than the balance due (${money(due)}).`);
    const label = pays.map(x => `${money(x.amount)} ${PAY[x.method].toLowerCase()}`).join(' and ');
    // the payment rows go in only while the balance still covers them; paid_amount then moves by exactly what went in
    const s = pays.map(x => DB.prepare(`INSERT INTO pos_bespoke_payments (order_id, ref, method, amount, uuid, user) SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT paid_amount FROM tailoring_orders WHERE id = ?) + ? <= (SELECT total FROM tailoring_orders WHERE id = ?)`)
      .bind(o.id, o.ref, PAY[x.method], x.amount, uuid, user.username, o.id, amount, o.id));
    s.push(DB.prepare("UPDATE tailoring_orders SET paid_amount = paid_amount + (SELECT COALESCE(SUM(amount), 0) FROM pos_bespoke_payments WHERE uuid = ?), updated_at = datetime('now') WHERE id = ?").bind(uuid, o.id),
      DB.prepare("INSERT INTO tailoring_events (order_id, text, user, public) SELECT ?, ?, ?, 1 WHERE EXISTS (SELECT 1 FROM pos_bespoke_payments WHERE uuid = ?)").bind(o.id, `Payment received at the shop: ${money(amount)}`, user.username, uuid),
      auditStmt(env, user, 'Took bespoke payment at the till', 'bespoke', o.ref, `${label}; balance was ${money(due)}`));
    try { await DB.batch(s); }
    catch (e) { if (/UNIQUE/i.test(String(e.message))) { const again = await bspReceipt(); if (again) return json({ ...again, repeat: true }); } throw e; }
    const r = await bspReceipt();
    if (!r) throw new Bad(409, 'The balance changed a moment ago. Reload and check what is still due.');
    return json(r);
  }
  return null;
}
