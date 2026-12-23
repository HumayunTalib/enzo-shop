/* Metre stock and the till, through the real Worker with an in-memory database:
   counting stock in metres, cut prices, the website and the till selling from one pool, a sale sent twice,
   two sales racing for the last metres, remnants, split payments, bespoke fabric in metres, and the Cashier role.
     node --import ./test-loader.mjs test-pos.mjs */
import fs from 'node:fs';
import { call, db, env, worker } from './test-harness.mjs';
import { quote } from './src/lib.js';
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };
for (const f of ['schema.sql', 'migrate-v2.sql', 'migrate-v4-accounts.sql', 'migrate-v5-rewards.sql']) {
  const sql = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const st of sql.split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) {
    if (/^PRAGMA/i.test(st)) continue;
    try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw new Error(f + ': ' + e.message); }
  }
}
const add = (slug, title, pieces, price) => db.prepare("INSERT INTO products (slug, code, title, quality, colour, colour_hex, price_pkr, length_m, stock, stock_m, status, visible) VALUES (?, ?, ?, 'PV Blend', 'Navy', '#1F2F63', ?, 4, ?, 0, 'active', 1)").run(slug, slug.toUpperCase(), title, price, pieces);
add('moses-navy', 'Moses Navy', 3, 3969); add('ayrish-navy', 'Ayrish Navy', 1, 3569);
const P = slug => db.prepare('SELECT * FROM products WHERE slug = ?').get(slug);
const uuid = () => crypto.randomUUID();
let r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
const owner = r.cookie;

console.log('\nBefore the switch');
r = await call('GET', '/pos/stock', undefined, owner);
ok(r.status === 200 && r.d.metre_mode === false, 'the till knows stock is still in pieces', r.d);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: P('moses-navy').id, metres: '4' }], payments: [{ method: 'cash', amount: 3969 }] }, owner);
ok(r.status === 409, 'the till will not sell until stock is in metres', r.d);
r = await call('GET', '/stock-unit', undefined, owner);
const mn = r.d.shades.find(s => s.code === 'MOSES-NAVY');
ok(r.d.mode === 'piece' && mn.metres_after === 12 && mn.cut_prices[4] === 3969 && mn.cut_prices[4.5] === 4465 && mn.cut_prices[6] === 5954, 'preview: 3 pieces become 12 m; cuts 4 / 4.5 / 5 / 6 m priced from the piece price', r.d);

console.log('\nCounting stock in metres');
r = await call('POST', '/stock-unit', {}, owner);
ok(r.status === 200 && P('moses-navy').stock_m === 12 && P('moses-navy').stock === 0 && P('ayrish-navy').stock_m === 4, '3 pieces → 12 m, 1 piece → 4 m', r.d);
const logged = db.prepare("SELECT COUNT(*) AS n FROM stock_moves WHERE note LIKE 'Counted in metres%'").get().n;
ok(logged === 4, 'each shade logged: pieces out, metres in', logged);
r = await call('POST', '/stock-unit', {}, owner);
ok(r.status === 200 && P('moses-navy').stock_m === 12, 'doing it again changes nothing', P('moses-navy').stock_m);

console.log('\nThe website sells set cuts');
let q = await quote(env, { items: [{ slug: 'moses-navy', unit: 'metre', qty: '4.5' }] });
ok(q.lines[0].line_total === 4465, 'online: a 4.5 m cut is PKR 4,465', q.lines);
q = await quote(env, { items: [{ slug: 'moses-navy', unit: 'metre', qty: '3.2' }] });
ok(q.unavailable.length === 1 && !q.lines.length, 'online: 3.2 m is not one of the cuts', q);
q = await quote(env, { items: [{ slug: 'moses-navy', unit: 'piece', qty: 1 }] });
ok(q.unavailable.length === 1, 'online: whole pieces are no longer sold', q);
let st = await (await worker.fetch(new Request('https://shop.enzolhr.com/api/stock'), env)).json();
const ayr = st.find(s => s.slug === 'ayrish-navy');
ok(ayr.unit === 'metre' && ayr.max_m === 4 && ayr.cuts['4'] === 3569 && ayr.cuts['5'] === 4461 && ayr.status === 'available', 'shop page gets the cuts, their prices and 4 m left', ayr);

console.log('\nThe till');
const id = P('moses-navy').id, u1 = uuid();
r = await call('POST', '/pos/sale', { order_uuid: u1, lines: [{ product_id: id, metres: '4.5' }, { product_id: P('ayrish-navy').id, metres: '.78' }], payments: [{ method: 'cash', amount: 3000 }, { method: 'card', amount: 2161 }], name: 'Ali' }, owner);
ok(r.status === 200 && r.d.ref.startsWith('POS-') && r.d.total === 4465 + 696 && r.d.payments.length === 2, 'sold 4.5 m and .78 m, paid cash and card', r.d);
ok(P('moses-navy').stock_m === 7.5 && P('ayrish-navy').stock_m === 3.22, 'stock: 12 → 7.5 m and 4 → 3.22 m', [P('moses-navy').stock_m, P('ayrish-navy').stock_m]);
r = await call('POST', '/pos/sale', { order_uuid: u1, lines: [{ product_id: id, metres: '4.5' }], payments: [{ method: 'cash', amount: 4465 }] }, owner);
ok(r.status === 200 && r.d.repeat === true && P('moses-navy').stock_m === 7.5, 'the same sale sent again: first sale returned, no stock taken twice', r.d);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], payments: [{ method: 'cash', amount: 100 }] }, owner);
ok(r.status === 400 && /add up/.test(r.d.error), 'payments that do not match the total are refused', r.d);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: 'abc' }], payments: [{ method: 'cash', amount: 1 }] }, owner);
ok(r.status === 400, 'abc metres refused', r.d);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '9' }], payments: [{ method: 'cash', amount: 8931 }] }, owner);
ok(r.status === 409 && P('moses-navy').stock_m === 7.5, 'more than is left is refused', r.d);

console.log('\nWebsite and till racing for the same metres');
db.prepare('UPDATE products SET stock_m = 4 WHERE id = ?').run(id);
const sale = call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], payments: [{ method: 'cash', amount: 3969 }] }, owner);
const web = worker.fetch(new Request('https://shop.enzolhr.com/api/order', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.9.9' }, body: JSON.stringify({ items: [{ slug: 'moses-navy', unit: 'metre', qty: 4 }], name: 'Sara', phone: '03001234567', city: 'Lahore', method: 'pickup' }) }), env).then(async x => ({ status: x.status, d: await x.json() }));
const [a, b] = await Promise.all([sale, web]);
ok([a.status, b.status].filter(s => s === 200).length <= 1 && P('moses-navy').stock_m >= 0, 'only one of them gets the last 4 m; stock never below 0', [a.status, b.status, P('moses-navy').stock_m]);

console.log('\nRemnants');
db.prepare('UPDATE products SET stock_m = 3.22 WHERE id = ?').run(id);
st = await (await worker.fetch(new Request('https://shop.enzolhr.com/api/stock'), env)).json();
ok(st.find(s => s.slug === 'moses-navy').status === 'remnant', 'under 4 m left: a remnant, no cuts online', st.find(s => s.slug === 'moses-navy'));
r = await call('GET', '/pos/stock', undefined, owner);
const sh = r.d.shades.find(s => s.id === id);
ok(sh.remnant && sh.cuts.every(c => !c.ok), 'the till shows it as a remnant and switches its cuts off', sh);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '3.22' }], payments: [{ method: 'bank', amount: 3195 }] }, owner);
ok(r.status === 200 && P('moses-navy').stock_m === 0, 'the till can still sell the remnant by the metre', r.d);

db.prepare('UPDATE products SET stock_m = 10 WHERE id = ?').run(id);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4.5' }, { product_id: id, metres: '.78' }], payments: [{ method: 'cash', amount: 5239 }] }, owner);
ok(r.status === 200 && r.d.lines.length === 2 && r.d.lines[1].qty === 0.78 && P('moses-navy').stock_m === 4.72, 'two cuts of one shade stay two lines (4.5 m and 0.78 m) for the cutting slip', r.d);

console.log('\nThe day at the till');
r = await call('GET', '/pos/day', undefined, owner);
ok(r.status === 200 && r.d.till_count >= 2 && r.d.by_method.Split && r.d.can_void === true, 'today: till sales, totals by payment method', r.d);

console.log('\nCashier');
r = await call('POST', '/users', { username: 'kashif', name: 'Kashif', role: 'cashier', password: 'counter-pass-123' }, owner);
ok(r.status === 200, 'a Cashier account can be made', r.d);
r = await call('POST', '/login', { username: 'kashif', password: 'counter-pass-123' });
const cash = r.cookie;
db.prepare('UPDATE products SET stock_m = 10 WHERE id = ?').run(id);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '5' }], payments: [{ method: 'cash', amount: 4961 }] }, cash);
ok(r.status === 200, 'the Cashier can sell', r.d);
r = await call('POST', `/inventory/${id}/move`, { kind: 'receive', unit: 'metre', qty: '52.5' }, cash);
ok(r.status === 200, 'the Cashier can receive stock in metres', r.d);
r = await call('POST', `/inventory/${id}/move`, { kind: 'receive', unit: 'piece', qty: '1' }, cash);
ok(r.status === 400, 'stock in pieces is refused once stock is in metres', r.d);
r = await call('DELETE', `/products/${P('ayrish-navy').id}`, undefined, cash);
ok(r.status === 403, 'the Cashier cannot delete a fabric', r.d);
r = await call('GET', '/users', undefined, cash);
ok(r.status === 403, 'the Cashier cannot open staff accounts', r.d);
r = await call('POST', '/stock-unit', { cuts: [4] }, cash);
ok(r.status === 403, 'the Cashier cannot change how stock is counted', r.d);
r = await call('GET', '/pos/day', undefined, cash);
ok(r.status === 200 && r.d.can_void === false, 'the Cashier sees the day but cannot void', r.d);

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
