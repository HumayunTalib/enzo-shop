/* Fabric receiving, issuance, suppliers, reset and profit & loss, through the real Worker.
     node --import ./test-loader.mjs test-receiving.mjs */
import fs from 'node:fs';
import { call, db, env } from './test-harness.mjs';
for (const f of ['schema.sql', 'migrate-v2.sql', 'migrate-v4-accounts.sql']) {
  const sql = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const st of sql.split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) { if (/^PRAGMA/i.test(st) || /users/.test(st)) continue; try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw e; } }
}
env.CHANGE_LIMIT = 10000;
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 700) : '')); } };
db.exec(`INSERT INTO products (id, slug, code, title, article, quality, colour, colour_hex, price_pkr, price_per_m, stock, stock_m, length_m) VALUES
 (1,'f16-navy','F16-001','F16 Navy','F16','F16','Navy','#1f2a5c',2700,675,0,40,4),(2,'f16-teal','F16-002','F16 Teal','F16','F16','Teal','#117777',2700,675,3,0,4),(3,'moses-black','MOSES-003','Moses Black','Moses','PV Blend','Black','#111111',4000,NULL,0,0,4)`);
db.exec("INSERT INTO thaans (product_id, code, metres_in, metres_left, cost_per_m) VALUES (1, 'OLD-1', 30, 30, 100)");
db.exec("INSERT INTO stock_moves (product_id, kind, unit, qty, note) VALUES (1, 'opening', 'metre', 40, 'old')");
db.exec(`INSERT INTO settings (key, value) VALUES ('shop', '{"stock_unit":"metre"}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
const M = id => db.prepare('SELECT stock_m FROM products WHERE id = ?').get(id).stock_m, one = (q, ...a) => db.prepare(q).get(...a);
const uuid = () => crypto.randomUUID();
const owner = (await call('POST', '/login', { username: '', password: 'owner-test-password-123' })).cookie;
await call('POST', '/users', { username: 'inv', name: 'Store', role: 'inventory', password: 'inventory-pass-1' }, owner);
const inv = (await call('POST', '/login', { username: 'inv', password: 'inventory-pass-1' })).cookie;
// the balance, the log since the start and the lots must always agree
const agree = label => { const st = JSON.parse(one("SELECT value FROM settings WHERE key = 'stock_start'").value).id; for (const id of [1, 2, 3]) { const l = one("SELECT ROUND(COALESCE(SUM(qty), 0), 2) q FROM stock_moves WHERE unit = 'metre' AND product_id = ? AND id > ?", id, st).q, t = one('SELECT ROUND(COALESCE(SUM(metres_left), 0), 2) q FROM thaans WHERE product_id = ?', id).q; ok(Math.abs(l - M(id)) < 0.001 && t <= M(id) + 0.001, `${label}: colour ${id} balance ${M(id)} m = its log`, [l, t]); } };

console.log('\nClean start');
let r = await call('POST', '/stock/reset', { confirm: 'RESET' }, inv); ok(r.status === 403, 'only the owner can reset', r.d);
r = await call('POST', '/stock/reset', { confirm: 'yes' }, owner); ok(r.status === 400 && M(1) === 40, 'needs the word RESET', r.d);
r = await call('POST', '/stock/reset', { confirm: 'reset' }, owner);
ok(r.status === 200 && M(1) === 0 && one('SELECT stock FROM products WHERE id = 2').stock === 0 && one('SELECT SUM(metres_left) s FROM thaans').s === 0, 'every balance is zero', r.d);
ok(one("SELECT SUM(qty) q FROM stock_moves WHERE reason = 'reset' AND unit = 'metre'").q === -40 && one("SELECT COUNT(*) n FROM stock_moves WHERE kind = 'opening'").n === 1, 'logged, and the old log is kept');
ok(/F16-001 40 m/.test(one("SELECT detail FROM audit WHERE action = 'Reset all stock to zero'").detail), 'the audit log keeps the old balances');
ok(one('SELECT COUNT(*) n FROM products').n === 3, 'no fabric deleted');

console.log('\nReceiving');
const day = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10), b1 = uuid();
const dy = { batch: b1, type: 'dyeing', supplier_name: 'Allah Hu Akbar  Dyeing', cost_per_m: '85.50', fabric_cost_per_m: '290', received_on: day, ref: 'GP-12', lines: [{ product_id: 1, metres: '100' }, { product_id: 2, metres: '50.5' }] };
r = await call('POST', '/receiving', dy, owner);
ok(r.status === 200 && M(1) === 100 && M(2) === 50.5 && r.d.total === 12867.75, 'two colours from a dyeing unit; total = metres × dyeing cost', r.d);
r = await call('POST', '/receiving', dy, owner); ok(r.status === 200 && r.d.repeat && M(1) === 100, 'the same entry sent twice is saved once', r.d);
r = await call('POST', '/receiving', { batch: uuid(), type: 'vendor', supplier_name: 'Karim Fabrics', cost_per_m: '475', received_on: day, lines: [{ product_id: 1, metres: '20' }] }, owner);
ok(r.status === 200 && M(1) === 120, 'the same colour from a vendor');
const sup = (await call('GET', '/suppliers', undefined, owner)).d.suppliers, D = sup.find(s => s.type === 'dyeing'), V = sup.find(s => s.type === 'vendor');
ok(D.name === 'Allah Hu Akbar Dyeing' && D.metres === 150.5 && D.cost === 12867.75 && V.metres === 20 && V.cost === 9500, 'each source has its own metres and cost', sup);
for (const [n, x] of [['no metres', { lines: [] }], ['negative metres', { lines: [{ product_id: 1, metres: '-5' }] }], ['words for metres', { lines: [{ product_id: 1, metres: 'abc' }] }], ['a future date', { received_on: '2099-01-01' }], ['no source', { type: '' }], ['a dyeing unit chosen as a vendor', { type: 'vendor', supplier_id: D.id, supplier_name: '' }], ['a colour twice', { lines: [{ product_id: 1, metres: 1 }, { product_id: 1, metres: 2 }] }], ['a bad cost', { cost_per_m: '-4' }]])
  { r = await call('POST', '/receiving', { ...dy, batch: uuid(), ...x }, owner); ok(r.status === 400 && M(1) === 120, 'refused: ' + n, r.d); }
r = await call('POST', '/products', { title: 'X', code: 'X', quality: 'X', colour: 'X', colour_hex: '#111111', price_pkr: 1, stock_m: 5 }, owner); ok(r.status === 400, 'a new fabric cannot bring stock in by the side door', r.d);
r = await call('POST', '/thaans', { product_id: 1, code: 'T-9', metres: 5 }, owner); ok(r.status === 410 && M(1) === 120, 'the old thaan entry is closed');
r = await call('PUT', '/stock-sheet/1', { A: { loose: 9 } }, owner); ok(r.status === 404 && M(1) === 120, 'the old overwrite screen is gone');
agree('after receiving');

console.log('\nSales take the oldest lot and carry its cost');
await call('POST', '/pos/shift/open', { float: 0 }, owner); await call('POST', '/pos/shift', { action: 'open', cash: 0, float: 0 }, owner);
if (!one("SELECT 1 x FROM pos_shifts WHERE open = 1")) { const c = db.prepare("SELECT name FROM pragma_table_info('pos_shifts')").all().map(x => x.name); db.exec(`INSERT INTO pos_shifts (${c.includes('opened_by') ? 'opened_by, ' : ''}open) VALUES (${c.includes('opened_by') ? "'t', " : ''}1)`); }
const sell = (id, m, amount) => call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: id, metres: String(m) }], payments: [{ method: 'cash', amount }] }, owner);
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: 1, metres: '60' }, { product_id: 1, metres: '50' }], payments: [{ method: 'cash', amount: 74250 }] }, owner); const S1 = r.d;
if (r.status !== 200) ok(false, 'till sale of 110 m', r.d); else ok(M(1) === 10, '110 m sold: 100 m dyed lot + 10 m vendor lot');
let p = (await call('GET', '/pnl', undefined, owner)).d;
ok(p.revenue === 74250 && p.cost === 100 * 375.5 + 10 * 475 && p.gross === 74250 - 42300, 'cost of sale = (85.50 + 290) × 100 + 475 × 10', [p.revenue, p.cost]);
ok(p.received.vendor_cost === 9500 && p.received.dyeing_cost === 12867.75 && p.received.greige_value === 43645, 'greige is shown apart and is not in purchases', p.received);
let pd = (await call('GET', '/pnl?supplier=' + D.id, undefined, owner)).d, pv = (await call('GET', '/pnl?type=vendor', undefined, owner)).d;
ok(pd.revenue === 67500 && pd.cost === 37550 && pv.revenue === 6750 && pv.cost === 4750 && pd.expenses === null, 'revenue and cost split by supplier', [pd.revenue, pd.cost, pv.revenue, pv.cost]);
ok((await call('GET', '/pnl?product=2', undefined, owner)).d.revenue === 0 && (await call('GET', '/pnl?article=F16', undefined, owner)).d.revenue === 74250 && (await call('GET', '/pnl?from=2024-01-01&to=2024-02-01', undefined, owner)).d.revenue === 0, 'filters by colour, article and date');
agree('after a sale');
r = await sell(1, 4, 2700); const S2 = r.d; r = await call('POST', '/pos/refund', { ref: S2.ref, items: [S2.lines[0].id], method: 'cash', reason: 'returned' }, owner);
p = (await call('GET', '/pnl', undefined, owner)).d; ok(r.status === 200 && M(1) === 10 && p.revenue === 74250 && p.cost === 42300, 'a refunded, restocked sale leaves profit unchanged', [r.d.error, p.revenue, p.cost]);

console.log('\nIssuing, returns, corrections');
r = await call('POST', '/issue', { product_id: 2, reason: 'sample', metres: '0.5' }, inv); ok(r.status === 200 && M(2) === 50, 'half a metre as a sample', r.d);
r = await call('POST', '/issue', { product_id: 2, reason: 'other', metres: '1' }, inv); ok(r.status === 400, '“Other” needs a note');
r = await call('POST', '/issue', { product_id: 2, reason: 'damage', metres: '500' }, inv); ok(r.status === 409 && M(2) === 50, 'never below zero', r.d);
const rv = one('SELECT id FROM receipts WHERE supplier_id = ?', V.id).id;
r = await call('POST', '/issue', { product_id: 1, reason: 'supplier_return', metres: '11', receipt_id: rv }, inv); ok(r.status === 409, 'cannot return more than is left of that delivery', r.d);
r = await call('POST', '/issue', { product_id: 1, reason: 'supplier_return', metres: '5', receipt_id: rv }, inv); ok(r.status === 200 && M(1) === 5, 'return 5 m to the vendor', r.d);
r = await call('POST', '/stock/2/correct', { counted: '48', was: 50, note: '' }, inv); ok(r.status === 400, 'a correction needs a reason');
r = await call('POST', '/stock/2/correct', { counted: '48', was: 51, note: 'recount' }, inv); ok(r.status === 409, 'refused when the balance moved meanwhile');
r = await call('POST', '/stock/2/correct', { counted: '48', was: 50, note: 'short roll' }, inv); ok(r.status === 200 && M(2) === 48 && one("SELECT qty FROM stock_moves WHERE reason = 'count'").qty === -2, 'saved as a −2 m correction, not an overwrite');
r = await call('POST', '/stock/2/correct', { counted: '49.5', was: 48, note: 'found some' }, inv); ok(r.status === 200 && M(2) === 49.5, 'and upwards');
p = (await call('GET', '/pnl', undefined, owner)).d; ok(p.losses === Math.round(0.5 * 375.5 + 2 * 375.5 - 1.5 * 376) && p.cost === 42300, 'samples and corrections are losses at cost; the vendor return is not', [p.losses, p.loss_lines]);
agree('after issuing');

console.log('\nCosts, cancelled entries, expenses');
r = await call('POST', '/receiving', { batch: uuid(), type: 'dyeing', supplier_id: D.id, received_on: day, lines: [{ product_id: 3, metres: '10' }] }, owner);
let last = one('SELECT * FROM receipts ORDER BY id DESC LIMIT 1'); r = await sell(3, 4, 4000); ok(r.status === 200, 'fabric with no bill yet can be sold', r.d);
p = (await call('GET', '/pnl', undefined, owner)).d; ok(p.uncosted_m === 4, 'and the report says 4 m has no cost', p.uncosted_m);
r = await call('PUT', '/receiving/' + last.id, { cost_per_m: '100', fabric_cost_per_m: '300', ref: 'bill 7' }, owner); p = (await call('GET', '/pnl?article=Moses', undefined, owner)).d;
ok(r.status === 200 && p.uncosted_m === 0 && p.cost === 1600 && p.gross === 2400, 'the bill added later corrects the profit', [p.cost, p.gross]);
r = await call('POST', `/receiving/${last.id}/cancel`, { reason: 'mistake' }, inv); ok(r.status === 409 && M(3) === 6, 'an entry already sold from cannot be cancelled');
await call('POST', '/receiving', { batch: uuid(), type: 'vendor', supplier_id: V.id, cost_per_m: 500, received_on: day, lines: [{ product_id: 3, metres: '30' }] }, owner); last = one('SELECT * FROM receipts ORDER BY id DESC LIMIT 1');
r = await call('POST', `/receiving/${last.id}/cancel`, { reason: 'entered twice' }, inv); const vv = (await call('GET', '/suppliers', undefined, owner)).d.suppliers.find(s => s.id === V.id);
ok(r.status === 200 && M(3) === 6 && vv.metres === 20 && vv.cost === 9500, 'a wrong entry is cancelled everywhere but stays on record', vv);
await call('POST', '/expenses', { day, category: 'Rent', amount: 1000 }, owner); await call('POST', '/expenses', { day, category: 'Dyeing bill', amount: 12868 }, owner);
p = (await call('GET', '/pnl', undefined, owner)).d; ok(p.expenses_total === 1000 && p.bills.length === 1 && p.net === p.gross - p.losses - 1000 + p.delivery + p.tailoring, 'a dyeing bill in Expenses is not counted a second time', [p.expenses_total, p.bills, p.net]);

console.log('\nBespoke fabric');
db.exec("INSERT INTO accounts (id, uid, name, email) VALUES (1, 'u1', 'Ali', 'a@example.com')");
db.exec(`INSERT INTO tailoring_orders (ref, account_id, request_key, product_id, fabric, suits, package, package_price, tailoring_total, fabric_total, total, measurements, customer) VALUES ('BSP-261226-TEST', 1, 'k', 2, '{}', 1, 'standard', 2500, 2500, 2700, 5200, '{}', '{}')`);
const T = one("SELECT id FROM tailoring_orders WHERE ref = 'BSP-261226-TEST'").id, hq = fs.readFileSync(new URL('./src/hq.js', import.meta.url), 'utf8'), path = (hq.match(/route\.match\(\/\^\\\/(bespoke[a-z-]*)/) || [])[1];
const before = M(2), lots = () => one('SELECT SUM(metres_left) s FROM thaans WHERE product_id = 2').s, l0 = lots();
r = await call('POST', `/bespoke/BSP-261226-TEST/status`, { status: 'allocated' }, owner); if (r.status === 404) r = await call('POST', `/bespoke/${T}/status`, { status: 'allocated' }, owner);
ok(r.status === 200 && M(2) === before - 4 && Math.abs(lots() - (l0 - 4)) < 0.001, 'a bespoke suit takes 4 m off the lot too', [r.status, r.d, path, M(2), lots()]);
p = (await call('GET', '/pnl?product=2', undefined, owner)).d; ok(p.revenue === 2700 && p.cost === 1502, 'and its fabric shows in the profit', [p.revenue, p.cost]);
r = await call('POST', `/bespoke/BSP-261226-TEST/cancel`, { reason: 'changed mind' }, owner); if (r.status === 404) r = await call('POST', `/bespoke/${T}/cancel`, { reason: 'changed mind' }, owner);
ok(r.status === 200 && M(2) === before && Math.abs(lots() - l0) < 0.001, 'cancelled before cutting: back on the same lot', [r.d, M(2), lots()]);
db.exec(`INSERT INTO tailoring_orders (ref, account_id, request_key, product_id, fabric, suits, package, package_price, tailoring_total, fabric_total, total, measurements, customer, fabric_allocated) VALUES ('BSP-261226-OLD1', 1, 'k2', 3, '{}', 1, 'designer', 3200, 3200, 3569, 6769, '{}', '{}', 1)`);
const p0 = (await call('GET', '/pnl', undefined, owner)).d;
db.exec("INSERT INTO stock_moves (product_id, kind, unit, qty, tailoring_id) SELECT 3, 'sale', 'piece', -1, id FROM tailoring_orders WHERE ref = 'BSP-261226-OLD1'");
p = (await call('GET', '/pnl', undefined, owner)).d; ok(p.tailoring - p0.tailoring === 3200 && p.revenue - p0.revenue === 3569 && Math.round((p.metres - p0.metres) * 100) === 400, 'an older bespoke order issued as a piece counts its fabric as well as its tailoring', [p0.revenue, p.revenue, p.metres]);
console.log('\nB quality and defective');
const off = (id, g) => (one('SELECT metres FROM stock_off WHERE product_id = ? AND grade = ?', id, g) || { metres: 0 }).metres, offLog = (id, g) => one('SELECT ROUND(COALESCE(SUM(qty), 0), 2) q FROM stock_off_moves WHERE product_id = ? AND grade = ?', id, g).q;
db.exec(`INSERT INTO products (id, slug, code, title, article, quality, colour, colour_hex, price_pkr, price_per_m, length_m) VALUES (4,'f16-a','F16-003','F16 Sky','F16','F16','Sky','#6D93CD',2700,675,4),(5,'f16-b','F16-004','F16 Cream','F16','F16','Cream','#F6EFD7',2700,675,4)`);
r = await call('POST', '/receiving', { batch: uuid(), type: 'dyeing', supplier_id: D.id, cost_per_m: '100', fabric_cost_per_m: '300', received_on: day, lines: [{ product_id: 4, metres: '620.5', metres_b: '4', metres_d: '2.75' }, { product_id: 5, metres: '0', metres_b: '60', metres_d: '16.1' }] }, owner);
ok(r.status === 200 && r.d.metres === 703.35 && r.d.total === 70335, 'a delivery with A, B and defective; the bill covers every metre', r.d);
ok(M(4) === 620.5 && off(4, 'B') === 4 && off(4, 'D') === 2.75 && M(5) === 0 && off(5, 'B') === 60 && off(5, 'D') === 16.1, 'each quality on its own balance, also with no A quality at all');
r = await call('POST', '/pos/sale', { order_uuid: uuid(), lines: [{ product_id: 5, metres: '4' }], payments: [{ method: 'cash', amount: 2700 }] }, owner); ok(r.status !== 200 && off(5, 'B') === 60, 'the till cannot sell B or defective', r.status);
r = await call('POST', '/issue', { product_id: 5, grade: 'D', reason: 'damage', metres: '20' }, inv); ok(r.status === 409, 'defective never below zero', r.d);
const l1 = (await call('GET', '/pnl', undefined, owner)).d.losses; r = await call('POST', '/issue', { product_id: 5, grade: 'D', reason: 'damage', metres: '6.1' }, inv);
ok(r.status === 200 && off(5, 'D') === 10 && (await call('GET', '/pnl', undefined, owner)).d.losses - l1 === 2440, 'defective thrown away is a loss at cost', r.d);
r = await call('POST', '/stock/4/quality', { from: 'A', to: 'D', metres: '10.5', note: 'stain' }, inv); ok(r.status === 200 && M(4) === 610 && off(4, 'D') === 13.25 && (await call('GET', '/pnl', undefined, owner)).d.losses - l1 === 2440, 'A found defective moves across and is not a loss by itself', r.d);
r = await call('POST', '/stock/4/quality', { from: 'B', to: 'A', metres: '99' }, inv); ok(r.status === 409 && off(4, 'B') === 4 && M(4) === 610, 'cannot move more than there is', r.d);
r = await call('POST', '/stock/4/quality', { from: 'B', to: 'A', metres: '4' }, inv); ok(r.status === 200 && off(4, 'B') === 0 && M(4) === 614, 'B back to A');
r = await call('POST', '/stock/5/correct', { grade: 'B', counted: '58', was: 60, note: 'measured' }, inv); ok(r.status === 200 && off(5, 'B') === 58 && M(5) === 0, 'B corrected on its own');
const r5 = one('SELECT id FROM receipts WHERE product_id = 5').id;
r = await call('POST', '/issue', { product_id: 5, grade: 'B', reason: 'supplier_return', receipt_id: r5, metres: '8' }, inv); ok(r.status === 200 && off(5, 'B') === 50, 'B returned to the dyeing unit', r.d);
r = await call('POST', `/receiving/${r5}/cancel`, { reason: 'wrong' }, inv); ok(r.status === 409 && off(5, 'B') === 50, 'a used delivery cannot be cancelled', r.d);
await call('POST', '/receiving', { batch: uuid(), type: 'dyeing', supplier_id: D.id, received_on: day, lines: [{ product_id: 5, metres: '3', metres_b: '2' }] }, owner); r = await call('POST', `/receiving/${one('SELECT MAX(id) i FROM receipts').i}/cancel`, { reason: 'twice' }, inv);
ok(r.status === 200 && M(5) === 0 && off(5, 'B') === 50, 'cancelling an entry takes back every quality', [r.d, M(5), off(5, 'B')]);
ok([4, 5].every(i => ['B', 'D'].every(g => Math.abs(off(i, g) - offLog(i, g)) < 0.001)), 'B and defective balances = their log');
r = await call('GET', '/stock/5', undefined, owner); ok(r.d.product.b === 50 && r.d.moves.some(v => v.grade === 'D'), 'the colour page shows all three');
agree('at the end');

console.log('\nReports and who sees what');
const rep = (await call('GET', '/stock/report', undefined, owner)).d; ok(rep.rows.every(x => Math.abs(x.closing - x.now) < 0.001), 'closing balance today = stock now', rep.rows);
const st = (await call('GET', '/stock', undefined, owner)).d; ok(st.articles.flatMap(a => a.colours).every(c => c.off === 0), 'no difference between log and balance', st.articles);
for (const [n, u] of [['stock', '/stock/report?format=csv'], ['receiving', '/receiving?format=csv'], ['issues', '/issue?format=csv'], ['profit', '/pnl?format=csv'], ['colour log', '/stock/1?format=csv'], ['supplier', `/suppliers/${D.id}?format=csv`]]) { r = await call('GET', u, undefined, owner); ok(r.status === 200 && typeof r.d === 'string', 'CSV: ' + n, r.d); }
await call('POST', '/users', { username: 'kash', name: 'Kash', role: 'cashier', password: 'cashier-pass-1' }, owner); 
db.exec('PRAGMA user_version'); const kk = await call('POST', '/login', { username: 'kash', password: 'cashier-pass-1' });
if (kk.cookie) { const a = JSON.stringify([(await call('GET', '/stock', undefined, kk.cookie)).d, (await call('GET', '/receiving', undefined, kk.cookie)).d, (await call('GET', '/suppliers', undefined, kk.cookie)).d, (await call('GET', `/suppliers/${D.id}`, undefined, kk.cookie)).d, (await call('GET', '/stock/1', undefined, kk.cookie)).d]); ok(!/"(cost_per_m|fabric_cost_per_m|avg_cost|off_value|value|total|cost|vendor_cost|dyeing_cost|greige_value)":/.test(a), 'a Cashier never receives cost figures', a.match(/"[a-z_]*(cost|value|total)[a-z_]*":[^,]*/g)); ok((await call('GET', '/pnl', undefined, kk.cookie)).status === 403, 'nor the profit report'); }
else ok(false, 'cashier login', kk);
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
