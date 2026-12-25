/* Audit proof pack (Dec 25): the five sale cases and the defects found, through the real Worker with an in-memory database.
   A check marked DEFECT passes today only because it proves the defect; when the defect is fixed, flip it.
     node --no-warnings --import ./test-loader.mjs test-audit.mjs */
import fs from 'node:fs';
import { call, db, env, worker } from './test-harness.mjs';
import { quote } from './src/lib.js';
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 400) : '')); } };
for (const f of ['schema.sql', 'migrate-v2.sql', 'migrate-v4-accounts.sql', 'migrate-v5-rewards.sql']) {
  const sql = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const st of sql.split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) {
    if (/^PRAGMA/i.test(st)) continue;
    try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw new Error(f + ': ' + e.message); }
  }
}
// one shade: PKR 990 a metre, cost PKR 600 a metre, one thaan of 20 m at cost PKR 550
db.prepare("INSERT INTO products (slug, code, title, quality, colour, colour_hex, price_pkr, price_per_m, cost_per_m, length_m, stock, stock_m, status, visible) VALUES ('moses-navy', 'MOSES-NAVY', 'Moses Navy', 'PV Blend', 'Navy', '#1F2F63', 3960, 990, 600, 4, 1, 0, 'active', 1)").run();
const P = () => db.prepare("SELECT * FROM products WHERE slug = 'moses-navy'").get();
const id = P().id, uuid = () => crypto.randomUUID();
let r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
const owner = r.cookie;
r = await call('POST', '/stock-unit', {}, owner);
db.prepare('UPDATE products SET stock_m = 20 WHERE id = ?').run(id);
db.prepare("INSERT INTO thaans (product_id, code, grade, metres_in, metres_left, cost_per_m) VALUES (?, 'T-1', 'A', 20, 20, 550)").run(id);
const thaan = () => db.prepare("SELECT metres_left FROM thaans WHERE code = 'T-1'").get().metres_left;
r = await call('POST', '/pos/shift/open', { opening_cash: 0 }, owner);
const sale = (lines, amount, method = 'cash') => call('POST', '/pos/sale', { order_uuid: uuid(), lines, payments: [{ method, amount }] }, owner);

console.log('\n1. A 4 m sale at the till');
r = await sale([{ product_id: id, metres: '4' }], 3960);
ok(r.status === 200 && P().stock_m === 16 && thaan() === 16, '4 m × PKR 990 = PKR 3,960; shade and thaan both 16 m', [r.status, r.d.error, P().stock_m, thaan()]);
const sale1 = r.d.ref;

console.log('\n2. A .78 m free cut');
r = await sale([{ product_id: id, metres: '.78' }], 772);
ok(r.status === 200 && P().stock_m === 15.22 && thaan() === 15.22, '.78 m × 990 = PKR 772 (772.2 rounded once); 15.22 m left, no drift', [r.status, r.d.error, P().stock_m, thaan()]);
let ok30 = true;
for (let i = 0; i < 20; i++) { const x = await sale([{ product_id: id, metres: '0.1' }], 99); if (x.status !== 200) ok30 = false; }
ok(ok30 && P().stock_m === 13.22 && thaan() === 13.22, '20 sales of 0.1 m take exactly 2 m (no 0.1 + 0.2 float leftovers)', [P().stock_m, thaan()]);
let q = await quote(env, { items: [{ slug: 'moses-navy', unit: 'metre', qty: '.78' }] });
ok(q.unavailable.length === 1 && !q.lines.length, '.78 m online follows your setting: refused while the minimum is 1 m and the step 0.5 m', q);
q = await quote(env, { items: [{ slug: 'moses-navy', unit: 'metre', qty: '4' }, { slug: 'moses-navy', unit: 'metre', qty: '4' }] });
ok(!q.unavailable.length && q.lines[0].qty === 8 && q.lines[0].line_total === 7920, 'fixed H2: two 4 m lengths of one shade in a bag sell as 8 m for PKR 7,920', q);
q = await quote(env, { items: [{ slug: 'moses-navy', unit: 'metre', qty: '2.5' }] });
ok(!q.unavailable.length && q.lines[0].line_total === 2475, 'fixed C2: the website sells any length on the metre step, e.g. 2.5 m for PKR 2,475', q);

console.log('\n3. A sale with a PKR packing fee');
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], packing: 250, payments: [{ method: 'cash', amount: 4210 }] }, owner);
ok(r.status === 400, 'DEFECT C1: there is no packing charge; a till sale of fabric + PKR 250 packing is refused', [r.status, r.d.error]);
const cols = db.prepare("SELECT name FROM pragma_table_info('orders') UNION ALL SELECT name FROM pragma_table_info('order_items')").all().map(c => c.name);
ok(!cols.some(c => /pack/.test(c)), 'DEFECT C1: orders and order_items have no packing column, so packing cost cannot be kept apart from fabric cost', cols.filter(c => /pack|ship|cost/.test(c)));
r = await sale([{ product_id: id, metres: '4' }], 3960);
const ci = db.prepare('SELECT unit_cost FROM order_items ORDER BY id DESC LIMIT 1').get();
ok(ci.unit_cost === 550, 'fixed H3: a sale records the cost of the roll it came from (PKR 550/m), not the shade cost (PKR 600/m)', ci);
const sale3 = r.d.ref;

console.log('\n4. Full and partial refunds');
r = await sale([{ product_id: id, metres: '2' }, { product_id: id, metres: '1.5' }], 3465);
const two = r.d, items = db.prepare('SELECT id, qty FROM order_items WHERE order_id = (SELECT id FROM orders WHERE ref = ?) ORDER BY id').all(two.ref);
const before = { shade: P().stock_m, thaan: thaan() };
r = await call('POST', '/pos/refund', { ref: two.ref, items: [items[1].id], method: 'cash', reason: 'wrong shade' }, owner);
ok(r.status === 200 && P().stock_m === Math.round((before.shade + 1.5) * 100) / 100, 'partial refund: PKR 1,485 back, 1.5 m back on the shade', [r.status, r.d.error, P().stock_m]);
ok(thaan() === Math.round((before.thaan + 1.5) * 100) / 100, 'fixed H4: a till refund puts the 1.5 m back on the roll it came from too', [thaan(), P().stock_m]);
r = await call('GET', '/dashboard?from=2026-01-01&to=2027-12-31', undefined, owner);
const shade = (r.d.shades || r.d.best_shades || []).find(s => s.product_id === id) || {};
const soldM = db.prepare("SELECT SUM(qty) AS m, SUM(line_total) AS t FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = ? AND oi.refunded = 0 AND o.status NOT IN ('cancelled')").get(id);
ok(shade.revenue === soldM.t, 'fixed H5: the dashboard leaves the refunded 1.5 m out of sales and margin', { dashboard: shade.revenue, kept: soldM.t });
r = await call('POST', '/pos/void', { ref: sale3, reason: 'customer changed mind' }, owner);
ok(r.status === 200 && P().stock_m === Math.round((before.shade + 1.5 + 4) * 100) / 100 && thaan() === Math.round((before.thaan + 1.5 + 4) * 100) / 100, 'full void: PKR 3,960 back, 4 m back on the shade and on its thaan', [r.status, r.d.error, P().stock_m, thaan()]);
r = await call('POST', '/pos/void', { ref: sale3, reason: 'again' }, owner);
ok(r.status !== 200 || P().stock_m === Math.round((before.shade + 5.5) * 100) / 100, 'voiding twice puts nothing back twice', [r.status, P().stock_m]);

console.log('\n5. The till and the website at the same moment');
db.prepare('UPDATE products SET stock_m = 4 WHERE id = ?').run(id);
db.prepare('UPDATE thaans SET metres_left = 4').run();
const a = sale([{ product_id: id, metres: '4' }], 3960);
const b = worker.fetch(new Request('https://shop.enzolhr.com/api/order', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.9.8' }, body: JSON.stringify({ items: [{ slug: 'moses-navy', unit: 'metre', qty: 4 }], name: 'Ali Raza', phone: '0300 1234567', city: 'Lahore', method: 'pickup' }) }), env);
const [x, y] = await Promise.all([a, b]);
const wins = [x.status, y.status].filter(s => s === 200).length;
ok(wins === 1 && P().stock_m === 0 && thaan() === 0, 'one of them gets the last 4 m, the other is told; shade and thaan end at 0, never below', [x.status, y.status, P().stock_m, thaan()]);
const uid = uuid();
const [s1, s2] = await Promise.all([call('POST', '/pos/sale', { order_uuid: uid, lines: [{ product_id: id, metres: '1' }], payments: [{ method: 'cash', amount: 990 }] }, owner), call('POST', '/pos/sale', { order_uuid: uid, lines: [{ product_id: id, metres: '1' }], payments: [{ method: 'cash', amount: 990 }] }, owner)]);
ok(db.prepare('SELECT COUNT(*) AS n FROM orders WHERE order_uuid = ?').get(uid).n <= 1, 'the same till sale sent twice at once is taken once', [s1.status, s2.status]);

console.log('\nRefund of metres sold before any roll');
db.prepare('UPDATE products SET stock_m = 10 WHERE id = ?').run(id); db.prepare('UPDATE thaans SET metres_left = 0').run();
r = await sale([{ product_id: id, metres: '2' }], 1980);
const noRoll = db.prepare('SELECT unit_cost, id FROM order_items ORDER BY id DESC LIMIT 1').get();
ok(noRoll.unit_cost === 600, 'metres no roll covers cost the shade cost PKR 600/m', noRoll);
r = await call('POST', '/pos/refund', { ref: r.d.ref, items: [noRoll.id], method: 'cash', reason: 'returned' }, owner);
ok(r.status === 200 && P().stock_m === 10 && thaan() === 0, 'its refund goes back on the shade only; the empty roll stays empty', [r.status, P().stock_m, thaan()]);

console.log('\nOther checks');
const idx = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orders'").all().map(i => i.name);
ok(!idx.some(n => /channel/.test(n)), 'MEDIUM M2: no index on orders.channel; till reports scan every order with date(created_at, +5 hours)', idx);
const grid = fs.readFileSync(new URL('./src/stock-sheet.js', import.meta.url), 'utf8');
ok(/metres_left = 0 WHERE product_id = \? AND \? <= 0/.test(grid), 'DEFECT M1: a stock count only resets thaans when the shade reaches 0 m, so thaans can disagree with the count', true);

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
