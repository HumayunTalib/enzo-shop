/* ENZO till (point of sale) at the shop counter: admin > Till (#/pos).
   It sells from the same stock rows as the website, in one database transaction per sale, so the till and the
   website can never both take the last metres: the stock_m >= 0 rule refuses the second sale.
   Every sale carries a one-time number from the till (order_uuid). Sending the same sale twice, for example after a
   dropped connection, returns the first sale and takes no stock again.
   Stock must be counted in metres (admin > Inventory > Count stock in metres) before the till sells. */
import { Bad, json, text, longText, body, money, getSettings, catalogue, metreMode, cutsOf, metrePrice, pieceLen, metresIn, metreSaleStmts, auditStmt, notifyStmt, stockAlerts, need, can, pkDay, imgUrls } from './lib.js';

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
    env.DB.prepare('SELECT code, title, colour, unit, qty, price, line_total FROM order_items WHERE order_id = ? ORDER BY id').bind(o.id),
    env.DB.prepare("SELECT method, amount FROM payments WHERE order_id = ? AND kind = 'payment' ORDER BY id").bind(o.id),
    env.DB.prepare('SELECT user FROM order_events WHERE order_id = ? ORDER BY id LIMIT 1').bind(o.id)
  ]);
  return { ref: o.ref, at: o.created_at, name: o.name, phone: o.phone, note: o.note, total: o.total, status: o.status, channel: o.channel || 'online', lines: items.results, payments: pays.results, cashier: ev.results[0] ? ev.results[0].user : '' };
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
    const lines = cuts.map(c => { const p = rows.find(r => r.id === c.id), metres = c.cm / 100; return { p, metres, total: metrePrice(p, metres) }; });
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
        .bind(ref, p.id, p.code, p.title, p.article, p.quality, p.colour, p.grade, l.metres, p.price_per_m || Math.round(p.price_pkr / pieceLen(p)), p.cost_per_m, l.total),
        // the same guard as the website: stock_m can never go below zero, so the last metres are sold once
        DB.prepare("UPDATE products SET stock_m = ROUND(stock_m - ?, 2), updated_at = datetime('now') WHERE id = ?").bind(l.metres, p.id),
        ...metreSaleStmts(env, p.id, l.metres, OID, ref, 'Till sale ' + ref));
    }
    for (const x of pays) s.push(DB.prepare(`INSERT INTO payments (order_id, kind, amount, method, reference, note, user) VALUES (${OID}, 'payment', ?, ?, '', 'Till', ?)`).bind(ref, x.amount, PAY[x.method], user.username));
    s.push(DB.prepare(`INSERT INTO order_events (order_id, text, user) VALUES (${OID}, ?, ?)`).bind(ref, `Sold at the till by ${user.name}, paid ${method.toLowerCase()}`, user.username));
    if (phone) s.push(DB.prepare(`INSERT INTO customers (phone, name, city, orders, spent) VALUES (?, ?, 'Lahore', 1, ?) ON CONFLICT(phone) DO UPDATE SET name = excluded.name, orders = customers.orders + 1, spent = customers.spent + excluded.spent, last_at = datetime('now')`).bind(phone, name, total));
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
        (SELECT GROUP_CONCAT(i.title || ' ' || i.qty || CASE i.unit WHEN 'metre' THEN ' m' ELSE ' pc' END, ', ') FROM order_items i WHERE i.order_id = o.id) AS items
      FROM orders o WHERE date(o.created_at, '+5 hours') = ? ORDER BY o.id DESC LIMIT 300`).bind(day).all()).results;
    const till = rows.filter(r => r.channel === 'pos' && r.status !== 'cancelled' && r.status !== 'refunded');
    const by = {}; for (const r of till) by[r.payment_method] = (by[r.payment_method] || 0) + r.total;
    return json({ day, sales: rows, till_total: till.reduce((s, r) => s + r.total, 0), till_count: till.length, by_method: by, can_void: can(user, 'pos.void') });
  }
  return null;
}
