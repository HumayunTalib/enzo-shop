/* Stock count: the simple stock screen. One fabric (article) has several colours; each colour has three qualities
   (A, B, defective), and each quality is counted as 4 m cut pieces and loose fabric in metres.

   A quality is what the shop and the till sell. With stock counted in metres (the shop's setting), the sellable
   metres are A pieces × piece length + A loose metres, and sales take loose fabric first, then pieces. B quality and
   defective are kept here for the owner's count and are not sold online or at the till.
   Every save logs the change in stock_moves and the audit log. */
import { Bad, json, text, body, auditStmt, need, can, getSettings, metreMode, pieceLen, metresIn } from './lib.js';

let ready = false;
async function ensure(env) {
  if (ready) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS stock_grid (
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    grade TEXT NOT NULL CHECK (grade IN ('A', 'B', 'D')),
    cuts INTEGER NOT NULL DEFAULT 0 CHECK (cuts >= 0),
    loose_m REAL NOT NULL DEFAULT 0 CHECK (loose_m >= 0),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), updated_by TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (product_id, grade))`).run();
  ready = true;
}
const r2 = n => Math.round(n * 100) / 100;
const cutsIn = v => {
  const s = String(v == null ? '' : v).trim();
  if (s === '') return 0;
  if (!/^\d+$/.test(s)) throw new Bad(400, 'Pieces are whole numbers, like 0, 1 or 12.');
  const n = Number(s); if (n > 100000) throw new Bad(400, 'That is too many pieces.'); return n;
};
const looseIn = v => {
  const s = String(v == null ? '' : v).trim();
  return s === '' || /^0*(\.0*)?$/.test(s) ? 0 : metresIn(s, 0, 1000000);   // takes 2.5, 3.78 and .78
};

// A quality as it stands: the pieces saved here, never more than the sellable metres allow
function aNow(p, g, S) {
  const len = pieceLen(p);
  if (!metreMode(S)) return { cuts: p.stock, loose: r2(p.stock_m) };
  return { cuts: 0, loose: r2(p.stock_m) };   // metres only (Dec 25): no 4 m pieces, every metre is loose fabric
}

// B quality and defective as saved; with stock in metres, pieces saved before Dec 25 show as their metres
const kept = (g, p, S) => !g ? { cuts: 0, loose: 0 } : metreMode(S) ? { cuts: 0, loose: r2(g.cuts * pieceLen(p) + g.loose_m) } : { cuts: g.cuts, loose: r2(g.loose_m) };

export async function stockSheetApi(req, env, route, m, user) {
  if (!route.startsWith('/stock-sheet')) return null;
  need(user, 'inventory');
  await ensure(env);
  const DB = env.DB, S = await getSettings(env);

  if (route === '/stock-sheet' && m === 'GET') {
    const [P, G] = await DB.batch([
      DB.prepare("SELECT id, code, title, article, quality, colour, colour_hex, length_m, price_pkr, stock, stock_m, status, (SELECT COALESCE(small_url, url, CASE WHEN small IS NOT NULL THEN '/api/img/' || id || '-800.webp' END) FROM images i WHERE i.product_id = products.id ORDER BY pos LIMIT 1) AS photo FROM products WHERE status != 'archived' ORDER BY COALESCE(article, title), sort, id"),
      DB.prepare('SELECT * FROM stock_grid')
    ]);
    const grid = {}; for (const g of G.results) (grid[g.product_id] = grid[g.product_id] || {})[g.grade] = g;
    const groups = {};
    for (const p of P.results) {
      const key = p.article || p.quality || p.title, gg = grid[p.id] || {};
      (groups[key] = groups[key] || { article: key, colours: [] }).colours.push({
        id: p.id, code: p.code, title: p.title, colour: p.colour, hex: p.colour_hex, photo: p.photo, status: p.status, piece_m: pieceLen(p),
        A: aNow(p, gg.A, S), B: kept(gg.B, p, S), D: kept(gg.D, p, S),
        updated: [gg.A, gg.B, gg.D].filter(Boolean).map(x => x.updated_at).sort().pop() || null
      });
    }
    return json({ metre_mode: metreMode(S), can_add: can(user, 'products'), articles: Object.values(groups) });
  }

  let x;
  if ((x = route.match(/^\/stock-sheet\/(\d+)$/)) && m === 'PUT') {
    const id = Number(x[1]), b = await body(req, 2000);
    const p = await DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!p) throw new Bad(404, 'That colour no longer exists.');
    const want = {}; for (const g of ['A', 'B', 'D']) want[g] = { cuts: cutsIn(b[g] && b[g].cuts), loose: looseIn(b[g] && b[g].loose) };
    const len = pieceLen(p), M = metreMode(S);
    if (M) for (const g of ['A', 'B', 'D']) { want[g].loose = r2(want[g].cuts * len + want[g].loose); want[g].cuts = 0; }
    const old = await DB.prepare("SELECT * FROM stock_grid WHERE product_id = ? AND grade = 'A'").bind(id).first();
    const before = aNow(p, old, S);
    const newStock = M ? 0 : want.A.cuts, newM = M ? r2(want.A.cuts * len + want.A.loose) : want.A.loose;
    const dPieces = newStock - p.stock, dM = r2(newM - p.stock_m);
    const note = 'Stock count', s = [
      DB.prepare("UPDATE products SET stock = ?, stock_m = ?, updated_at = datetime('now') WHERE id = ?").bind(newStock, newM, id)
    ];
    if (dPieces) s.push(DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) VALUES (?, 'adjust', 'piece', ?, ?, ?)").bind(id, dPieces, note, user.username));
    if (dM) s.push(DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, note, user) VALUES (?, 'adjust', 'metre', ?, ?, ?)").bind(id, dM, note, user.username));
    // thaans follow the count: what is left on them can't be more than the A quality metres now
    if (dM < 0) s.push(DB.prepare('UPDATE thaans SET metres_left = 0 WHERE product_id = ? AND ? <= 0').bind(id, newM));
    for (const g of ['A', 'B', 'D']) s.push(DB.prepare(`INSERT INTO stock_grid (product_id, grade, cuts, loose_m, updated_by) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (product_id, grade) DO UPDATE SET cuts = excluded.cuts, loose_m = excluded.loose_m, updated_at = datetime('now'), updated_by = excluded.updated_by`).bind(id, g, want[g].cuts, want[g].loose, user.username));
    const fmt = q => M ? `${q.loose} m` : `${q.cuts} × ${len} m, ${q.loose} m loose`;
    s.push(auditStmt(env, user, 'Counted stock', 'product', id, `${p.title}: A ${fmt(want.A)} (was ${fmt(before)}); B ${fmt(want.B)}; defective ${fmt(want.D)}`));
    await DB.batch(s);
    return json({ ok: true, A: aNow({ ...p, stock: newStock, stock_m: newM }, { cuts: want.A.cuts }, S), B: want.B, D: want.D, metres_only: M });
  }

  // a new colour of a fabric: copies the fabric's price and details; hidden from the shop until it has a photo
  if (route === '/stock-sheet/colour' && m === 'POST') {
    need(user, 'products');
    const b = await body(req, 1000), base = await DB.prepare('SELECT * FROM products WHERE id = ?').bind(Number(b.base_id) || 0).first();
    if (!base) throw new Bad(404, 'Choose the fabric first.');
    const colour = text(b.colour, 40).replace(/\s+/g, ' ').trim();
    if (!colour) throw new Bad(400, 'Write the colour’s name, like Navy or Bottle green.');
    const hex = /^#[0-9a-f]{6}$/i.test(String(b.hex || '')) ? b.hex : '#888888';
    const article = base.article || base.quality || base.title, title = article + ' ' + colour;
    const slug = (article + '-' + colour).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const prefix = String(base.code).replace(/\d+$/, '');
    const codes = (await DB.prepare('SELECT code FROM products WHERE code LIKE ?').bind(prefix + '%').all()).results;
    const n = codes.reduce((mx, c) => Math.max(mx, Number((c.code.match(/(\d+)$/) || [])[1] || 0)), 0) + 1;
    const code = prefix + String(n).padStart(3, '0');
    let r;
    try {
      r = await DB.prepare(`INSERT INTO products (slug, code, title, article, quality, finish, colour, colour_hex, length_m, price_pkr, price_per_m, description, note, sort, status, grade, fabric_type, cost_price, cost_per_m, stock, stock_m)
        SELECT ?, ?, ?, article, quality, finish, ?, ?, length_m, price_pkr, price_per_m, description, note, sort + 1, 'draft', grade, fabric_type, cost_price, cost_per_m, 0, 0 FROM products WHERE id = ? RETURNING id`).bind(slug, code, title, colour, hex, base.id).first();
    } catch (e) { throw new Bad(409, /slug/.test(e.message) ? 'This fabric already has that colour.' : 'That colour could not be added.'); }
    await auditStmt(env, user, 'Added a colour', 'product', r.id, `${title} (${code}), copied from ${base.title}`).run();
    return json({ ok: true, id: r.id, code, title });
  }
  throw new Bad(404, 'Not found.');
}
