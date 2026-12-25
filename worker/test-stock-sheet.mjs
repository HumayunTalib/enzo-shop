/* Stock count screen: colours, A / B / defective, 4 m pieces and loose metres, through the real Worker.
     node --import ./test-loader.mjs test-stock-sheet.mjs */
import fs from 'node:fs';
import { call, db } from './test-harness.mjs';
for (const f of ['schema.sql', 'migrate-v2.sql']) {
  const sql = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const st of sql.split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) { if (/^PRAGMA/i.test(st)) continue; try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw e; } }
}
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };
db.exec("INSERT INTO products (id, slug, code, title, article, quality, colour, colour_hex, price_pkr, stock, stock_m, length_m) VALUES (1,'moses-navy','MOSES-002','Moses Navy','Moses','Moses','Navy','#1f2a5c',3969,0,0,4),(2,'moses-black','MOSES-003','Moses Black','Moses','Moses','Black','#111111',3969,0,0,4)");
db.exec(`INSERT INTO settings (key, value) VALUES ('shop', '{"stock_unit":"metre"}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
const owner = (await call('POST', '/login', { username: '', password: 'owner-test-password-123' })).cookie;
await call('POST', '/users', { username: 'cash', name: 'Cashier', role: 'cashier', password: 'cashier-pass-12345' }, owner);
const cashier = (await call('POST', '/login', { username: 'cash', password: 'cashier-pass-12345' })).cookie;

console.log('\nThe sheet');
let r = await call('GET', '/stock-sheet', undefined, owner);
ok(r.status === 200 && r.d.articles.length === 1 && r.d.articles[0].article === 'Moses' && r.d.articles[0].colours.length === 2, 'one fabric with its colours', r.d);
ok(JSON.stringify(r.d.articles[0].colours[0].A) === '{"cuts":0,"loose":0}', 'starts at zero');
r = await call('GET', '/stock-sheet', undefined, cashier); ok(r.status === 200, 'a cashier can count stock');

console.log('\nCounting');
r = await call('PUT', '/stock-sheet/1', { A: { cuts: '3', loose: '.78' }, B: { cuts: 1, loose: '2.5' }, D: { cuts: 0, loose: '3.78' } }, cashier);
ok(r.status === 200 && r.d.A.cuts === 0 && r.d.A.loose === 12.78 && r.d.B.loose === 6.5 && r.d.D.loose === 3.78 && r.d.metres_only, 'metres only: pieces sent by an old screen become metres; .78, 2.5 and 3.78 read exactly', r.d);
let p = db.prepare('SELECT stock, stock_m FROM products WHERE id = 1').get();
ok(p.stock === 0 && p.stock_m === 12.78, 'the shop and till get A quality only: 3 × 4 m + 0.78 m', p);
ok(db.prepare("SELECT qty FROM stock_moves WHERE product_id = 1 AND note = 'Stock count'").get().qty === 12.78, 'the change is in the stock log');
ok(db.prepare("SELECT COUNT(*) n FROM audit WHERE action = 'Counted stock'").get().n === 1, 'and the audit log');
r = await call('PUT', '/stock-sheet/1', { A: { cuts: '1.5', loose: 0 } }, owner); ok(r.status === 400, 'pieces are whole numbers', r.d);
r = await call('PUT', '/stock-sheet/1', { A: { cuts: 0, loose: '-2' } }, owner); ok(r.status === 400, 'no negative metres', r.d);
r = await call('PUT', '/stock-sheet/1', { A: { cuts: 0, loose: 'abc' } }, owner); ok(r.status === 400, 'no words for metres', r.d);

console.log('\nA sale takes loose fabric first, then pieces');
db.exec('UPDATE products SET stock_m = 8.5 WHERE id = 1');   // 4.28 m sold
r = await call('GET', '/stock-sheet', undefined, owner);
let c = r.d.articles[0].colours.find(x => x.id === 1);
ok(c.A.cuts === 0 && c.A.loose === 8.5, 'after selling 4.28 m: 8.5 m left', c.A);
ok(c.B.loose === 6.5 && c.D.loose === 3.78, 'B and defective unchanged by sales', [c.B, c.D]);

console.log('\nA new colour');
r = await call('POST', '/stock-sheet/colour', { base_id: 1, colour: 'Bottle green', hex: '#1d5c3a' }, owner);
ok(r.status === 200 && r.d.code === 'MOSES-004' && r.d.title === 'Moses Bottle green', 'added with the next code', r.d);
const n = db.prepare('SELECT status, price_pkr, stock_m FROM products WHERE id = ?').get(r.d.id);
ok(n.status === 'draft' && n.price_pkr === 3969 && n.stock_m === 0, 'hidden until it has a photo, same price, no stock', n);
r = await call('POST', '/stock-sheet/colour', { base_id: 1, colour: 'Bottle green' }, owner); ok(r.status === 409, 'the same colour twice is refused', r.d);
r = await call('POST', '/stock-sheet/colour', { base_id: 1, colour: 'Red' }, cashier); ok(r.status === 200, 'a cashier can add colours, as cashiers may add products', r.status);
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
