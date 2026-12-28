/* Fabric stock, in metres. One way in (Fabric receiving), one way out by hand (Stock issuance); sales, refunds and
   cancelled orders move stock by themselves.

   How it fits together
   - Each receipt makes one lot (a row in thaans) that keeps its metres and its cost a metre. Sales and issues take from
     the oldest lot first, so every metre that leaves still knows which supplier it came from and what it cost.
   - stock_moves is the log: available stock = received - sold - issued +/- corrections. Nothing changes a balance
     without a line in it, and nothing here edits or deletes a line.
   - Fabric cost is counted once, when the fabric is SOLD (cost of fabric sold). Receiving is never an expense.
     A dyeing unit's charge is kept apart from the fabric's own cost (receipts.fabric_cost_per_m): that cost was paid
     when the greige was bought, so it values the stock but is never reported as a new purchase.
   - products.stock_m is A quality: the only fabric the shop and the till can sell. B quality and defective metres have
     their own balance (stock_off) and their own log (stock_off_moves). receipts.metres is the whole delivery, so the
     supplier's bill covers every metre; metres_b and metres_d say how much of it was not A. */
import { Bad, json, text, longText, body, csv, money, auditStmt, notifyStmt, need, can, getSettings, metreMode, metresIn, pieceLen, pkDay, range, DAY, takeStmts, stockAlerts } from './lib.js';

let ready = false;
export async function ensureStock(env) {
  if (ready) return;
  const names = async t => (await env.DB.prepare(`SELECT name FROM pragma_table_info('${t}')`).all()).results.map(c => c.name), cols = await names('stock_moves'), rcols = await names('receipts');
  const s = [
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL COLLATE NOCASE, type TEXT NOT NULL CHECK (type IN ('dyeing', 'vendor')),
      phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (name, type))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, batch TEXT NOT NULL, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      title TEXT NOT NULL, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), thaan_id INTEGER REFERENCES thaans(id) ON DELETE SET NULL,
      metres REAL NOT NULL CHECK (metres > 0),
      cost_per_m REAL CHECK (cost_per_m IS NULL OR cost_per_m >= 0),                 -- vendor: purchase price; dyeing unit: dyeing charge
      fabric_cost_per_m REAL CHECK (fabric_cost_per_m IS NULL OR fabric_cost_per_m >= 0), -- dyeing unit only: the greige's own cost
      received_on TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', user TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
      voided_at TEXT, void_reason TEXT NOT NULL DEFAULT '', metres_b REAL NOT NULL DEFAULT 0, metres_d REAL NOT NULL DEFAULT 0, UNIQUE (batch, product_id))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS stock_off (product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, grade TEXT NOT NULL CHECK (grade IN ('B', 'D')),
      metres REAL NOT NULL DEFAULT 0 CHECK (metres >= 0), PRIMARY KEY (product_id, grade))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS stock_off_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      grade TEXT NOT NULL CHECK (grade IN ('B', 'D')), reason TEXT NOT NULL, qty REAL NOT NULL, receipt_id INTEGER REFERENCES receipts(id) ON DELETE SET NULL, note TEXT NOT NULL DEFAULT '', user TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS stock_off_moves_product ON stock_off_moves(product_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS receipts_day ON receipts(received_on)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS receipts_thaan ON receipts(thaan_id)')
  ];
  if (rcols.length) for (const c of ['metres_b', 'metres_d']) if (!rcols.includes(c)) s.push(env.DB.prepare(`ALTER TABLE receipts ADD COLUMN ${c} REAL NOT NULL DEFAULT 0`));
  if (!cols.includes('reason')) s.push(env.DB.prepare("ALTER TABLE stock_moves ADD COLUMN reason TEXT NOT NULL DEFAULT ''"));
  if (!cols.includes('tailoring_id')) s.push(env.DB.prepare('ALTER TABLE stock_moves ADD COLUMN tailoring_id INTEGER'));
  try { await env.DB.batch(s); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
  ready = true;
}

export const GRADE = { A: 'A quality', B: 'B quality', D: 'Defective' };
// change a B or defective balance and log it; the table's own rule refuses to go below zero
const offStmts = (DB, id, grade, qty, reason, { receipt = null, note = '', user = '' } = {}) => [
  DB.prepare('INSERT OR IGNORE INTO stock_off (product_id, grade, metres) VALUES (?, ?, 0)').bind(id, grade),
  DB.prepare('UPDATE stock_off SET metres = ROUND(metres + ?, 2) WHERE product_id = ? AND grade = ?').bind(qty, id, grade),
  DB.prepare('INSERT INTO stock_off_moves (product_id, grade, reason, qty, receipt_id, note, user) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, grade, reason, qty, receipt, note, user)
];
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const TYPE = { dyeing: 'Dyeing unit', vendor: 'External vendor' };
// why fabric left by hand: [kind in the log, label, note required]
export const REASONS = {
  sample: ['adjust', 'Sample or display', false], damage: ['damage', 'Damaged', false], wastage: ['wastage', 'Cutting wastage', false],
  supplier_return: ['adjust', 'Returned to supplier', false], other: ['adjust', 'Other', true]
};
const rupees = (v, what) => {
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (s === '') return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) throw new Bad(400, `${what} is a number in rupees, for example 475 or 92.50.`);
  return Number(s);
};
const dayIn = v => {
  const s = String(v || pkDay());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Bad(400, 'Choose the date received.');
  if (s > pkDay()) throw new Bad(400, 'The date received cannot be in the future.');
  if (s < '2020-01-01') throw new Bad(400, 'Check the year of the date received.');
  return s;
};
const landed = (cost, fabric) => cost == null ? null : r2(cost + (fabric || 0));
const ARTICLE = "COALESCE(NULLIF(p.article, ''), p.quality, p.title)";
// what a B or defective metre of a colour cost: the average of its deliveries, else the colour's own cost
const OFFCOST = 'COALESCE((SELECT SUM(x.metres * (x.cost_per_m + COALESCE(x.fabric_cost_per_m, 0))) / SUM(x.metres) FROM receipts x WHERE x.product_id = p.id AND x.voided_at IS NULL AND x.cost_per_m IS NOT NULL), p.cost_per_m)';
const offNow = async (env, id) => { const l = (await env.DB.prepare(`SELECT o.product_id AS id, o.grade, o.metres, ${OFFCOST} AS cost FROM stock_off o JOIN products p ON p.id = o.product_id${id ? ' WHERE p.id = ' + Number(id) : ''}`).all()).results; return pid => { const g = k => l.find(x => x.id === pid && x.grade === k) || { metres: 0, cost: null }, b = g('B'), d = g('D'); return { b: b.metres, d: d.metres, off_value: r2(b.metres * (b.cost || 0) + d.metres * (d.cost || 0)) }; }; };
// the shade's own cost a metre follows its lots, so metres on no lot are valued at the average of what is on hand
const avgStmt = (DB, id) => DB.prepare('UPDATE products SET cost_per_m = COALESCE((SELECT CAST(ROUND(SUM(metres_left * cost_per_m) / SUM(metres_left)) AS INTEGER) FROM thaans WHERE product_id = ?1 AND metres_left > 0 AND cost_per_m IS NOT NULL), cost_per_m) WHERE id = ?1').bind(id);
const startOf = async env => { const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'stock_start'").first(); try { return r ? JSON.parse(r.value) : { id: 0, at: null }; } catch { return { id: 0, at: null }; } };
const noStock = e => { if (/CHECK|constraint/i.test(String(e.message))) throw new Bad(409, 'There is not that much in stock. Stock cannot go below zero.'); throw e; };

/* Which group of the balance a log line belongs to */
const GROUP = `CASE WHEN m.reason = 'reset' THEN 'reset' WHEN m.kind = 'receive' OR m.reason = 'void' THEN 'received' WHEN m.kind IN ('sale', 'release', 'return') THEN 'sold'
  WHEN m.kind IN ('damage', 'wastage') OR m.reason IN ('sample', 'supplier_return', 'other') THEN 'issued' ELSE 'adjusted' END`;
// a receipt counts on the day the fabric arrived, everything else on the day it was recorded
const MDAY = `CASE WHEN r.id IS NOT NULL AND (m.kind = 'receive' OR m.reason = 'void') THEN r.received_on ELSE ${DAY('m.at')} END`;
const COST = 'COALESCE(t.cost_per_m, p.cost_per_m)';

function filters(url) {
  const q = new URL(url).searchParams, type = q.get('type');
  return { article: text(q.get('article'), 60), product: Number(q.get('product')) || 0, supplier: Number(q.get('supplier')) || 0, type: TYPE[type] ? type : '' };
}
const where = F => {
  const w = [], a = [];
  if (F.article) { w.push(`${ARTICLE} = ?`); a.push(F.article); }
  if (F.product) { w.push('p.id = ?'); a.push(F.product); }
  if (F.supplier) { w.push('s.id = ?'); a.push(F.supplier); }
  if (F.type) { w.push('s.type = ?'); a.push(F.type); }
  return { sql: w.map(x => ' AND ' + x).join(''), args: a };
};

async function receiptRows(env, R, F, supplier) {
  const W = where(F);
  return (await env.DB.prepare(`SELECT r.*, s.name AS supplier, s.type, p.colour, p.colour_hex, p.code, ${ARTICLE} AS article, t.metres_left
    FROM receipts r JOIN suppliers s ON s.id = r.supplier_id LEFT JOIN products p ON p.id = r.product_id LEFT JOIN thaans t ON t.id = r.thaan_id
    WHERE ${R ? 'r.received_on >= ? AND r.received_on <= ?' : '1'}${supplier ? ' AND s.id = ' + Number(supplier) : ''}${W.sql} ORDER BY r.received_on DESC, r.id DESC LIMIT 3000`).bind(...(R ? [R.from, R.to] : []), ...W.args).all()).results
    .map(r => ({ ...r, metres_a: r2(r.metres - r.metres_b - r.metres_d), total: r.cost_per_m == null ? null : r2(r.metres * r.cost_per_m), landed_per_m: landed(r.cost_per_m, r.fabric_cost_per_m), untouched: (r.metres_left || 0) === r2(r.metres - r.metres_b - r.metres_d) }));
}
const hideCosts = (user, rows) => { if (!can(user, 'products.cost')) rows.forEach(r => ['cost_per_m', 'fabric_cost_per_m', 'total', 'landed_per_m', 'avg_cost', 'value', 'cost', 'off_value'].forEach(k => delete r[k])); return rows; };

/* what came in, split so that dyeing charges are never mistaken for purchases of fabric */
function receivedTotals(rows) {
  const T = { metres: 0, b_m: 0, d_m: 0, vendor_m: 0, vendor_cost: 0, dyeing_m: 0, dyeing_cost: 0, greige_value: 0, no_cost_m: 0, no_fabric_cost_m: 0 }; let costed = 0, value = 0;
  for (const r of rows) {
    if (r.voided_at) continue;
    T.metres += r.metres; T.b_m += r.metres_b; T.d_m += r.metres_d;
    if (r.type === 'vendor') { T.vendor_m += r.metres; T.vendor_cost += r.total || 0; }
    else { T.dyeing_m += r.metres; T.dyeing_cost += r.total || 0; T.greige_value += r.metres * (r.fabric_cost_per_m || 0); if (r.fabric_cost_per_m == null) T.no_fabric_cost_m += r.metres; }
    if (r.cost_per_m == null) T.no_cost_m += r.metres; else { costed += r.metres; value += r.metres * r.landed_per_m; }
  }
  for (const k in T) T[k] = r2(T[k]);
  return { ...T, avg_cost: costed ? r2(value / costed) : null };
}

/* opening, in, out and closing metres for each colour (and supplier, when one is chosen) */
async function movement(env, R, F) {
  const st = await startOf(env), W = where(F);
  const rows = (await env.DB.prepare(`SELECT p.id, p.code, p.title, p.colour, p.colour_hex, ${ARTICLE} AS article, ${GROUP} AS g,
      SUM(CASE WHEN ${MDAY} < ? THEN m.qty ELSE 0 END) AS before, SUM(CASE WHEN ${MDAY} >= ? AND ${MDAY} <= ? THEN m.qty ELSE 0 END) AS during
    FROM stock_moves m JOIN products p ON p.id = m.product_id LEFT JOIN thaans t ON t.id = m.thaan_id LEFT JOIN receipts r ON r.thaan_id = t.id LEFT JOIN suppliers s ON s.id = r.supplier_id
    WHERE m.unit = 'metre' AND m.id > ?${W.sql} GROUP BY p.id, g ORDER BY article, p.sort, p.id`).bind(R.from, R.from, R.to, st.id, ...W.args).all()).results;
  const lots = (await env.DB.prepare(`SELECT p.id, SUM(t.metres_left) AS m, SUM(t.metres_left * ${COST}) AS v, SUM(CASE WHEN ${COST} IS NULL THEN t.metres_left ELSE 0 END) AS uncosted
    FROM thaans t JOIN products p ON p.id = t.product_id LEFT JOIN receipts r ON r.thaan_id = t.id LEFT JOIN suppliers s ON s.id = r.supplier_id WHERE t.metres_left > 0${W.sql} GROUP BY p.id`).bind(...W.args).all()).results;
  const prods = (await env.DB.prepare('SELECT id, stock_m, cost_per_m FROM products').all()).results, onLots = (await env.DB.prepare('SELECT product_id AS id, SUM(metres_left) AS m FROM thaans GROUP BY product_id').all()).results;
  const by = new Map();
  for (const x of rows) {
    const c = by.get(x.id) || { id: x.id, code: x.code, title: x.title, colour: x.colour, colour_hex: x.colour_hex, article: x.article, opening: 0, received: 0, sold: 0, issued: 0, adjusted: 0 };
    c.opening += x.before; if (x.g !== 'reset') c[x.g] += x.g === 'sold' || x.g === 'issued' ? -x.during : x.during;
    by.set(x.id, c);
  }
  const src = F.supplier || F.type, off = await offNow(env);
  // a colour held only in B or defective still belongs in the report
  if (!src) for (const p of (await env.DB.prepare(`SELECT p.id, p.code, p.title, p.colour, p.colour_hex, ${ARTICLE} AS article FROM products p WHERE EXISTS (SELECT 1 FROM stock_off o WHERE o.product_id = p.id AND o.metres > 0)${W.sql}`).bind(...W.args).all()).results) if (!by.has(p.id)) by.set(p.id, { ...p, opening: 0, received: 0, sold: 0, issued: 0, adjusted: 0 });
  return [...by.values()].map(c => {
    const l = lots.find(x => x.id === c.id) || { m: 0, v: 0, uncosted: 0 }, p = prods.find(x => x.id === c.id), rest = src ? 0 : r2(p.stock_m - ((onLots.find(x => x.id === c.id) || {}).m || 0));
    const now = r2(l.m + rest), value = r2((l.v || 0) + rest * (p.cost_per_m || 0));
    for (const k of ['opening', 'received', 'sold', 'issued', 'adjusted']) c[k] = r2(c[k]);
    return { ...c, ...(src ? { b: null, d: null, off_value: 0 } : off(c.id)), closing: r2(c.opening + c.received - c.sold - c.issued + c.adjusted), now, avg_cost: now > 0 && !l.uncosted ? r2(value / now) : null, value, uncosted_m: r2(l.uncosted + (p.cost_per_m == null ? rest : 0)) };
  });
}

/* Profit and loss. Sales count on the order's date once confirmed or paid (an unpaid reservation is not a sale yet).
   Each sold metre carries the cost and supplier of the lot it was cut from. */
const FABRIC_BILL = /fabric|dye|dyeing|greige|grey cloth|cloth|yarn|supplier|purchase/i;
async function pnl(env, R, F) {
  const DB = env.DB, filtered = !!(F.article || F.product || F.supplier || F.type), COUNTED = "o.status != 'cancelled' AND NOT (o.status = 'pending' AND o.paid_amount = 0)";
  const [items, moves, ords, held, exps] = await DB.batch([
    DB.prepare(`SELECT oi.*, o.subtotal, o.discount, o.refunded AS money_back, o.status, p.length_m, COALESCE(${ARTICLE}, oi.article, oi.category) AS art FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id WHERE ${COUNTED} AND o.created_at >= ? AND o.created_at < ?`).bind(R.start, R.end),
    DB.prepare(`SELECT m.order_id, m.product_id, s.id AS sid, s.name AS supplier, s.type, SUM(CASE WHEN m.kind = 'sale' THEN -m.qty ELSE 0 END) AS sold, SUM(-m.qty) AS net, SUM(-m.qty * ${COST}) AS cost, SUM(CASE WHEN ${COST} IS NULL THEN -m.qty ELSE 0 END) AS uncosted
      FROM stock_moves m JOIN orders o ON o.id = m.order_id LEFT JOIN products p ON p.id = m.product_id LEFT JOIN thaans t ON t.id = m.thaan_id LEFT JOIN receipts r ON r.thaan_id = t.id LEFT JOIN suppliers s ON s.id = r.supplier_id
      WHERE m.unit = 'metre' AND m.kind IN ('sale', 'release', 'return') AND ${COUNTED} AND o.created_at >= ? AND o.created_at < ? GROUP BY m.order_id, m.product_id, s.id`).bind(R.start, R.end),
    DB.prepare(`SELECT SUM(CASE WHEN o.status = 'refunded' THEN 0 ELSE o.shipping END) AS shipping, COUNT(*) AS n FROM orders o WHERE ${COUNTED} AND o.created_at >= ? AND o.created_at < ?`).bind(R.start, R.end),
    DB.prepare("SELECT COUNT(*) AS n, SUM(total) AS total FROM orders WHERE status = 'pending' AND paid_amount = 0 AND created_at >= ? AND created_at < ?").bind(R.start, R.end),
    DB.prepare('SELECT category, SUM(amount) AS amount FROM expenses WHERE day >= ? AND day <= ? GROUP BY category ORDER BY amount DESC').bind(R.from, R.to)
  ]);
  const out = [];   // one row for each sold product and supplier
  const byOrder = new Map(); for (const i of items.results) { if (!byOrder.has(i.order_id)) byOrder.set(i.order_id, []); byOrder.get(i.order_id).push(i); }
  for (const [oid, list] of byOrder) {
    const o = list[0], live = o.status === 'refunded' ? [] : list.filter(i => !i.refunded);
    const backLines = list.filter(i => i.refunded).reduce((t, i) => t + i.line_total, 0), base = live.reduce((t, i) => t + i.line_total, 0);
    // the discount and any part refund not tied to a line are shared over the lines by value
    const off = o.subtotal ? o.discount * base / o.subtotal : 0, part = o.status === 'refunded' ? 0 : Math.max(0, o.money_back - backLines), k = base ? Math.max(0, base - off - part) / base : 0;
    const prods = new Map();
    for (const i of list) { const g = prods.get(i.product_id) || { i, rev: 0, pieces: 0, pcost: 0, pmissing: false }; if (live.includes(i)) g.rev += i.line_total * k; if (i.unit === 'piece' && live.includes(i)) { g.pieces += i.qty * pieceLen(i); if (i.unit_cost == null) g.pmissing = true; else g.pcost += i.qty * i.unit_cost; } prods.set(i.product_id, g); }
    for (const [pid, g] of prods) {
      const mv = moves.results.filter(m => m.order_id === oid && m.product_id === pid), sold = mv.reduce((t, m) => t + m.sold, 0), row = { id: pid, title: g.i.title, colour: g.i.colour, article: g.i.art };
      if (!sold) { const m = list.filter(i => i.product_id === pid && i.unit === 'metre' && live.includes(i)).reduce((t, i) => ({ q: t.q + i.qty, c: t.c + i.qty * (i.unit_cost || 0), u: t.u + (i.unit_cost == null ? i.qty : 0) }), { q: 0, c: 0, u: 0 });
        out.push({ ...row, sid: null, supplier: null, type: null, revenue: g.rev, metres: g.pieces + m.q, cost: g.pcost + m.c, uncosted: (g.pmissing ? g.pieces : 0) + m.u }); continue; }
      for (const m of mv) out.push({ ...row, sid: m.sid, supplier: m.supplier, type: m.type, revenue: g.rev * m.sold / sold, metres: m.net, cost: m.cost || 0, uncosted: m.uncosted });
    }
  }
  // bespoke orders: the fabric is sold once it has been taken from stock
  let tailoring = 0;
  // older bespoke orders took whole pieces: each counts as its length in metres
  const MQ = "(m.qty * CASE WHEN m.unit = 'piece' THEN COALESCE(p.length_m, 4) ELSE 1 END)";
  try {
    const [bo, bm] = await DB.batch([
      DB.prepare("SELECT id, product_id, status, fabric_total, tailoring_total + other_charges AS work FROM tailoring_orders WHERE created_at >= ? AND created_at < ? AND EXISTS (SELECT 1 FROM stock_moves m WHERE m.tailoring_id = tailoring_orders.id)").bind(R.start, R.end),
      DB.prepare(`SELECT m.tailoring_id AS tid, p.title, p.colour, ${ARTICLE} AS article, s.id AS sid, s.name AS supplier, s.type, SUM(CASE WHEN m.kind = 'sale' THEN -${MQ} ELSE 0 END) AS sold, SUM(-${MQ}) AS net, SUM(-${MQ} * ${COST}) AS cost, SUM(CASE WHEN ${COST} IS NULL THEN -${MQ} ELSE 0 END) AS uncosted
        FROM stock_moves m JOIN tailoring_orders o ON o.id = m.tailoring_id LEFT JOIN products p ON p.id = m.product_id LEFT JOIN thaans t ON t.id = m.thaan_id LEFT JOIN receipts r ON r.thaan_id = t.id LEFT JOIN suppliers s ON s.id = r.supplier_id
        WHERE o.created_at >= ? AND o.created_at < ? GROUP BY m.tailoring_id, s.id`).bind(R.start, R.end)
    ]);
    for (const o of bo.results) {
      const dead = o.status === 'cancelled', mv = bm.results.filter(m => m.tid === o.id), sold = mv.reduce((t, m) => t + m.sold, 0);
      if (!dead) tailoring += o.work;
      for (const m of mv) out.push({ id: o.product_id, title: m.title, colour: m.colour, article: m.article, sid: m.sid, supplier: m.supplier, type: m.type, revenue: dead || !sold ? 0 : o.fabric_total * m.sold / sold, metres: m.net, cost: m.cost || 0, uncosted: m.uncosted });
    }
  } catch (e) { if (!/no such table/i.test(e.message)) throw e; }
  const rows = out.filter(x => (!F.article || x.article === F.article) && (!F.product || x.id === F.product) && (!F.supplier || x.sid === F.supplier) && (!F.type || x.type === F.type));
  const W = where(F);
  // fabric that left without being sold, at cost. Returns to a supplier are not a loss; the clean start is not one either.
  const lost = (await DB.prepare(`SELECT CASE WHEN m.reason != '' THEN m.reason ELSE m.kind END AS reason, SUM(-m.qty) AS metres, SUM(-m.qty * COALESCE(${COST}, 0)) AS cost
    FROM stock_moves m JOIN products p ON p.id = m.product_id LEFT JOIN thaans t ON t.id = m.thaan_id LEFT JOIN receipts r ON r.thaan_id = t.id LEFT JOIN suppliers s ON s.id = r.supplier_id
    WHERE m.unit = 'metre' AND (m.kind IN ('damage', 'wastage') OR m.reason IN ('sample', 'other', 'count')) AND m.at >= ? AND m.at < ?${W.sql} GROUP BY 1`).bind(R.start, R.end, ...W.args).all()).results;
  const offLost = F.supplier || F.type ? [] : (await DB.prepare(`SELECT m.grade || ':' || m.reason AS reason, SUM(-m.qty) AS metres, SUM(-m.qty * COALESCE(${OFFCOST}, 0)) AS cost FROM stock_off_moves m JOIN products p ON p.id = m.product_id
    WHERE m.reason IN ('sample', 'damage', 'wastage', 'other', 'count') AND m.at >= ? AND m.at < ?${W.sql} GROUP BY 1`).bind(R.start, R.end, ...W.args).all()).results;
  lost.push(...offLost);
  const group = (key, name, extra = () => ({})) => {
    const by = new Map();
    for (const x of rows) { const k = key(x), g = by.get(k) || { name: name(x), ...extra(x), metres: 0, revenue: 0, cost: 0, uncosted_m: 0 }; g.metres += x.metres; g.revenue += x.revenue; g.cost += x.cost; g.uncosted_m += x.uncosted; by.set(k, g); }
    return [...by.values()].map(g => ({ ...g, metres: r2(g.metres), revenue: Math.round(g.revenue), cost: Math.round(g.cost), uncosted_m: r2(g.uncosted_m), profit: Math.round(g.revenue) - Math.round(g.cost), margin: g.revenue > 0 ? Math.round((g.revenue - g.cost) / g.revenue * 100) : null })).sort((a, b) => b.revenue - a.revenue);
  };
  const sum = k => rows.reduce((t, x) => t + x[k], 0), revenue = Math.round(sum('revenue')), cost = Math.round(sum('cost')), losses = Math.round(lost.reduce((t, x) => t + x.cost, 0));
  const isBill = e => FABRIC_BILL.test(e.category), expenses = exps.results.filter(e => !isBill(e)), bills = exps.results.filter(isBill);
  const spent = expenses.reduce((t, e) => t + e.amount, 0), delivery = ords.results[0].shipping || 0, gross = revenue - cost;
  const rec = await receiptRows(env, R, F), stock = await movement(env, R, F);
  return {
    range: { from: R.from, to: R.to }, filtered,
    revenue, metres: r2(sum('metres')), cost, gross, margin: revenue > 0 ? Math.round(gross / revenue * 100) : null, losses, loss_lines: lost.map(x => ({ reason: x.reason, metres: r2(x.metres), cost: Math.round(x.cost) })),
    // these belong to the whole shop, not to one fabric, so they are left out when the report is filtered
    delivery: filtered ? null : delivery, tailoring: filtered ? null : tailoring, expenses: filtered ? null : expenses, expenses_total: filtered ? null : spent, bills: filtered ? [] : bills,
    net: filtered ? gross - losses : gross - losses + delivery + tailoring - spent,
    uncosted_m: r2(sum('uncosted')), waiting: held.results[0].n ? { orders: held.results[0].n, total: held.results[0].total } : null,
    received: receivedTotals(rec), stock_m: r2(stock.reduce((t, x) => t + x.now, 0)), stock_value: Math.round(stock.reduce((t, x) => t + x.value, 0)), stock_uncosted_m: r2(stock.reduce((t, x) => t + x.uncosted_m, 0)), off: { b: r2(stock.reduce((t, x) => t + (x.b || 0), 0)), d: r2(stock.reduce((t, x) => t + (x.d || 0), 0)), value: Math.round(stock.reduce((t, x) => t + x.off_value, 0)) },
    articles: group(x => x.article, x => x.article), colours: group(x => x.id, x => x.title), suppliers: group(x => x.sid || 0, x => x.supplier || 'Not on a receipt', x => ({ type: x.type }))
  };
}

export async function stockApi(req, env, route, m, user) {
  if (!/^\/(stock|receiving|suppliers|issue|pnl)(\/|$)/.test(route)) return null;
  await ensureStock(env);
  const DB = env.DB, url = new URL(req.url), A = (...a) => auditStmt(env, user, ...a), costs = can(user, 'products.cost'), asCsv = url.searchParams.get('format') === 'csv';
  let x;

  if (route === '/pnl' && m === 'GET') { need(user, 'finance.view'); need(user, 'products.cost'); const R = range(req.url), d = await pnl(env, R, filters(req.url)); return asCsv ? csv(d.colours, ['name', 'metres', 'revenue', 'cost', 'profit', 'margin', 'uncosted_m'], `enzo-profit-${R.from}-to-${R.to}`) : json(d); }
  if (route === '/stock/report' && m === 'GET') {
    if (!can(user, 'inventory') && !can(user, 'reports')) throw new Bad(403, 'Your role does not allow this.');
    const R = range(req.url), F = filters(req.url), rows = hideCosts(user, await movement(env, R, F)), rec = await receiptRows(env, R, F);
    if (asCsv) return csv(rows, ['article', 'colour', 'code', 'opening', 'received', 'sold', 'issued', 'adjusted', 'closing', 'now', ...(costs ? ['avg_cost', 'value'] : []), 'b', 'd', ...(costs ? ['off_value'] : [])], `enzo-stock-${R.from}-to-${R.to}`);
    const T = receivedTotals(rec); if (!costs) for (const k of Object.keys(T)) if (/cost|value/.test(k)) delete T[k];
    return json({ range: { from: R.from, to: R.to }, rows, received: T });
  }

  if (route === '/stock/options' && m === 'GET') {   // the lists every screen here chooses from
    if (!can(user, 'inventory') && !can(user, 'reports') && !can(user, 'finance.view')) throw new Bad(403, 'Your role does not allow this.');
    const [P, S] = await DB.batch([
      DB.prepare(`SELECT p.id, p.code, p.title, p.colour, p.colour_hex, p.stock_m, p.status, ${ARTICLE} AS article FROM products p WHERE p.status != 'archived' ORDER BY article, p.sort, p.id`),
      DB.prepare('SELECT id, name, type, active FROM suppliers ORDER BY name')
    ]);
    const off = await offNow(env); P.results.forEach(p => { const x = off(p.id); p.b = x.b; p.d = x.d; });
    return json({ products: P.results, suppliers: S.results, reasons: Object.entries(REASONS).map(([k, v]) => ({ id: k, label: v[1], note: v[2] })), costs });
  }

  need(user, 'inventory');
  if (m !== 'GET' && !metreMode(await getSettings(env))) throw new Bad(409, 'Stock is still counted in pieces. Switch it to metres first.');

  /* ---------- current stock ---------- */
  if (route === '/stock' && m === 'GET') {
    const st = await startOf(env);
    const [P, G, L] = await DB.batch([
      DB.prepare(`SELECT p.id, p.code, p.title, p.colour, p.colour_hex, p.stock, p.stock_m, p.cost_per_m, p.status, ${ARTICLE} AS article, (SELECT COALESCE(small_url, url, CASE WHEN small IS NOT NULL THEN '/api/img/' || id || '-800.webp' END) FROM images i WHERE i.product_id = p.id ORDER BY pos LIMIT 1) AS photo FROM products p WHERE p.status != 'archived' OR p.stock_m > 0 ORDER BY article, p.sort, p.id`),
      DB.prepare(`SELECT m.product_id AS id, ${GROUP} AS g, SUM(m.qty) AS q FROM stock_moves m WHERE m.unit = 'metre' AND m.id > ? GROUP BY m.product_id, g`).bind(st.id),
      DB.prepare('SELECT t.product_id AS id, SUM(t.metres_left) AS m, SUM(t.metres_left * COALESCE(t.cost_per_m, p.cost_per_m)) AS v, SUM(CASE WHEN COALESCE(t.cost_per_m, p.cost_per_m) IS NULL THEN t.metres_left ELSE 0 END) AS u FROM thaans t JOIN products p ON p.id = t.product_id WHERE t.metres_left > 0 GROUP BY t.product_id')
    ]);
    const arts = {}, off = await offNow(env);
    for (const p of P.results) {
      const g = k => (G.results.find(x => x.id === p.id && x.g === k) || {}).q || 0, l = L.results.find(x => x.id === p.id) || { m: 0, v: 0, u: 0 }, rest = r2(p.stock_m - l.m), value = r2((l.v || 0) + rest * (p.cost_per_m || 0));
      const c = { id: p.id, code: p.code, title: p.title, colour: p.colour, hex: p.colour_hex, photo: p.photo, status: p.status, received: r2(g('received')), sold: r2(-g('sold')), issued: r2(-g('issued')), adjusted: r2(g('adjusted')), available: r2(p.stock_m), ...off(p.id),
        avg_cost: p.stock_m > 0 && !l.u && !(rest > 0 && p.cost_per_m == null) ? r2(value / p.stock_m) : null, value };
      // the log must add up to the balance; when it does not, say so instead of hiding it
      c.off = st.at ? r2(p.stock_m - (c.received - c.sold - c.issued + c.adjusted)) : 0;
      hideCosts(user, [c]);
      (arts[p.article] = arts[p.article] || { article: p.article, colours: [] }).colours.push(c);
    }
    return json({ started_at: st.at, articles: Object.values(arts), costs, can_reset: user.role === 'super', can_add: can(user, 'products') });
  }
  if ((x = route.match(/^\/stock\/(\d+)$/)) && m === 'GET') {
    const id = Number(x[1]), st = await startOf(env), p = await DB.prepare(`SELECT p.id, p.code, p.title, p.colour, p.colour_hex, p.stock_m, p.status, ${ARTICLE} AS article FROM products p WHERE p.id = ?`).bind(id).first();
    if (!p) throw new Bad(404, 'That colour no longer exists. It may have been deleted.');
    const moves = (await DB.prepare(`SELECT m.id, m.at, m.kind, m.reason, m.unit, m.qty, m.note, m.user, m.order_id, o.ref, s.name AS supplier, r.id AS receipt FROM stock_moves m LEFT JOIN orders o ON o.id = m.order_id LEFT JOIN receipts r ON r.thaan_id = m.thaan_id LEFT JOIN suppliers s ON s.id = r.supplier_id WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 1000`).bind(id).all()).results.map(v => ({ ...v, grade: 'A', old: v.id <= st.id }));
    moves.push(...(await DB.prepare(`SELECT m.id, m.at, m.grade, CASE WHEN m.reason = 'receive' THEN 'receive' ELSE 'adjust' END AS kind, m.reason, 'metre' AS unit, m.qty, m.note, m.user, s.name AS supplier, r.id AS receipt FROM stock_off_moves m LEFT JOIN receipts r ON r.id = m.receipt_id LEFT JOIN suppliers s ON s.id = r.supplier_id WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 1000`).bind(id).all()).results.map(v => ({ ...v, old: v.reason === 'reset' })));
    moves.sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
    if (asCsv) return csv(moves, ['at', 'grade', 'kind', 'reason', 'unit', 'qty', 'supplier', 'ref', 'note', 'user'], 'enzo-' + p.code.toLowerCase() + '-stock-log');
    const o = (await offNow(env, id))(id);
    return json({ product: { ...p, b: o.b, d: o.d }, started_at: st.at, moves, receipts: hideCosts(user, await receiptRows(env, null, { product: id })) });
  }
  // a new colour of a fabric: copies the fabric's price and details; a draft, so hidden from the shop
  if (route === '/stock/colour' && m === 'POST') {
    need(user, 'products');
    const b = await body(req, 1000), base = await DB.prepare('SELECT * FROM products WHERE id = ?').bind(Number(b.base_id) || 0).first();
    if (!base) throw new Bad(404, 'Choose the fabric first.');
    const colour = text(b.colour, 40).replace(/\s+/g, ' ').trim();
    if (!colour) throw new Bad(400, 'Write the colour’s name, like Navy or Bottle green.');
    const hex = /^#[0-9a-f]{6}$/i.test(String(b.hex || '')) ? b.hex : '#888888', article = base.article || base.quality || base.title, title = article + ' ' + colour;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), prefix = String(base.code).replace(/\d+$/, '');
    const codes = (await DB.prepare('SELECT code FROM products WHERE code LIKE ?').bind(prefix + '%').all()).results;
    const code = prefix + String(codes.reduce((mx, c) => Math.max(mx, Number((c.code.match(/(\d+)$/) || [])[1] || 0)), 0) + 1).padStart(3, '0');
    let r;
    try {
      r = await DB.prepare(`INSERT INTO products (slug, code, title, article, quality, finish, colour, colour_hex, length_m, price_pkr, price_per_m, description, note, sort, status, grade, fabric_type, stock, stock_m)
        SELECT ?, ?, ?, article, quality, finish, ?, ?, length_m, price_pkr, price_per_m, description, note, sort + 1, 'draft', grade, fabric_type, 0, 0 FROM products WHERE id = ? RETURNING id`).bind(slug, code, title, colour, hex, base.id).first();
    } catch (e) { throw new Bad(409, /slug/.test(e.message) ? 'This fabric already has that colour.' : 'That colour could not be added.'); }
    await A('Added a colour', 'product', r.id, `${title} (${code}), copied from ${base.title}`).run();
    return json({ ok: true, id: r.id, code, title });
  }
  /* A clean start: every balance to zero, each one logged. Products, orders, payments and the whole old log stay. */
  if (route === '/stock/reset' && m === 'POST') {
    if (user.role !== 'super') throw new Bad(403, 'Only the owner or a Super Administrator can reset stock.');
    if (String((await body(req, 500)).confirm || '').trim().toUpperCase() !== 'RESET') throw new Bad(400, 'Type RESET to confirm.');
    const had = (await DB.prepare('SELECT code, stock, stock_m FROM products WHERE stock > 0 OR stock_m > 0 ORDER BY id').all()).results, note = 'Stock reset to zero for the new receiving system';
    const rest = 'ROUND(p.stock_m - COALESCE((SELECT SUM(t.metres_left) FROM thaans t WHERE t.product_id = p.id), 0), 2)', grid = await DB.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'stock_grid'").first();
    await DB.batch([
      DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, reason, unit, qty, note, user) SELECT product_id, id, 'adjust', 'reset', 'metre', -metres_left, ?, ? FROM thaans WHERE metres_left > 0").bind(note, user.username),
      DB.prepare(`INSERT INTO stock_moves (product_id, kind, reason, unit, qty, note, user) SELECT p.id, 'adjust', 'reset', 'metre', -${rest}, ?, ? FROM products p WHERE ${rest} != 0`).bind(note, user.username),
      DB.prepare("INSERT INTO stock_moves (product_id, kind, reason, unit, qty, note, user) SELECT id, 'adjust', 'reset', 'piece', -stock, ?, ? FROM products WHERE stock > 0").bind(note, user.username),
      DB.prepare("INSERT INTO stock_off_moves (product_id, grade, reason, qty, note, user) SELECT product_id, grade, 'reset', -metres, ?, ? FROM stock_off WHERE metres > 0").bind(note, user.username),
      DB.prepare('UPDATE stock_off SET metres = 0'),
      DB.prepare('UPDATE thaans SET metres_left = 0 WHERE metres_left > 0'),
      DB.prepare("UPDATE products SET stock = 0, stock_m = 0, updated_at = datetime('now') WHERE stock > 0 OR stock_m > 0"),
      ...(grid ? [DB.prepare("UPDATE stock_grid SET cuts = 0, loose_m = 0, updated_at = datetime('now'), updated_by = ?").bind(user.username)] : []),
      DB.prepare("INSERT INTO settings (key, value) SELECT 'stock_start', json_object('id', COALESCE(MAX(id), 0), 'at', datetime('now')) FROM stock_moves WHERE 1 ON CONFLICT(key) DO UPDATE SET value = excluded.value"),
      A('Reset all stock to zero', 'inventory', '', had.length ? 'Before: ' + had.map(p => `${p.code} ${p.stock_m} m${p.stock ? ' + ' + p.stock + ' pieces' : ''}`).join('; ') : 'Every balance was already zero')
    ]);
    return json({ ok: true, cleared: had.length });
  }

  /* ---------- fabric receiving ---------- */
  if (route === '/receiving' && m === 'GET') {
    const R = range(req.url), F = filters(req.url), rows = await receiptRows(env, R, F);
    if (asCsv) { rows.forEach(r => { r.source = TYPE[r.type]; r.status = r.voided_at ? 'Cancelled: ' + r.void_reason : ''; }); return csv(hideCosts(user, rows), ['id', 'received_on', 'article', 'colour', 'code', 'source', 'supplier', 'metres', 'metres_a', 'metres_b', 'metres_d', ...(costs ? ['cost_per_m', 'total', 'fabric_cost_per_m', 'landed_per_m'] : []), 'ref', 'user', 'status'], `enzo-receiving-${R.from}-to-${R.to}`); }
    const T = receivedTotals(rows); if (!costs) for (const k of Object.keys(T)) if (/cost|value/.test(k)) delete T[k];
    return json({ rows: hideCosts(user, rows), totals: T });
  }
  if (route === '/receiving' && m === 'POST') {
    const b = await body(req), batch = String(b.batch || '');
    if (!/^[0-9a-z-]{8,40}$/i.test(batch)) throw new Bad(400, 'This entry lost its number. Reload the page and try again.');
    const lines = (Array.isArray(b.lines) ? b.lines : []).filter(l => l && ['metres', 'metres_b', 'metres_d'].some(k => String(l[k] ?? '').trim() !== '')).slice(0, 60);
    if (!lines.length) throw new Bad(400, 'Enter the metres received for at least one colour.');
    if (new Set(lines.map(l => Number(l.product_id))).size !== lines.length) throw new Bad(400, 'Enter each colour once.');
    // the same entry sent twice (a double tap, a slow connection) is saved once
    if (await DB.prepare('SELECT 1 FROM receipts WHERE batch = ? LIMIT 1').bind(batch).first()) return json({ ok: true, repeat: true });
    const day = dayIn(b.received_on), type = TYPE[b.type] ? b.type : null, ref = longText(b.ref, 300);
    if (!type) throw new Bad(400, 'Choose where the fabric came from: a dyeing unit or an external vendor.');
    const cost = costs ? rupees(b.cost_per_m, 'Cost per metre') : null, fabric = costs && type === 'dyeing' ? rupees(b.fabric_cost_per_m, 'Fabric cost per metre') : null;
    let sup = null; const name = text(b.supplier_name, 80).replace(/\s+/g, ' ').trim();
    if (Number(b.supplier_id)) { sup = await DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(Number(b.supplier_id)).first(); if (!sup || sup.type !== type) throw new Bad(400, `Choose the ${TYPE[type].toLowerCase()} from the list.`); }
    else {
      if (name.length < 2) throw new Bad(400, `Choose the ${TYPE[type].toLowerCase()}, or write its name.`);
      sup = await DB.prepare('SELECT * FROM suppliers WHERE name = ? AND type = ?').bind(name, type).first();
    }
    const rows = [];
    for (const l of lines) {
      const p = await DB.prepare('SELECT id, title FROM products WHERE id = ?').bind(Number(l.product_id) || 0).first();
      if (!p) throw new Bad(404, 'A colour on this entry no longer exists. Reload the page.');
      const part = v => /^0*\.?0*$/.test(String(v ?? '').trim()) ? 0 : metresIn(v, 0.01, 100000);   // an empty box or 0 is none of that quality
      const a = part(l.metres), B = part(l.metres_b), D = part(l.metres_d), metres = r2(a + B + D);
      if (!metres) throw new Bad(400, `Enter the metres of ${p.title}, or leave its boxes empty.`);
      rows.push({ p, a, B, D, metres });
    }
    if (!sup) { await DB.batch([DB.prepare('INSERT OR IGNORE INTO suppliers (name, type) VALUES (?, ?)').bind(name, type), A('Added supplier', 'supplier', name, TYPE[type])]); sup = await DB.prepare('SELECT * FROM suppliers WHERE name = ? AND type = ?').bind(name, type).first(); }
    const s = [], per = landed(cost, fabric);
    rows.forEach(({ p, a, B, D, metres }) => {
      const code = 'R-' + batch.toUpperCase() + '-' + p.id, why = `From ${sup.name}${ref ? ': ' + ref : ''}`;
      if (a) s.push(DB.prepare("INSERT INTO thaans (product_id, code, grade, metres_in, metres_left, cost_per_m, location, note, received_at) VALUES (?, ?, 'A', ?, ?, ?, '', ?, ?)").bind(p.id, code, a, a, per, sup.name, day + ' 00:00:00'));
      s.push(DB.prepare('INSERT INTO receipts (batch, product_id, title, supplier_id, thaan_id, metres, metres_b, metres_d, cost_per_m, fabric_cost_per_m, received_on, ref, user) VALUES (?, ?, ?, ?, (SELECT id FROM thaans WHERE code = ?), ?, ?, ?, ?, ?, ?, ?, ?)').bind(batch, p.id, p.title, sup.id, code, metres, B, D, cost, fabric, day, ref, user.username));
      if (a) s.push(DB.prepare("UPDATE products SET stock_m = ROUND(stock_m + ?, 2), updated_at = datetime('now') WHERE id = ?").bind(a, p.id),
        DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, note, user) SELECT ?, id, 'receive', 'metre', ?, ?, ? FROM thaans WHERE code = ?").bind(p.id, a, why, user.username, code), avgStmt(DB, p.id));
      for (const [g, q] of [['B', B], ['D', D]]) if (q) s.push(...offStmts(DB, p.id, g, q, 'receive', { note: why, user: user.username }),
        DB.prepare('UPDATE stock_off_moves SET receipt_id = (SELECT id FROM receipts WHERE batch = ? AND product_id = ?) WHERE id = (SELECT MAX(id) FROM stock_off_moves WHERE product_id = ? AND grade = ?)').bind(batch, p.id, p.id, g));
    });
    const total = r2(rows.reduce((t, r) => t + r.metres, 0));
    s.push(A('Received fabric', 'supplier', sup.id, `${sup.name} (${TYPE[type]}), ${day}: ${rows.map(r => `${r.p.title} ${r.metres} m${r.B || r.D ? ` (A ${r.a}, B ${r.B}, defective ${r.D})` : ''}`).join(', ')}${cost != null ? ` at ${money(cost)}/m` : ''}`));
    try { await DB.batch(s); } catch (e) { if (/UNIQUE/i.test(e.message)) return json({ ok: true, repeat: true }); throw e; }
    return json({ ok: true, metres: total, total: cost == null ? null : r2(total * cost), supplier: sup.name });
  }
  // the bill often comes after the fabric: cost and reference can be filled in or corrected later, with both values logged
  if ((x = route.match(/^\/receiving\/(\d+)$/)) && m === 'PUT') {
    need(user, 'products.cost');
    const r = await DB.prepare('SELECT r.*, s.type, s.name AS supplier FROM receipts r JOIN suppliers s ON s.id = r.supplier_id WHERE r.id = ?').bind(Number(x[1])).first(), b = await body(req);
    if (!r || r.voided_at) throw new Bad(404, 'That receipt does not exist or was cancelled.');
    const cost = rupees(b.cost_per_m, 'Cost per metre'), fabric = r.type === 'dyeing' ? rupees(b.fabric_cost_per_m, 'Fabric cost per metre') : null, ref = longText(b.ref, 300), show = (c, f) => `${c == null ? 'no cost' : money(c) + '/m'}${f == null ? '' : ' + fabric ' + money(f) + '/m'}`;
    await DB.batch([DB.prepare('UPDATE receipts SET cost_per_m = ?, fabric_cost_per_m = ?, ref = ? WHERE id = ?').bind(cost, fabric, ref, r.id), DB.prepare('UPDATE thaans SET cost_per_m = ? WHERE id = ?').bind(landed(cost, fabric), r.thaan_id), avgStmt(DB, r.product_id),
      A('Changed receipt cost', 'receipt', r.id, `${r.title} from ${r.supplier}: ${show(r.cost_per_m, r.fabric_cost_per_m)} → ${show(cost, fabric)}`)]);
    return json({ ok: true });
  }
  if ((x = route.match(/^\/receiving\/(\d+)\/cancel$/)) && m === 'POST') {
    const r = await DB.prepare('SELECT r.*, t.metres_left, s.name AS supplier FROM receipts r JOIN suppliers s ON s.id = r.supplier_id LEFT JOIN thaans t ON t.id = r.thaan_id WHERE r.id = ?').bind(Number(x[1])).first(), reason = longText((await body(req)).reason, 200);
    if (!r || r.voided_at) throw new Bad(404, 'That receipt does not exist or was already cancelled.');
    if (reason.length < 3) throw new Bad(400, 'Say why this entry is cancelled.');
    const a = r2(r.metres - r.metres_b - r.metres_d);
    if ((r.metres_left || 0) !== a) throw new Bad(409, 'Some of this fabric has already left stock, so the entry cannot be cancelled. Use Correct the balance on the colour instead.');
    try {
      await DB.batch([
        // sold a moment ago: -1 breaks the table's rule and nothing is saved
        ...(a ? [
        DB.prepare("UPDATE thaans SET metres_left = CASE WHEN metres_left = metres_in THEN 0 ELSE -1 END WHERE id = ?").bind(r.thaan_id),
        DB.prepare("UPDATE products SET stock_m = ROUND(stock_m - ?, 2), updated_at = datetime('now') WHERE id = ?").bind(a, r.product_id),
        DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, reason, unit, qty, note, user) VALUES (?, ?, 'adjust', 'void', 'metre', ?, ?, ?)").bind(r.product_id, r.thaan_id, -a, 'Receipt cancelled: ' + reason, user.username)] : []),
        ...[['B', r.metres_b], ['D', r.metres_d]].flatMap(([g, q]) => q ? offStmts(DB, r.product_id, g, -q, 'void', { receipt: r.id, note: 'Receipt cancelled: ' + reason, user: user.username }) : []),
        DB.prepare("UPDATE receipts SET voided_at = datetime('now'), void_reason = ? WHERE id = ?").bind(reason, r.id), avgStmt(DB, r.product_id),
        A('Cancelled receipt', 'receipt', r.id, `${r.title}, ${r.metres} m from ${r.supplier}: ${reason}`)
      ]);
    } catch (e) { noStock(e); }
    return json({ ok: true });
  }

  /* ---------- suppliers and dyeing units ---------- */
  if (route === '/suppliers' && m === 'GET') {
    const rows = (await DB.prepare(`SELECT s.*, COUNT(r.id) AS deliveries, COALESCE(SUM(r.metres), 0) AS metres, SUM(r.metres * r.cost_per_m) AS cost, SUM(CASE WHEN r.id IS NOT NULL AND r.cost_per_m IS NULL THEN r.metres ELSE 0 END) AS uncosted_m, MAX(r.received_on) AS last,
      COALESCE((SELECT -SUM(m.qty) FROM stock_moves m JOIN receipts x ON x.thaan_id = m.thaan_id WHERE x.supplier_id = s.id AND m.reason = 'supplier_return'), 0)
        + COALESCE((SELECT -SUM(m.qty) FROM stock_off_moves m JOIN receipts x ON x.id = m.receipt_id WHERE x.supplier_id = s.id AND m.reason = 'supplier_return'), 0) AS returned
      FROM suppliers s LEFT JOIN receipts r ON r.supplier_id = s.id AND r.voided_at IS NULL GROUP BY s.id ORDER BY s.active DESC, metres DESC, s.name`).all()).results;
    return json({ suppliers: hideCosts(user, rows), costs });
  }
  if ((x = route.match(/^\/suppliers\/(\d+)$/)) && m === 'GET') {
    const s = await DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(Number(x[1])).first();
    if (!s) throw new Bad(404, 'That supplier does not exist.');
    const rows = await receiptRows(env, null, {}, s.id), T = receivedTotals(rows); if (!costs) for (const k of Object.keys(T)) if (/cost|value/.test(k)) delete T[k];
    if (asCsv) return csv(hideCosts(user, rows), ['id', 'received_on', 'article', 'colour', 'metres', 'metres_a', 'metres_b', 'metres_d', ...(costs ? ['cost_per_m', 'total', 'fabric_cost_per_m'] : []), 'ref', 'void_reason'], 'enzo-supplier-' + s.id);
    return json({ supplier: s, rows: hideCosts(user, rows), totals: T, costs });
  }
  if ((route === '/suppliers' && m === 'POST') || ((x = route.match(/^\/suppliers\/(\d+)$/)) && m === 'PUT')) {
    const b = await body(req), name = text(b.name, 80).replace(/\s+/g, ' ').trim(), phone = text(b.phone, 30), note = longText(b.note, 300);
    if (name.length < 2) throw new Bad(400, 'Write the name.');
    try {
      if (m === 'POST') {
        if (!TYPE[b.type]) throw new Bad(400, 'Choose dyeing unit or external vendor.');
        const r = await DB.prepare('INSERT INTO suppliers (name, type, phone, note) VALUES (?, ?, ?, ?) RETURNING id').bind(name, b.type, phone, note).first();
        await A('Added supplier', 'supplier', r.id, `${name} (${TYPE[b.type]})`).run(); return json({ ok: true, id: r.id });
      }
      const old = await DB.prepare('SELECT * FROM suppliers WHERE id = ?').bind(Number(x[1])).first();
      if (!old) throw new Bad(404, 'That supplier does not exist.');
      await DB.batch([DB.prepare('UPDATE suppliers SET name = ?, phone = ?, note = ?, active = ? WHERE id = ?').bind(name, phone, note, b.active === false ? 0 : 1, old.id), A('Edited supplier', 'supplier', old.id, `${old.name} → ${name}${b.active === false ? ', no longer used' : ''}`)]);
      return json({ ok: true });
    } catch (e) { if (/UNIQUE/i.test(e.message)) throw new Bad(409, 'That name is already on the list.'); throw e; }
  }

  /* ---------- stock issuance: sales are listed by themselves; the rest is entered here ---------- */
  if (route === '/issue' && m === 'GET') {
    const R = range(req.url), F = filters(req.url), W = where(F);
    const rows = (await DB.prepare(`SELECT m.id, m.at, m.kind, m.reason, -m.qty AS metres, m.note, m.user, m.order_id, m.tailoring_id, o.ref, p.id AS product_id, p.title, p.colour_hex, ${ARTICLE} AS article, s.name AS supplier
      FROM stock_moves m JOIN products p ON p.id = m.product_id LEFT JOIN orders o ON o.id = m.order_id LEFT JOIN thaans t ON t.id = m.thaan_id LEFT JOIN receipts r ON r.thaan_id = t.id LEFT JOIN suppliers s ON s.id = r.supplier_id
      WHERE m.unit = 'metre' AND m.kind != 'receive' AND m.kind != 'opening' AND m.kind != 'transfer' AND m.reason NOT IN ('reset', 'void', 'regrade') AND m.id > ? AND m.at >= ? AND m.at < ?${W.sql} ORDER BY m.id DESC LIMIT 2000`).bind((await startOf(env)).id, R.start, R.end, ...W.args).all()).results.map(v => ({ ...v, grade: 'A' }));
    rows.push(...(await DB.prepare(`SELECT m.id, m.at, 'adjust' AS kind, m.reason, m.grade, -m.qty AS metres, m.note, m.user, p.id AS product_id, p.title, p.colour_hex, ${ARTICLE} AS article, s.name AS supplier
      FROM stock_off_moves m JOIN products p ON p.id = m.product_id LEFT JOIN receipts r ON r.id = m.receipt_id LEFT JOIN suppliers s ON s.id = r.supplier_id
      WHERE m.reason NOT IN ('receive', 'reset', 'void', 'regrade') AND m.at >= ? AND m.at < ?${W.sql} ORDER BY m.id DESC LIMIT 2000`).bind(R.start, R.end, ...W.args).all()).results);
    rows.sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
    return asCsv ? csv(rows, ['at', 'article', 'title', 'grade', 'kind', 'reason', 'metres', 'supplier', 'ref', 'note', 'user'], `enzo-stock-out-${R.from}-to-${R.to}`) : json({ rows });
  }
  if (route === '/issue' && m === 'POST') {
    const b = await body(req), id = Number(b.product_id) || 0, R = REASONS[b.reason], p = await DB.prepare('SELECT id, title, stock_m FROM products WHERE id = ?').bind(id).first(), note = longText(b.note, 300);
    if (!p) throw new Bad(400, 'Choose the article and colour.');
    if (!R) throw new Bad(400, 'Choose why the fabric is going out.');
    const qty = metresIn(b.metres, 0.01, 100000);
    if (R[2] && note.length < 3) throw new Bad(400, 'Write a note saying where the fabric went.');
    const grade = b.grade ? String(b.grade) : 'A';
    if (!GRADE[grade]) throw new Bad(400, 'Choose the quality: A, B or defective.');
    if (grade !== 'A') {
      const have = (await offNow(env, id))(id)[grade === 'B' ? 'b' : 'd'];
      if (qty > have) throw new Bad(409, `There is only ${have} m of ${GRADE[grade].toLowerCase()} in ${p.title}.`);
      let from = null;
      if (b.reason === 'supplier_return') {
        from = await DB.prepare(`SELECT r.id, s.name, ${grade === 'B' ? 'r.metres_b' : 'r.metres_d'} + COALESCE((SELECT SUM(m.qty) FROM stock_off_moves m WHERE m.receipt_id = r.id AND m.grade = ? AND m.reason = 'supplier_return'), 0) AS left_m FROM receipts r JOIN suppliers s ON s.id = r.supplier_id WHERE r.id = ? AND r.product_id = ? AND r.voided_at IS NULL`).bind(grade, Number(b.receipt_id) || 0, id).first();
        if (!from) throw new Bad(400, 'Choose which delivery is being returned.');
        if (qty > r2(from.left_m)) throw new Bad(409, `That delivery had only ${r2(from.left_m)} m of ${GRADE[grade].toLowerCase()} left to return.`);
      }
      try { await DB.batch([...offStmts(DB, id, grade, -qty, b.reason, { receipt: from && from.id, note: note || (from ? 'Returned to ' + from.name : ''), user: user.username }), A('Issued fabric', 'product', id, `${p.title}, ${GRADE[grade]}: ${qty} m, ${R[1].toLowerCase()}${note ? ' (' + note + ')' : ''}`)]); } catch (e) { noStock(e); }
      return json({ ok: true, left: r2(have - qty) });
    }
    let lot = null;
    if (b.reason === 'supplier_return') {
      lot = await DB.prepare('SELECT r.id, r.thaan_id, t.metres_left, s.name FROM receipts r JOIN thaans t ON t.id = r.thaan_id JOIN suppliers s ON s.id = r.supplier_id WHERE r.id = ? AND r.product_id = ? AND r.voided_at IS NULL').bind(Number(b.receipt_id) || 0, id).first();
      if (!lot) throw new Bad(400, 'Choose which delivery is being returned.');
      if (qty > lot.metres_left) throw new Bad(409, `Only ${lot.metres_left} m of that delivery is left.`);
    }
    const s = [DB.prepare("UPDATE products SET stock_m = ROUND(stock_m - ?, 2), updated_at = datetime('now') WHERE id = ?").bind(qty, id)];
    if (lot) s.push(DB.prepare('UPDATE thaans SET metres_left = ROUND(metres_left - ?, 2) WHERE id = ?').bind(qty, lot.thaan_id), DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, reason, unit, qty, note, user) VALUES (?, ?, 'adjust', 'supplier_return', 'metre', ?, ?, ?)").bind(id, lot.thaan_id, -qty, note || 'Returned to ' + lot.name, user.username));
    else s.push(...takeStmts(env, id, qty, { kind: R[0], reason: b.reason, note, user: user.username }));
    s.push(avgStmt(DB, id), A('Issued fabric', 'product', id, `${p.title}: ${qty} m, ${R[1].toLowerCase()}${lot ? ' ' + lot.name : ''}${note ? ' (' + note + ')' : ''}`));
    if (qty >= 50 || qty > p.stock_m * 0.25) s.push(notifyStmt(env, 'stock_unusual', `Large stock issue: ${p.title}`, `${qty} m, ${R[1].toLowerCase()}, by ${user.name}`, `#/stock/${id}`));
    try { await DB.batch(s); } catch (e) { noStock(e); }
    await stockAlerts(env, [id]);
    return json({ ok: true, left: r2(p.stock_m - qty) });
  }
  // after measuring the shelf: the difference is logged as a correction, never written over the balance
  if ((x = route.match(/^\/stock\/(\d+)\/correct$/)) && m === 'POST') {
    const id = Number(x[1]), b = await body(req), p = await DB.prepare('SELECT id, title, stock_m FROM products WHERE id = ?').bind(id).first(), note = longText(b.note, 300), grade = b.grade ? String(b.grade) : 'A';
    if (!p) throw new Bad(404, 'That colour no longer exists.');
    if (!GRADE[grade]) throw new Bad(400, 'Choose the quality: A, B or defective.');
    if (grade !== 'A') { p.stock_m = (await offNow(env, id))(id)[grade === 'B' ? 'b' : 'd']; p.title += ', ' + GRADE[grade]; }
    const raw = String(b.counted ?? '').trim(), counted = /^0+(\.0+)?$/.test(raw) ? 0 : metresIn(raw, 0, 1000000), diff = r2(counted - p.stock_m);
    if (note.length < 3) throw new Bad(400, 'Say why the count is different.');
    if (Number(b.was) !== p.stock_m) throw new Bad(409, `The balance changed to ${p.stock_m} m while you were counting. Check and enter it again.`);
    if (!diff) return json({ ok: true, diff: 0 });
    if (grade !== 'A') { try { await DB.batch([...offStmts(DB, id, grade, diff, 'count', { note, user: user.username }), A('Corrected stock', 'product', id, `${p.title}: ${p.stock_m} m → ${counted} m; ${note}`)]); } catch (e) { noStock(e); } return json({ ok: true, diff }); }
    const s = [DB.prepare("UPDATE products SET stock_m = ROUND(stock_m + ?, 2), updated_at = datetime('now') WHERE id = ?").bind(diff, id)];
    if (diff < 0) s.push(...takeStmts(env, id, -diff, { kind: 'adjust', reason: 'count', note, user: user.username }));
    else s.push(DB.prepare("INSERT INTO stock_moves (product_id, kind, reason, unit, qty, note, user) VALUES (?, 'adjust', 'count', 'metre', ?, ?, ?)").bind(id, diff, note, user.username));
    s.push(A('Corrected stock', 'product', id, `${p.title}: ${p.stock_m} m → ${counted} m (${diff > 0 ? '+' : ''}${diff}); ${note}`), notifyStmt(env, 'stock_unusual', `Stock corrected: ${p.title}`, `${diff > 0 ? '+' : ''}${diff} m by ${user.name}: ${note}`, `#/stock/${id}`));
    try { await DB.batch(s); } catch (e) { noStock(e); }
    await stockAlerts(env, [id]);
    return json({ ok: true, diff });
  }
  // fabric checked again after it was received: move metres from one quality to another
  if ((x = route.match(/^\/stock\/(\d+)\/quality$/)) && m === 'POST') {
    const id = Number(x[1]), b = await body(req), p = await DB.prepare('SELECT id, title, stock_m FROM products WHERE id = ?').bind(id).first(), note = longText(b.note, 300), from = String(b.from), to = String(b.to);
    if (!p) throw new Bad(404, 'That colour no longer exists.');
    if (!GRADE[from] || !GRADE[to] || from === to) throw new Bad(400, 'Choose two different qualities.');
    const qty = metresIn(b.metres, 0.01, 100000), why = `${GRADE[from]} → ${GRADE[to]}${note ? ': ' + note : ''}`, s = [];
    if (from === 'A') s.push(DB.prepare("UPDATE products SET stock_m = ROUND(stock_m - ?, 2), updated_at = datetime('now') WHERE id = ?").bind(qty, id), ...takeStmts(env, id, qty, { kind: 'adjust', reason: 'regrade', note: why, user: user.username }));
    else s.push(...offStmts(DB, id, from, -qty, 'regrade', { note: why, user: user.username }));
    if (to === 'A') s.push(DB.prepare("UPDATE products SET stock_m = ROUND(stock_m + ?, 2), updated_at = datetime('now') WHERE id = ?").bind(qty, id), DB.prepare("INSERT INTO stock_moves (product_id, kind, reason, unit, qty, note, user) VALUES (?, 'adjust', 'regrade', 'metre', ?, ?, ?)").bind(id, qty, why, user.username));
    else s.push(...offStmts(DB, id, to, qty, 'regrade', { note: why, user: user.username }));
    s.push(avgStmt(DB, id), A('Changed fabric quality', 'product', id, `${p.title}: ${qty} m, ${why}`));
    try { await DB.batch(s); } catch (e) { noStock(e); }
    await stockAlerts(env, [id]);
    return json({ ok: true });
  }
  throw new Bad(404, 'Not found.');
}
