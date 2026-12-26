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
ok(ayr.unit === 'metre' && ayr.max_m === 4 && !ayr.cuts && ayr.price === 892 && ayr.price_per_m === 892.25 && ayr.piece_price === 3569 && ayr.status === 'available', 'metres only: shop page gets PKR 892 a metre and 4 m left, no set cuts', ayr);
q = await quote(env, { items: [{ slug: 'ayrish-navy', unit: 'metre', qty: '2.5' }, { slug: 'ayrish-navy', unit: 'metre', qty: '1' }] });
ok(q.lines.length === 1 && q.lines[0].qty === 3.5 && q.lines[0].line_total === 3123 && !q.unavailable.length, 'online: 2.5 m + 1 m of one shade sell as 3.5 m for PKR 3,123', q);

console.log('\nThe till');
const id = P('moses-navy').id, u1 = uuid();
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], payments: [{ method: 'cash', amount: 3969 }] }, owner);
ok(r.status === 409 && /Open the shift/.test(r.d.error) && P('moses-navy').stock_m === 12, 'no sale until a shift is open', r.d);
r = await call('POST', '/pos/shift/open', { opening_cash: '5,000' }, owner);
ok(r.status === 200 && r.d.shift.open && r.d.shift.opening_cash === 5000, 'shift opened with PKR 5,000 in the drawer', r.d);
r = await call('POST', '/pos/shift/open', { opening_cash: 0 }, owner);
ok(r.status === 409, 'a second shift cannot open while one is open', r.d);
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
ok(st.find(s => s.slug === 'moses-navy').status === 'available', 'metres only: 3.22 m left is still on sale online', st.find(s => s.slug === 'moses-navy'));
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
r = await call('POST', '/receiving', { batch: 'cash-batch-1', type: 'dyeing', supplier_name: 'Test Dyeing', lines: [{ product_id: id, metres: '52.5' }] }, cash);
ok(r.status === 200, 'the Cashier can receive stock in metres', r.d);
r = await call('POST', `/inventory/${id}/move`, { kind: 'receive', unit: 'metre', qty: '1' }, cash);
ok(r.status === 410, 'the old stock routes are closed once stock is in metres', r.d);
r = await call('DELETE', `/products/${P('ayrish-navy').id}`, undefined, cash);
ok(r.status === 403, 'the Cashier cannot delete a fabric', r.d);
r = await call('GET', '/users', undefined, cash);
ok(r.status === 403, 'the Cashier cannot open staff accounts', r.d);
r = await call('POST', '/stock-unit', { cuts: [4] }, cash);
ok(r.status === 403, 'the Cashier cannot change how stock is counted', r.d);
r = await call('GET', '/pos/day', undefined, cash);
ok(r.status === 200 && r.d.can_void === true && r.d.needs_pin === true && r.d.can_report === false, 'the Cashier sees the day; a void needs the owner PIN', r.d);


console.log('\nThe owner PIN, voids and refunds');
db.prepare('UPDATE products SET stock_m = 20 WHERE id = ?').run(id);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }, { product_id: id, metres: '6' }], payments: [{ method: 'cash', amount: 9923 }], phone: '0300 1234567', name: 'Ali' }, cash);
const sold = r.d;
ok(r.status === 200 && P('moses-navy').stock_m === 10 && db.prepare("SELECT spent FROM customers WHERE phone = '923001234567'").get()?.spent === 9923, 'the Cashier sells 4 m + 6 m; the customer is kept under one phone key', [r.d, db.prepare('SELECT * FROM customers').all()]);
r = await call('POST', '/pos/void', { ref: sold.ref, reason: 'wrong shade' }, cash);
ok(r.status === 403 && /no PIN is set/.test(r.d.error), 'no PIN set yet: the Cashier cannot void', r.d);
r = await call('POST', '/pos/pin', { pin: '2580' }, cash);
ok(r.status === 403, 'the Cashier cannot set the PIN', r.d);
r = await call('POST', '/pos/pin', { pin: '1111' }, owner);
ok(r.status === 400, 'an easy PIN (1111) is refused', r.d);
r = await call('POST', '/pos/pin', { pin: '2580' }, owner);
ok(r.status === 200 && !JSON.stringify(db.prepare('SELECT * FROM pos_config').all()).includes('2580'), 'the owner sets a PIN; only its hash is stored', r.d);
r = await call('POST', '/pos/refund', { ref: sold.ref, items: [sold.lines[0].id], method: 'cash', reason: 'stain', pin: '0000' }, cash);
ok(r.status === 403 && P('moses-navy').stock_m === 10, 'a wrong PIN is refused and nothing changes', r.d);
r = await call('POST', '/pos/refund', { ref: sold.ref, items: [sold.lines[0].id], method: 'cash', reason: 'customer changed mind', pin: '2580' }, cash);
ok(r.status === 200 && r.d.refunded === 3969 && r.d.status !== 'refunded' && P('moses-navy').stock_m === 14 && r.d.lines[0].refunded === 1, 'with the PIN: the 4 m cut refunded in cash and back on sale', r.d);
r = await call('POST', '/pos/refund', { ref: sold.ref, items: [sold.lines[0].id], method: 'cash', reason: 'again', pin: '2580' }, cash);
ok(r.status === 409 && P('moses-navy').stock_m === 14, 'the same cut cannot be refunded twice', r.d);
r = await call('POST', '/pos/void', { ref: sold.ref, reason: 'mistake', pin: '2580' }, cash);
ok(r.status === 409, 'a sale with a refund cannot be voided; refund the rest instead', r.d);
r = await call('POST', '/pos/refund', { ref: sold.ref, items: [sold.lines[1].id], method: 'card', reason: 'damaged roll', restock: false }, owner);
ok(r.status === 200 && r.d.status === 'refunded' && P('moses-navy').stock_m === 14, 'the owner needs no PIN; the 6 m kept off sale; sale now refunded in full', r.d);

r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '5' }], payments: [{ method: 'cash', amount: 2000 }, { method: 'bank', amount: 2961 }] }, cash);
const v = r.d;
r = await call('POST', '/pos/void', { ref: v.ref, reason: 'rang up the wrong fabric', pin: '2580' }, cash);
ok(r.status === 200 && r.d.status === 'cancelled' && r.d.refunds.length === 2 && P('moses-navy').stock_m === 14, 'void: both payments paid back and the 5 m back on sale', [r.d, P('moses-navy').stock_m]);
r = await call('POST', '/pos/void', { ref: v.ref, reason: 'again', pin: '2580' }, cash);
ok(r.status === 409, 'a voided sale cannot be voided again', r.d);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], payments: [{ method: 'cash', amount: 3969 }] }, cash);
const g = r.d.ref;
let tries = 0; for (let i = 0; i < 6; i++) { r = await call('POST', '/pos/void', { ref: g, reason: 'guess', pin: '99' + String(10 + i) }, cash); tries++; }
ok(r.status === 429, 'after 5 wrong PINs the till waits 15 minutes', r.d);

console.log('\nClosing the shift');
r = await call('GET', '/pos/shift', undefined, cash);
const exp = r.d.shift.expected_now;
const want = 5000 + db.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount ELSE -amount END),0) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.channel = 'pos' AND p.method = 'Cash'").get().n;
ok(r.status === 200 && exp === want, 'expected cash = opening cash + cash taken − cash paid back', [exp, want]);
r = await call('POST', '/pos/shift/close', { counted_cash: exp - 500 }, cash);
ok(r.status === 400 && /short/.test(r.d.error), 'PKR 500 short needs a note', r.d);
r = await call('POST', '/pos/shift/close', { counted_cash: exp - 500, note: 'gave change from my own wallet' }, cash);
ok(r.status === 200 && r.d.shift.difference === -500 && db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE title LIKE 'Till drawer short%'").get().n === 1, 'shift closed PKR 500 short, and the owner is notified', r.d);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], payments: [{ method: 'cash', amount: 3969 }] }, cash);
ok(r.status === 409, 'no sales after the shift closes', r.d);

console.log('\nTill dashboard');
r = await call('GET', '/pos/sales', undefined, cash);
ok(r.status === 403, 'the Cashier cannot open the dashboard', r.d);
r = await call('GET', '/pos/sales', undefined, owner);
ok(r.status === 200 && r.d.voided === 1 && r.d.refunds > 0 && r.d.net === r.d.taken - r.d.refunds && r.d.by_cut.some(c => c.m === 4.5), 'today: sales, voids, refunds, net, and metres by cut length', r.d);
r = await call('GET', '/pos/sales?cut=6', undefined, owner);
ok(r.status === 200 && r.d.rows.length >= 1 && r.d.rows.every(x => /6 m/.test(x.items)), 'filter: sales with a 6 m cut', r.d.rows);
r = await call('GET', '/pos/sales?method=bank', undefined, owner);
ok(r.status === 200 && r.d.rows.length >= 1 && r.d.rows.every(x => /Bank|Split/.test(x.payment_method)), 'filter: paid by bank transfer', r.d.rows);
const c = await worker.fetch(new Request('https://shop.enzolhr.com/secure-admin-portal/api/pos/sales?format=csv', { headers: { cookie: owner } }), env);
const body = await c.text();
ok(c.status === 200 && /text\/csv/.test(c.headers.get('content-type') || '') && body.split('\n')[0].includes('ref'), 'CSV export', body.slice(0, 200));


console.log('\nRoles, page by page (the server refuses what the menu hides)');
const routes = ['/dashboard', '/hq', '/orders', '/customers', '/finance', '/analytics', '/visitors', '/notifications', '/users', '/audit', '/settings', '/pos/sales', '/pos/stock', '/pos/day', '/pos/shift', '/pos/pin', '/products', '/stock-unit', '/bespoke?status=open'];
const codes = async ck => { const out = {}; for (const rt of routes) out[rt] = (await call('GET', rt, undefined, ck)).status; return out; };
const cashOk = ['/pos/stock', '/pos/day', '/pos/shift', '/pos/pin', '/products', '/stock-unit', '/bespoke?status=open'];
let cc = await codes(cash);
ok(cashOk.every(rt => cc[rt] === 200), 'Cashier can open: till, today’s sales, shifts, PIN status, fabrics, metre stock, bespoke', cc);
ok(routes.filter(rt => !cashOk.includes(rt)).every(rt => cc[rt] === 403), 'Cashier is refused: dashboard, orders, customers, finance, analytics, visitors, notifications, staff, audit, settings, till dashboard', cc);
r = await call('GET', '/pulse', undefined, cash);
ok(r.status === 200 && r.d.unread === 0 && r.d.new_orders === 0, 'Cashier gets no order or notification counts', r.d);
r = await call('POST', '/users', { username: 'sana', name: 'Sana', role: 'store', password: 'manager-pass-123' }, owner);
const mgr = (await call('POST', '/login', { username: 'sana', password: 'manager-pass-123' })).cookie;
cc = await codes(mgr);
ok(['/dashboard', '/orders', '/pos/sales', '/pos/day', '/finance'].every(rt => cc[rt] === 200) && cc['/users'] === 403, 'Store Manager: sales, till dashboard, finance, audit log; not staff accounts', cc);
r = await call('POST', '/pos/shift/open', { opening_cash: 1000 }, mgr);
db.prepare('UPDATE products SET stock_m = 8 WHERE id = ?').run(id);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: '4' }], payments: [{ method: 'card', amount: 3969 }] }, mgr);
const ms = r.d;
r = await call('POST', '/pos/void', { ref: ms.ref, reason: 'customer left' }, mgr);
ok(r.status === 200 && P('moses-navy').stock_m === 8, 'Store Manager voids without the PIN; the 4 m goes back (live stock 8 m)', r.d);
r = await call('POST', '/pos/pin', { pin: '1357' }, mgr);
ok(r.status === 403, 'Store Manager cannot change the PIN', r.d);
const audit = db.prepare("SELECT action, detail, user FROM audit WHERE action IN ('Voided till sale', 'Refunded till sale', 'Set till PIN') ORDER BY id").all();
ok(audit.length >= 4 && audit.some(a => /approved by Kashif with the owner’s PIN/.test(a.detail)) && audit.some(a => /Moses Navy 4 m/.test(a.detail)) && !JSON.stringify(audit).includes('2580'), 'audit log: who, which cuts, reason, approver; never the PIN', audit);
r = await call('GET', '/pos/sales', undefined, owner);
const byPay = r.d.by_method;
ok(r.d.net === r.d.taken - r.d.refunds && byPay.Card === db.prepare("SELECT COALESCE(SUM(CASE p.kind WHEN 'payment' THEN p.amount ELSE -p.amount END),0) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.channel = 'pos' AND p.method = 'Card'").get().n, 'voids and refunds come off net takings and off their payment method', r.d);

console.log('\nPhone numbers: one customer however it was typed');
const { phoneKey } = await import('./src/lib.js');
const same = ['0300 1234567', '0300-1234567', '+92 300 1234567', '0092 300 1234567', '92 0300 1234567', '300 1234567', '923001234567'];
ok(same.every(x => phoneKey(x) === '923001234567'), 'all PK mobile forms → 923001234567', same.map(phoneKey));
ok(phoneKey('042-35761234') === '924235761234' && phoneKey('+92 42 3576 1234') === '924235761234', 'Lahore landline, local or +92 → 924235761234', [phoneKey('042-35761234'), phoneKey('+92 42 3576 1234')]);
ok(phoneKey('00971 50 123 4567') === '971501234567' && phoneKey('+971 50 123 4567') === '971501234567', 'UAE number: 00971 and +971 match, and stay UAE', phoneKey('00971 50 123 4567'));
ok(phoneKey('1234') === '1234' && phoneKey('12345') !== phoneKey('1234') && phoneKey('0300 1234568') !== phoneKey('0300 1234567'), 'short numbers are never padded, and one digit apart stays apart');
ok(phoneKey('') === '' && phoneKey(null) === '', 'no number gives no key');


console.log('\nBespoke payments at the till');
db.prepare("INSERT INTO accounts (uid, name, phone) VALUES ('uid-bilal', 'Bilal', '03001112223')").run();
const accId = db.prepare("SELECT id FROM accounts WHERE uid = 'uid-bilal'").get().id;
db.prepare(`INSERT INTO tailoring_orders (ref, account_id, request_key, status, product_id, fabric, suits, package, package_price, tailoring_total, fabric_total, total, paid_amount, measurements, customer)
  VALUES ('BSP-261223-TEST', ?, 'k1', 'cutting', ?, '{"title":"Moses Navy","code":"MOSES-NAVY"}', 1, 'standard', 2500, 2500, 3969, 6469, 0, '{}', '{"name":"Bilal","phone":"03001112223"}')`).run(accId, id);
const bu = uuid();
{ const open = (await call('GET', '/pos/shift', undefined, owner)).d.shift; if (open) await call('POST', '/pos/shift/close', { counted_cash: open.expected_now }, owner); }
r = await call('POST', '/pos/bespoke-pay', { uuid: bu, ref: 'BSP-261223-TEST', payments: [{ method: 'cash', amount: 3000 }] }, cash);
ok(r.status === 409 && /Open the shift/.test(r.d.error), 'no bespoke payment while the shift is closed', r.d);
r = await call('POST', '/pos/shift/open', { opening_cash: 2000 }, cash);
r = await call('POST', '/pos/bespoke-pay', { uuid: bu, ref: 'BSP-261223-TEST', payments: [{ method: 'cash', amount: 3000 }, { method: 'card', amount: 500 }] }, cash);
ok(r.status === 200 && r.d.paid_now === 3500 && r.d.due === 2969 && r.d.payments.length === 2, 'Cashier takes a PKR 3,500 deposit (3,000 cash + 500 card); 2,969 still due', r.d);
r = await call('POST', '/pos/bespoke-pay', { uuid: bu, ref: 'BSP-261223-TEST', payments: [{ method: 'cash', amount: 3000 }, { method: 'card', amount: 500 }] }, cash);
ok(r.status === 200 && r.d.repeat === true && db.prepare("SELECT paid_amount FROM tailoring_orders WHERE ref = 'BSP-261223-TEST'").get().paid_amount === 3500, 'the same payment sent again counts once', r.d);
r = await call('POST', '/pos/bespoke-pay', { uuid: uuid(), ref: 'BSP-261223-TEST', payments: [{ method: 'cash', amount: 3000 }] }, cash);
ok(r.status === 400 && /more than the balance/.test(r.d.error), 'more than the balance is refused', r.d);
r = await call('GET', '/pos/shift', undefined, cash);
ok(r.d.shift.expected_now === 5000 && r.d.shift.bespoke_cash === 3000, 'the 3,000 cash deposit counts in the drawer (2,000 + 3,000)', r.d.shift);
r = await call('GET', '/pos/day', undefined, cash);
ok(r.d.bespoke.length === 2 && r.d.bespoke_total === 3500, 'Today’s sales lists the bespoke payments', r.d.bespoke);
r = await call('GET', '/pos/sales', undefined, owner);
ok(r.d.bespoke_total === 3500 && r.d.bespoke[0].name === 'Bilal' && r.d.net === r.d.taken - r.d.refunds, 'Till dashboard: bespoke payments in what was taken, with the customer', r.d);
const ev = db.prepare("SELECT text FROM tailoring_events WHERE order_id = (SELECT id FROM tailoring_orders WHERE ref = 'BSP-261223-TEST')").all();
ok(ev.length === 1 && /3,500/.test(ev[0].text), 'the customer’s order history shows the payment once', ev);
db.prepare("UPDATE tailoring_orders SET status = 'cancelled' WHERE ref = 'BSP-261223-TEST'").run();
r = await call('POST', '/pos/bespoke-pay', { uuid: uuid(), ref: 'BSP-261223-TEST', payments: [{ method: 'cash', amount: 100 }] }, cash);
ok(r.status === 409, 'a cancelled bespoke order takes no payment', r.d);

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
