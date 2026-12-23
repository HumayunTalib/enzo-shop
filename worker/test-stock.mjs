/* Stock, metres and home page slides through the real Worker with an in-memory database:
   metre and piece input rules, centimetre-exact maths, stock changes that end exactly at zero, a thaan saved in one go,
   the shop's metre rule, the price of metre orders, and the slides editor (defaults, save, order, off, remove).
     node --import ./test-loader.mjs test-stock.mjs */
import fs from 'node:fs';
import { call, db, env, worker } from './test-harness.mjs';
import { parseMetres, metresIn, piecesIn, onStep, quote } from './src/lib.js';
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };
const throws = (f) => { try { f(); return false; } catch { return true; } };

// the shop's real tables, as the live database has them
for (const f of ['schema.sql', 'migrate-v2.sql', 'migrate-v4-accounts.sql', 'migrate-v5-rewards.sql']) {
  const sql = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/--.*$/, '')).join('\n');
  for (const st of sql.split(/;\s*(?:\n|$)/).map(x => x.trim()).filter(Boolean)) {
    if (/^PRAGMA/i.test(st)) continue;
    try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) throw new Error(f + ': ' + e.message + '\n' + st.slice(0, 120)); }
  }
}

console.log('\nMetres as people type them');
ok(parseMetres('1') === 1 && parseMetres('4') === 4, '1 and 4');
ok(parseMetres('2.5') === 2.5 && parseMetres('3.78') === 3.78 && parseMetres('0.78') === 0.78, '2.5, 3.78, 0.78');
ok(parseMetres('.78') === 0.78 && parseMetres('.5') === 0.5 && parseMetres(' .78 ') === 0.78, '.78 and .5 read as 0.78 and 0.5');
ok(Number.isNaN(parseMetres('-1')) && Number.isNaN(parseMetres('abc')) && Number.isNaN(parseMetres('2,5')) && Number.isNaN(parseMetres('3.785')) && Number.isNaN(parseMetres('')), '-1, abc, 2,5, 3.785 and empty are refused');
ok(parseMetres('-2', true) === -2 && parseMetres('-.5', true) === -0.5, 'a minus is allowed only for a stock correction');
ok(throws(() => metresIn('0', 0, 100)) && throws(() => metresIn('abc', 0, 100)) && throws(() => metresIn('-1', 0, 100)), 'metresIn refuses 0, abc and -1');
ok((Math.round(parseMetres('0.78') * 100) + Math.round(parseMetres('1.22') * 100)) / 100 === 2, '0.78 + 1.22 = 2.00 m exactly');
ok(piecesIn('4', 1, 10) === 4 && throws(() => piecesIn('2.5', 1, 10)) && throws(() => piecesIn('abc', 1, 10)), 'pieces: 4 yes, 2.5 and abc no (never rounded)');
ok(onStep(2.5, 0.5) && !onStep(2.3, 0.5) && onStep(3.78, 0.01) && onStep(0.78, 0.01), 'half-metre and centimetre steps');

// a product sold by the metre and by the piece
db.exec(`INSERT INTO products (slug, code, title, quality, colour, colour_hex, price_pkr, price_per_m, stock, stock_m, status, visible) VALUES ('moses-teal', 'MOSES-TEAL', 'Moses Teal', 'PV Blend', 'Teal', '#1F6F6F', 3969, 999, 3, 0, 'active', 1)`);
const pid = db.prepare("SELECT id FROM products WHERE slug = 'moses-teal'").get().id;
const stockM = () => db.prepare('SELECT stock_m FROM products WHERE id = ?').get(pid).stock_m;

let r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
const owner = r.cookie;

console.log('\nStock changes that end exactly at zero (the old maths left -0.0000000000000004 and refused them)');
r = await call('POST', `/inventory/${pid}/move`, { kind: 'receive', unit: 'metre', qty: '3.3' }, owner);
ok(r.status === 200 && stockM() === 3.3, 'received 3.3 m', r.d);
r = await call('POST', `/inventory/${pid}/move`, { kind: 'damage', unit: 'metre', qty: '1.1', note: 'water mark' }, owner);
ok(r.status === 200, 'damaged 1.1 m', r.d);
r = await call('POST', `/inventory/${pid}/move`, { kind: 'wastage', unit: 'metre', qty: '2.2' }, owner);
ok(r.status === 200 && stockM() === 0, 'cutting wastage 2.2 m leaves exactly 0 m', { r: r.d, stock: stockM() });
r = await call('POST', `/inventory/${pid}/move`, { kind: 'receive', unit: 'metre', qty: '.78' }, owner);
ok(r.status === 200 && stockM() === 0.78, '.78 received as 0.78 m', { r: r.d, stock: stockM() });
r = await call('POST', `/inventory/${pid}/move`, { kind: 'receive', unit: 'metre', qty: '1.22' }, owner);
ok(r.status === 200 && stockM() === 2, '0.78 + 1.22 = 2 m in stock', stockM());
r = await call('POST', `/inventory/${pid}/move`, { kind: 'receive', unit: 'metre', qty: 'abc' }, owner);
ok(r.status === 400 && /metres/i.test(r.d.error), 'abc refused with a plain message', r.d);
r = await call('POST', `/inventory/${pid}/move`, { kind: 'receive', unit: 'metre', qty: '0' }, owner);
ok(r.status === 400, '0 refused', r.d);
r = await call('POST', `/inventory/${pid}/move`, { kind: 'receive', unit: 'piece', qty: '2.5' }, owner);
ok(r.status === 400 && /whole/i.test(r.d.error), '2.5 pieces refused, not rounded to 3', r.d);
r = await call('POST', `/inventory/${pid}/move`, { kind: 'adjust', unit: 'metre', qty: '-.5', note: 'count after Eid' }, owner);
ok(r.status === 200 && stockM() === 1.5, 'a correction of -.5 m', stockM());
r = await call('POST', `/inventory/${pid}/move`, { kind: 'adjust', unit: 'metre', qty: '-9', note: 'too much' }, owner);
ok(r.status === 409 && stockM() === 1.5, 'stock cannot go below zero, nothing changes', { r: r.d, s: stockM() });

console.log('\nA thaan is saved with its metres in one go');
r = await call('POST', '/thaans', { product_id: pid, code: 'T-1043', metres: '52.37', grade: 'A' }, owner);
ok(r.status === 200 && stockM() === 53.87, 'thaan T-1043, 52.37 m, added to stock', { r: r.d, s: stockM() });
const moves = db.prepare("SELECT COUNT(*) AS n FROM stock_moves WHERE thaan_id = (SELECT id FROM thaans WHERE code = 'T-1043')").get().n;
ok(moves === 1, 'its receipt is in the stock log', moves);
r = await call('POST', '/thaans', { product_id: pid, code: 'T-1043', metres: '10', grade: 'A' }, owner);
ok(r.status === 409 && stockM() === 53.87, 'the same thaan number twice: refused and stock unchanged', { r: r.d, s: stockM() });

console.log('\nMetre orders: the shop rule and the price');
const S0 = JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'shop'").get()?.value || '{}');
let q = await quote(env, { items: [{ slug: 'moses-teal', unit: 'metre', qty: '2.5' }] });
ok(q.lines.length === 1 && q.lines[0].qty === 2.5 && q.lines[0].line_total === Math.round(999 * 2.5), '2.5 m priced at 999 a metre', q.lines);
q = await quote(env, { items: [{ slug: 'moses-teal', unit: 'metre', qty: '2.3' }] }).catch(e => ({ err: e.message }));
ok((q.unavailable && q.unavailable.length === 1 && !q.lines.length) || q.err, '2.3 m refused while the shop cuts in half metres (not rounded to 2.5)', q);
db.prepare("INSERT INTO settings (key, value) VALUES ('shop', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ...S0, metre_step: 0.01, metre_min: 0.5 }));
q = await quote(env, { items: [{ slug: 'moses-teal', unit: 'metre', qty: '.78' }, { slug: 'moses-teal', unit: 'metre', qty: '1.22' }] });
ok(q.lines.length === 1 && q.lines[0].qty === 2 && q.lines[0].line_total === 1998, 'with centimetre cutting: .78 m + 1.22 m = 2 m, PKR 1,998', q.lines);
q = await quote(env, { items: [{ slug: 'moses-teal', unit: 'metre', qty: '3.78' }] });
ok(q.lines[0].qty === 3.78 && q.lines[0].line_total === Math.round(999 * 3.78), '3.78 m priced to the rupee', q.lines);
r = await worker.fetch(new Request('https://shop.enzolhr.com/api/stock'), env); const st = await r.json();
ok(st[0].m_step === 0.01 && st[0].m_min === 0.5 && st[0].max_m === 53.87, 'the shop page is told the rule and the metres left', st[0]);
db.prepare("INSERT INTO settings (key, value) VALUES ('shop', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(S0));
r = await call('PUT', '/settings', { metre_step: '0.01', metre_min: '.5' }, owner);
ok(r.status === 200, 'the owner can set centimetre cutting in Delivery & payment', r.d);
r = await call('PUT', '/settings', { metre_step: '0.3' }, owner);
ok(r.status === 400, 'a step that is not in the list is refused', r.d);
db.prepare("INSERT INTO settings (key, value) VALUES ('shop', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(S0));

console.log('\nHome page slides');
r = await call('GET', '/settings', undefined, owner);
let SL = r.d._slides;
ok(Array.isArray(SL) && SL.length === 3 && SL[0].id === 'hero' && SL[1].link === 'whatsapp' && SL.every(s => s.on), 'before saving: the three slides the shop shows today', SL);
let ex = await (await worker.fetch(new Request('https://shop.enzolhr.com/api/export'), env)).json();
ok(ex.settings.slides.length === 3 && ex.settings.slides[2].builtin === 'pv-suiting', 'the shop build gets the same three', ex.settings.slides);
const two = [SL[2], { ...SL[0], on: false }, SL[1]].map(s => { const o = { ...s }; delete o.image; delete o.image_m; return o; });
r = await call('PUT', '/settings', { slides: two }, owner);
ok(r.status === 200, 'reordered, first slide switched off, saved', r.d);
ex = await (await worker.fetch(new Request('https://shop.enzolhr.com/api/export'), env)).json();
ok(ex.settings.slides.map(s => s.id).join() === 'suiting,hero,washwear' && ex.settings.slides[1].on === false, 'the build sees the new order and the switched-off slide', ex.settings.slides.map(s => s.id));
r = await call('PUT', '/settings', { slides: [...two, { id: 'new1', on: true, tone: 'ivory', headline: 'Eid lots', button: 'See them', link: '/collections/all/', alt: 'Folded fabric' }] }, owner);
ok(r.status === 200, 'a new slide added', r.d);
db.prepare("INSERT INTO images (tag, big, small) VALUES ('slide-new1', x'00', x'00')").run();
r = await call('PUT', '/settings', { slides: two }, owner);
const left = db.prepare("SELECT COUNT(*) AS n FROM images WHERE tag LIKE 'slide-new1%'").get().n;
ok(r.status === 200 && left === 0, 'removing it deletes its photo too', left);
r = await call('PUT', '/settings', { slides: [{ id: 'x', headline: '', alt: 'a' }] }, owner);
ok(r.status === 400, 'a slide with no headline is refused', r.d);
r = await call('PUT', '/settings', { slides: [{ id: 'x', headline: 'Hi', button: 'Go', link: 'https://evil.example/', alt: 'a' }] }, owner);
ok(r.status === 400, 'a button link off the shop is refused', r.d);
r = await call('PUT', '/settings', { slides: [{ id: 'x', headline: 'Hi', alt: '' }] }, owner);
ok(r.status === 400, 'a slide with no photo description is refused', r.d);

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
