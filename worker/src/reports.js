/* Dashboard, analytics and finance figures. Every number is computed from stored orders, payments,
   stock and visits for the chosen range (Pakistan days). Nothing is estimated unless labelled. */
import { range, DAY, csv, can, getSettings, phoneKey, metreMode, perMetre } from './lib.js';

const LIVE = "o.status NOT IN ('cancelled')";            // orders that count as sales (refunds are subtracted separately)
const OPEN = "('pending', 'confirmed', 'processing', 'ready')";
const pct = (a, b) => b ? Math.round((a - b) / b * 1000) / 10 : null;  // growth in %, null when there is nothing to compare
const r2 = n => Math.round((n || 0) * 100) / 100;

async function period(env, start, end, from, to) {
  const DB = env.DB;
  const [o, it, cost, pay, exp, views] = await DB.batch([
    DB.prepare(`SELECT COUNT(*) AS orders,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status IN ('confirmed', 'processing', 'ready', 'dispatched') THEN 1 ELSE 0 END) AS processing,
      SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN status = 'refunded' THEN 1 ELSE 0 END) AS refunded_orders,
      SUM(CASE WHEN status != 'cancelled' THEN subtotal ELSE 0 END) AS gross,
      SUM(CASE WHEN status != 'cancelled' THEN discount ELSE 0 END) AS discounts,
      SUM(CASE WHEN status != 'cancelled' THEN shipping ELSE 0 END) AS shipping,
      SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END) AS revenue,
      COUNT(DISTINCT CASE WHEN status != 'cancelled' THEN phone END) AS buyers
      FROM orders o WHERE created_at >= ? AND created_at < ?`).bind(start, end),
    DB.prepare(`SELECT SUM(CASE WHEN oi.unit = 'piece' THEN oi.qty ELSE 0 END) AS pieces, SUM(CASE WHEN oi.unit = 'metre' THEN oi.qty ELSE 0 END) AS metres, COUNT(*) AS lines
      FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${LIVE} AND o.created_at >= ? AND o.created_at < ?`).bind(start, end),
    DB.prepare(`SELECT SUM(oi.line_total) AS covered, SUM(oi.unit_cost * oi.qty) AS cost
      FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${LIVE} AND o.status != 'refunded' AND oi.refunded = 0 AND oi.unit_cost IS NOT NULL AND o.created_at >= ? AND o.created_at < ?`).bind(start, end),
    DB.prepare(`SELECT SUM(CASE WHEN kind = 'payment' THEN amount ELSE 0 END) AS collected, SUM(CASE WHEN kind = 'refund' THEN amount ELSE 0 END) AS refunds, SUM(CASE WHEN kind = 'failed' THEN 1 ELSE 0 END) AS failed FROM payments WHERE at >= ? AND at < ?`).bind(start, end),
    DB.prepare('SELECT SUM(amount) AS expenses FROM expenses WHERE day >= ? AND day <= ?').bind(from, to),
    DB.prepare('SELECT SUM(views) AS views FROM visits WHERE day >= ? AND day <= ?').bind(from, to)
  ]);
  const a = o.results[0], i = it.results[0], c = cost.results[0], p = pay.results[0];
  const live = (a.orders || 0) - (a.cancelled || 0);
  const gross = a.gross || 0, refunds = p.refunds || 0, net = gross - (a.discounts || 0) - refunds;
  return {
    orders: a.orders || 0, live_orders: live, pending: a.pending || 0, processing: a.processing || 0, completed: a.completed || 0, cancelled: a.cancelled || 0, refunded_orders: a.refunded_orders || 0,
    gross, discounts: a.discounts || 0, shipping: a.shipping || 0, revenue: a.revenue || 0, refunds, net,
    collected: p.collected || 0, failed_payments: p.failed || 0, expenses: exp.results[0].expenses || 0,
    aov: live ? Math.round((a.revenue || 0) / live) : 0,
    pieces: i.pieces || 0, metres: r2(i.metres), lines_per_order: live ? r2((i.lines || 0) / live) : 0,
    pieces_per_order: live ? r2((i.pieces || 0) / live) : 0, metres_per_order: live ? r2((i.metres || 0) / live) : 0,
    buyers: a.buyers || 0, views: views.results[0].views || 0,
    conversion: views.results[0].views ? r2(live / views.results[0].views * 100) : null,
    profit_covered: c.covered || 0, profit_cost: c.cost || 0, gross_profit: c.covered ? Math.round(c.covered - c.cost) : null,
    profit_coverage: gross ? Math.round((c.covered || 0) / gross * 100) : 0
  };
}

async function customersBlock(env, R) {
  // first order per phone decides "new"; retention = previous period's buyers who bought again this period
  const all = (await env.DB.prepare("SELECT phone, created_at FROM orders WHERE status != 'cancelled'").all()).results, by = {};
  for (const o of all) { const r = by[phoneKey(o.phone)] = by[phoneKey(o.phone)] || { first: o.created_at, now_n: 0, prev_n: 0 }; if (o.created_at < r.first) r.first = o.created_at; if (o.created_at >= R.start && o.created_at < R.end) r.now_n++; if (o.created_at >= R.pStart && o.created_at < R.start) r.prev_n++; }
  const rows = Object.values(by);
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM customers').first()).n;
  const buyers = rows.filter(r => r.now_n > 0);
  const fresh = buyers.filter(r => r.first >= R.start).length;
  const prev = rows.filter(r => r.prev_n > 0), kept = prev.filter(r => r.now_n > 0).length;
  const top = (await env.DB.prepare(`SELECT o.phone, MAX(o.name) AS name, COUNT(*) AS orders, SUM(o.total) AS spent FROM orders o WHERE ${LIVE} AND o.created_at >= ? AND o.created_at < ? GROUP BY o.phone ORDER BY spent DESC LIMIT 5`).bind(R.start, R.end).all()).results;
  return { total, buyers: buyers.length, new: fresh, returning: buyers.length - fresh, retention: prev.length ? Math.round(kept / prev.length * 100) : null, retention_base: prev.length, top };
}

async function inventoryBlock(env, user) {
  const S = await getSettings(env), low = Number(S.low_stock) || 0, lowM = Number(S.low_stock_m) || 0;
  const [p, t] = await env.DB.batch([
    env.DB.prepare("SELECT id, title, code, article, quality, colour, colour_hex, grade, stock, stock_m, length_m, price_pkr, price_per_m, cost_price, cost_per_m FROM products WHERE status = 'active'"),
    env.DB.prepare("SELECT t.product_id, t.grade, t.metres_left, t.cost_per_m FROM thaans t JOIN products p ON p.id = t.product_id WHERE p.status = 'active' AND t.metres_left > 0")
  ]);
  const P = p.results, T = t.results;
  if (metreMode(S)) P.forEach(x => { x.price_per_m = perMetre(x); });   // in metres every shade is sold by the metre
  const metres = r2(P.reduce((s, x) => s + x.stock_m, 0)), pieces = P.reduce((s, x) => s + x.stock, 0);
  const retail = Math.round(P.reduce((s, x) => s + x.stock * x.price_pkr + x.stock_m * (x.price_per_m || 0), 0));
  let cost = 0, costed = 0;
  for (const x of P) {
    const th = T.filter(t => t.product_id === x.id), onTh = th.reduce((s, t) => s + t.metres_left, 0);
    for (const t of th) { const c = t.cost_per_m ?? x.cost_per_m; if (c != null) { cost += t.metres_left * c; costed += t.metres_left * (x.price_per_m || 0); } }
    if (x.cost_per_m != null) { cost += Math.max(0, x.stock_m - onTh) * x.cost_per_m; costed += Math.max(0, x.stock_m - onTh) * (x.price_per_m || 0); }
    if (x.cost_price != null) { cost += x.stock * x.cost_price; costed += x.stock * x.price_pkr; }
  }
  const out = P.filter(x => x.stock <= 0 && (!x.price_per_m || x.stock_m < 1));
  const lowList = P.filter(x => !out.includes(x) && ((low && x.stock > 0 && x.stock <= low) || (lowM && x.price_per_m && x.stock_m > 0 && x.stock_m <= lowM)));
  let bMetres = 0;
  for (const x of P) { const th = T.filter(t => t.product_id === x.id); bMetres += th.filter(t => t.grade === 'B').reduce((s, t) => s + t.metres_left, 0); if (x.grade === 'B') bMetres += Math.max(0, x.stock_m - th.reduce((s, t) => s + t.metres_left, 0)); }
  bMetres = r2(bMetres);
  const byCat = {};
  P.forEach(x => { const c = byCat[x.quality] = byCat[x.quality] || { category: x.quality, metres: 0, pieces: 0, value: 0 }; c.metres = r2(c.metres + x.stock_m); c.pieces += x.stock; c.value += x.stock * x.price_pkr + x.stock_m * (x.price_per_m || 0); });
  return {
    metres, pieces, retail_value: retail, cost_value: can(user, 'products.cost') && costed ? Math.round(cost) : null, cost_coverage: retail ? Math.round(costed / retail * 100) : 0,
    articles: new Set(P.map(x => x.article || x.title)).size, shades: P.length, low: lowList.length, out: out.length, b_metres: bMetres,
    thresholds: { pieces: low, metres: lowM },
    alerts: [...out.map(x => ({ ...x, level: 'out' })), ...lowList.map(x => ({ ...x, level: 'low' }))].slice(0, 12).map(({ cost_price, cost_per_m, ...x }) => x),
    distribution: Object.values(byCat).sort((a, b) => b.value - a.value)
  };
}

async function trend(env, R) {
  const q = (s, e) => env.DB.prepare(`SELECT ${DAY('created_at')} AS day, COUNT(*) AS orders, SUM(total) AS revenue FROM orders o WHERE ${LIVE} AND created_at >= ? AND created_at < ? GROUP BY day`).bind(s, e);
  const [a, b] = await env.DB.batch([q(R.start, R.end), q(R.pStart, R.pEnd)]);
  const pDays = Array.from({ length: R.days }, (_, i) => { const d = new Date(R.pFrom + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  return R.list.map((day, i) => {
    const x = a.results.find(r => r.day === day) || {}, y = b.results.find(r => r.day === pDays[i]) || {};
    return { day, orders: x.orders || 0, revenue: x.revenue || 0, prev_orders: y.orders || 0, prev_revenue: y.revenue || 0 };
  });
}

const bestSql = group => `SELECT ${group}, SUM(oi.line_total) AS revenue, SUM(CASE WHEN oi.unit = 'piece' THEN oi.qty ELSE 0 END) AS pieces, SUM(CASE WHEN oi.unit = 'metre' THEN oi.qty ELSE 0 END) AS metres, COUNT(DISTINCT oi.order_id) AS orders,
  SUM(CASE WHEN oi.unit_cost IS NOT NULL THEN oi.line_total - oi.unit_cost * oi.qty END) AS margin, SUM(CASE WHEN oi.unit_cost IS NOT NULL THEN oi.line_total END) AS margin_base
  FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${LIVE} AND o.status != 'refunded' AND oi.refunded = 0 AND o.created_at >= ? AND o.created_at < ?`;

export async function dashboard(env, req, user) {
  const R = range(req.url), money = can(user, 'finance.view') || can(user, 'reports'), costs = can(user, 'products.cost');
  const [cur, prev, cust, inv, tr] = await Promise.all([period(env, R.start, R.end, R.from, R.to), period(env, R.pStart, R.pEnd, R.pFrom, R.pTo), customersBlock(env, R), inventoryBlock(env, user), trend(env, R)]);
  const [arts, shades, recent, tx, outstanding] = await env.DB.batch([
    env.DB.prepare(bestSql("COALESCE(oi.article, oi.title) AS name, MAX(oi.category) AS category") + ' GROUP BY name ORDER BY revenue DESC LIMIT 6').bind(R.start, R.end),
    env.DB.prepare(bestSql("oi.product_id, MAX(oi.title) AS name, MAX(oi.colour) AS colour, MAX(p.colour_hex) AS hex").replace('JOIN orders o', 'LEFT JOIN products p ON p.id = oi.product_id JOIN orders o') + ' GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 6').bind(R.start, R.end),
    env.DB.prepare('SELECT id, ref, name, city, total, status, paid_amount, refunded, created_at FROM orders ORDER BY id DESC LIMIT 8'),
    env.DB.prepare('SELECT p.id, p.at, p.kind, p.amount, p.method, p.reference, o.ref, o.id AS order_id, o.name FROM payments p JOIN orders o ON o.id = p.order_id ORDER BY p.id DESC LIMIT 8'),
    env.DB.prepare(`SELECT COUNT(*) AS n, SUM(total - paid_amount + refunded) AS due FROM orders WHERE status IN ${OPEN} OR (status = 'dispatched' AND paid_amount - refunded < total)`)
  ]);
  const growth = {};
  for (const k of ['revenue', 'net', 'gross', 'orders', 'live_orders', 'aov', 'collected', 'refunds', 'expenses', 'views', 'pieces', 'metres', 'cancelled']) growth[k] = pct(cur[k], prev[k]);
  const strip = o => { if (!costs) { delete o.gross_profit; delete o.profit_covered; delete o.profit_cost; delete o.profit_coverage; } if (!money) { ['collected', 'expenses', 'refunds', 'failed_payments'].forEach(k => delete o[k]); } return o; };
  const noMargin = r => { if (!costs) { delete r.margin; delete r.margin_base; } return r; };
  return {
    range: { from: R.from, to: R.to, days: R.days, prev_from: R.pFrom, prev_to: R.pTo },
    current: strip(cur), previous: strip(prev), growth,
    outstanding: money ? { orders: outstanding.results[0].n || 0, amount: outstanding.results[0].due || 0 } : null,
    customers: cust, inventory: inv, trend: tr,
    best_articles: arts.results.map(noMargin), best_shades: shades.results.map(noMargin),
    recent_orders: recent.results, transactions: money ? tx.results : []
  };
}

/* ---------- analytics ---------- */
async function analyticsData(env, R, user) {
  const DB = env.DB, costs = can(user, 'products.cost');
  const [arts, cats, shades, days, weekday, cities, cancels, reasons, sales, prods, firstMove] = await DB.batch([
    DB.prepare(bestSql('COALESCE(oi.article, oi.title) AS name, MAX(oi.category) AS category') + ' GROUP BY name ORDER BY revenue DESC').bind(R.start, R.end),
    DB.prepare(bestSql('COALESCE(oi.category, \'Other\') AS name') + ' GROUP BY name ORDER BY revenue DESC').bind(R.start, R.end),
    DB.prepare(bestSql("oi.product_id, MAX(oi.code) AS code, MAX(oi.title) AS name, MAX(oi.colour) AS colour, MAX(oi.grade) AS grade") + ' GROUP BY oi.product_id ORDER BY revenue DESC').bind(R.start, R.end),
    DB.prepare(`SELECT ${DAY('created_at')} AS day, COUNT(*) AS orders, SUM(total) AS revenue, SUM(subtotal) AS gross FROM orders o WHERE ${LIVE} AND created_at >= ? AND created_at < ? GROUP BY day ORDER BY day`).bind(R.start, R.end),
    DB.prepare(`SELECT CAST(strftime('%w', created_at, '+5 hours') AS INTEGER) AS wd, COUNT(*) AS orders, SUM(total) AS revenue FROM orders o WHERE ${LIVE} AND created_at >= ? AND created_at < ? GROUP BY wd`).bind(R.start, R.end),
    DB.prepare(`SELECT COALESCE(NULLIF(city, ''), 'Not given') AS city, COUNT(*) AS orders, SUM(total) AS revenue FROM orders o WHERE ${LIVE} AND created_at >= ? AND created_at < ? GROUP BY city ORDER BY revenue DESC LIMIT 10`).bind(R.start, R.end),
    DB.prepare(`SELECT COUNT(*) AS orders, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled, SUM(CASE WHEN status = 'cancelled' THEN total ELSE 0 END) AS cancelled_value, SUM(CASE WHEN refunded > 0 THEN 1 ELSE 0 END) AS refunded, SUM(refunded) AS refunded_value FROM orders WHERE created_at >= ? AND created_at < ?`).bind(R.start, R.end),
    DB.prepare(`SELECT COALESCE(NULLIF(cancel_reason, ''), 'No reason given') AS reason, COUNT(*) AS n FROM orders WHERE status = 'cancelled' AND created_at >= ? AND created_at < ? GROUP BY reason ORDER BY n DESC`).bind(R.start, R.end),
    DB.prepare(`SELECT product_id, unit, -SUM(qty) AS sold, MAX(at) AS last FROM stock_moves WHERE kind IN ('sale', 'release') AND product_id IS NOT NULL GROUP BY product_id, unit`),
    DB.prepare("SELECT id, code, title, article, quality, colour, grade, stock, stock_m, price_pkr, price_per_m, cost_price, cost_per_m, created_at FROM products WHERE status = 'active'"),
    DB.prepare(`SELECT product_id, unit, -SUM(qty) AS sold FROM stock_moves WHERE kind IN ('sale', 'release') AND at >= ? AND at < ? GROUP BY product_id, unit`).bind(R.start, R.end)
  ]);
  const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const now = Date.now(), ago = t => t ? Math.floor((now - new Date(t.replace(' ', 'T') + 'Z')) / 864e5) : null;
  // stock cover: units sold per day in the range, and days until the current stock runs out at that pace
  const stock = prods.results.map(p => {
    const sp = firstMove.results.find(s => s.product_id === p.id && s.unit === 'piece'), sm = firstMove.results.find(s => s.product_id === p.id && s.unit === 'metre');
    const last = sales.results.filter(s => s.product_id === p.id).map(s => s.last).sort().pop() || null;
    const soldP = (sp && sp.sold) || 0, soldM = r2(sm && sm.sold), rateP = soldP / R.days, rateM = soldM / R.days;
    const cover = [rateP > 0 ? p.stock / rateP : null, rateM > 0 ? p.stock_m / rateM : null].filter(v => v != null);
    const avgStock = (p.stock + soldP / 2) + (p.stock_m + soldM / 2);
    return { id: p.id, code: p.code, title: p.title, colour: p.colour, category: p.quality, stock: p.stock, stock_m: p.stock_m, sold_pieces: soldP, sold_metres: soldM,
      days_cover: cover.length ? Math.floor(Math.min(...cover)) : null, turnover: avgStock > 0 ? r2((soldP + soldM) / avgStock) : null, last_sale: last, days_since_sale: ago(last), listed_days: ago(p.created_at) };
  });
  const noMargin = r => { if (!costs) { delete r.margin; delete r.margin_base; } else r.margin_pct = r.margin_base ? Math.round(r.margin / r.margin_base * 100) : null; return r; };
  const c = cancels.results[0];
  return {
    range: { from: R.from, to: R.to, days: R.days },
    articles: arts.results.map(noMargin), categories: cats.results.map(noMargin), shades: shades.results.map(noMargin),
    days: days.results.map(d => ({ ...d, aov: d.orders ? Math.round(d.revenue / d.orders) : 0 })),
    weekdays: W.map((name, i) => ({ name, ...(weekday.results.find(w => w.wd === i) || { orders: 0, revenue: 0 }) })).map(({ wd, ...x }) => x),
    cities: cities.results,
    cancellations: { orders: c.orders || 0, cancelled: c.cancelled || 0, rate: c.orders ? Math.round(c.cancelled / c.orders * 100) : null, cancelled_value: c.cancelled_value || 0, refunded: c.refunded || 0, refunded_value: c.refunded_value || 0, reasons: reasons.results },
    stock,
    slow: stock.filter(s => (s.stock > 0 || s.stock_m >= 1) && !s.sold_pieces && !s.sold_metres).sort((a, b) => (b.days_since_sale ?? b.listed_days ?? 0) - (a.days_since_sale ?? a.listed_days ?? 0)),
    running_low: stock.filter(s => s.days_cover != null).sort((a, b) => a.days_cover - b.days_cover).slice(0, 15)
  };
}

async function traffic(env, R) {
  const q = col => env.DB.prepare(`SELECT ${col} AS name, SUM(views) AS views FROM visits WHERE day >= ? AND day <= ? GROUP BY ${col} ORDER BY views DESC LIMIT 10`).bind(R.from, R.to);
  const [days, src, pages, countries, devices] = await env.DB.batch([env.DB.prepare('SELECT day, SUM(views) AS views FROM visits WHERE day >= ? AND day <= ? GROUP BY day').bind(R.from, R.to), q('source'), q('path'), q("CASE WHEN country = '??' THEN 'XX' ELSE country END"), q('device')]);
  return { days: R.list.map(d => ({ day: d, views: (days.results.find(x => x.day === d) || {}).views || 0 })), sources: src.results, pages: pages.results, countries: countries.results, devices: devices.results };
}

export async function analytics(env, req, user) { const R = range(req.url); const [a, t] = await Promise.all([analyticsData(env, R, user), traffic(env, R)]); return { ...a, traffic: t }; }

export async function analyticsCsv(env, req, user) {
  const R = range(req.url), d = await analyticsData(env, R, user), k = new URL(req.url).searchParams.get('report') || 'articles';
  const m = can(user, 'products.cost') ? ['margin', 'margin_pct'] : [];
  const sets = {
    articles: [d.articles, ['name', 'category', 'orders', 'pieces', 'metres', 'revenue', ...m]],
    categories: [d.categories, ['name', 'orders', 'pieces', 'metres', 'revenue', ...m]],
    shades: [d.shades, ['code', 'name', 'colour', 'grade', 'orders', 'pieces', 'metres', 'revenue', ...m]],
    days: [d.days, ['day', 'orders', 'gross', 'revenue', 'aov']],
    weekdays: [d.weekdays, ['name', 'orders', 'revenue']],
    cities: [d.cities, ['city', 'orders', 'revenue']],
    stock: [d.stock, ['code', 'title', 'colour', 'category', 'stock', 'stock_m', 'sold_pieces', 'sold_metres', 'turnover', 'days_cover', 'last_sale', 'days_since_sale']],
    slow: [d.slow, ['code', 'title', 'colour', 'stock', 'stock_m', 'last_sale', 'days_since_sale', 'listed_days']],
    cancellations: [d.cancellations.reasons, ['reason', 'n']]
  };
  const [rows, cols] = sets[k] || sets.articles;
  return csv(rows, cols, `enzo-${k}-${R.from}-to-${R.to}`);
}

/* ---------- finance ---------- */
export async function finance(env, req) {
  const R = range(req.url), DB = env.DB, cur = await period(env, R.start, R.end, R.from, R.to);
  const [pays, methods, due, failed, exps, expCat, ledger] = await DB.batch([
    DB.prepare('SELECT p.*, o.ref, o.name FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.at >= ? AND p.at < ? ORDER BY p.id DESC LIMIT 300').bind(R.start, R.end),
    DB.prepare("SELECT COALESCE(NULLIF(method, ''), 'Not recorded') AS method, COUNT(*) AS n, SUM(amount) AS amount FROM payments WHERE kind = 'payment' AND at >= ? AND at < ? GROUP BY method ORDER BY amount DESC").bind(R.start, R.end),
    DB.prepare(`SELECT id, ref, name, phone, status, total, paid_amount, refunded, (total - paid_amount + refunded) AS due, hold_until, created_at FROM orders WHERE status NOT IN ('cancelled', 'refunded') AND total - paid_amount + refunded > 0 ORDER BY created_at`),
    DB.prepare("SELECT p.*, o.ref, o.name FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.kind = 'failed' ORDER BY p.id DESC LIMIT 20"),
    DB.prepare('SELECT * FROM expenses WHERE day >= ? AND day <= ? ORDER BY day DESC, id DESC').bind(R.from, R.to),
    DB.prepare('SELECT category, SUM(amount) AS amount FROM expenses WHERE day >= ? AND day <= ? GROUP BY category ORDER BY amount DESC').bind(R.from, R.to),
    // reconciliation: the order's paid / refunded figures must match its payment records
    DB.prepare(`SELECT o.id, o.ref, o.name, o.paid_amount, o.refunded, COALESCE(SUM(CASE WHEN p.kind = 'payment' THEN p.amount END), 0) AS ledger_paid, COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN p.amount END), 0) AS ledger_refunded,
      SUM(CASE WHEN p.kind = 'payment' AND p.reference = '' THEN 1 ELSE 0 END) AS no_ref
      FROM orders o LEFT JOIN payments p ON p.order_id = o.id GROUP BY o.id HAVING o.paid_amount != ledger_paid OR o.refunded != ledger_refunded OR no_ref > 0 ORDER BY o.id DESC LIMIT 50`)
  ]);
  const D = due.results;
  return {
    range: { from: R.from, to: R.to, days: R.days },
    summary: { gross: cur.gross, discounts: cur.discounts, refunds: cur.refunds, net: cur.net, shipping: cur.shipping, revenue: cur.revenue, collected: cur.collected, expenses: cur.expenses,
      receivable: D.reduce((s, o) => s + o.due, 0), receivable_orders: D.length, unpaid: D.filter(o => !o.paid_amount).length, partial: D.filter(o => o.paid_amount).length,
      net_after_expenses: cur.collected - cur.refunds - cur.expenses },
    payments: pays.results, methods: methods.results, receivables: D, failed: failed.results, expenses: exps.results, expense_categories: expCat.results,
    reconcile: ledger.results.map(r => ({ ...r, issue: r.paid_amount !== r.ledger_paid || r.refunded !== r.ledger_refunded ? 'Order total paid differs from its payment records' : 'Payment recorded without a reference' }))
  };
}
