/* The one-time opening stock of 30 Dec 2026: right shades, right metres, saved once, logged, and cancellable.
     node --import ./test-loader.mjs test-opening.mjs */
import fs from 'node:fs';
import { db, env, worker, call } from './test-harness.mjs';
import { openingStockOnce } from './src/index.js';
let failed = 0; const ok = (c, n, x) => { if (!c) failed++; console.log((c ? '  ok   ' : '  FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x))); };
for (const f of ['schema.sql', 'migrate-v2.sql', 'migrate-v4-accounts.sql', 'migrate-v5-rewards.sql']) for (const st of fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n').split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) {
  if (/^PRAGMA/i.test(st)) continue; try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw e; } }
db.exec('DELETE FROM products');
db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('shop', ?)").run(JSON.stringify({ stock_unit: 'metre' }));
const add = (slug, m) => db.prepare("INSERT INTO products (slug, code, title, quality, colour, colour_hex, length_m, price_pkr, stock, stock_m, status, visible) VALUES (?, ?, ?, 'Q', 'C', '#111111', 4, 3969, 0, ?, 'active', 1)").run(slug, slug.toUpperCase(), slug, m);
const nine = ['ayrish-black', 'ayrish-navy', 'moses-teal', 'moses-navy', 'moses-black', 'moses-plum', 'moses-forest-green', 'moses-brown', 'moses-royal-blue'];
nine.forEach(s => add(s, s === 'moses-brown' ? 12.5 : 0)); add('f16-dark-slate', 0); add('f16-teal', 565.75);
const m = s => db.prepare('SELECT stock_m FROM products WHERE slug = ?').get(s).stock_m;
await openingStockOnce(env);
ok(nine.filter(s => s !== 'moses-brown').every(s => m(s) === 320), '320 m on each empty shade', nine.map(m));
ok(m('moses-brown') === 12.5 && m('f16-dark-slate') === 0 && m('f16-teal') === 565.75, 'shades with stock, and F16, untouched');
ok(db.prepare('SELECT COUNT(*) n FROM receipts').get().n === 8 && db.prepare("SELECT COUNT(*) n FROM audit WHERE action = 'Received fabric'").get().n === 1, 'eight receipts, one audit line');
db.exec("DELETE FROM settings WHERE key = 'opening_stock_20261230'");
const again = await import('./src/index.js?again'); await again.openingStockOnce(env);
ok(m('moses-teal') === 320, 'a second run adds nothing', m('moses-teal'));
const st = await (await worker.fetch(new Request('https://shop.enzolhr.com/api/stock'), env)).json();
ok(st.find(p => p.slug === 'moses-teal').status === 'available' && st.find(p => p.slug === 'moses-teal').max_m === 320, 'the shop sells it');
const { cookie } = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
const id = db.prepare("SELECT r.id FROM receipts r JOIN products p ON p.id = r.product_id WHERE p.slug = 'moses-teal'").get().id;
ok((await call('POST', `/receiving/${id}/cancel`, { reason: 'test' }, cookie)).status === 200 && m('moses-teal') === 0, 'can be cancelled in the admin');
console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
