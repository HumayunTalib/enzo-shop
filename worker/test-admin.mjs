/* Functional tests for the admin and order API. Runs against the LOCAL server only:
     npx wrangler dev --local --port 8799 --ip 127.0.0.1      (in worker/)
     node test-admin.mjs
   It creates test products, orders and staff in the local database. Never point it at the live shop. */
import fs from 'fs';
import { execSync } from 'child_process';

const ORIGIN = process.env.ADMIN_TEST_ORIGIN || 'http://127.0.0.1:8799';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Refusing to run against ' + ORIGIN); process.exit(1); }
const A = ORIGIN + '/secure-admin-portal';
const OWNER_PW = fs.readFileSync(new URL('./.dev.vars', import.meta.url), 'utf8').match(/ADMIN_PASSWORD\s*=\s*"?([^"\r\n]+)/)[1];
// the local server drops idle keep-alive connections while the database CLI runs; a reset socket never reached it, so retry once
const _fetch = globalThis.fetch;
globalThis.fetch = (u, o) => _fetch(u, o).catch(e => { if (e.cause && e.cause.code === 'ECONNRESET') return _fetch(u, o); throw e; });
const RUN = Date.now().toString(36).slice(-5).toUpperCase();   // SKUs and thaan numbers are stored in capitals
let pass = 0, failed = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 300) : '')); } };
const sql = q => JSON.parse(execSync(`npx wrangler d1 execute enzo-shop --local --json --command "${q.replace(/"/g, '\\"')}"`, { cwd: new URL('.', import.meta.url), stdio: ['ignore', 'pipe', 'ignore'], shell: true }).toString())[0].results;
const clearLimits = () => sql('DELETE FROM limits');
// these tests check stock and order handling, so reservations are allowed without an account here
// (the account rule itself is tested in test-accounts.mjs)
sql(`INSERT INTO settings (key, value) VALUES ('checkout', '{"require_account":false,"require_verified":false}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
process.on('exit', () => { try { sql("DELETE FROM settings WHERE key = 'checkout'"); } catch {} });

async function session(username, password) {
  const r = await fetch(A + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-enzo-admin': '1', origin: ORIGIN }, body: JSON.stringify({ username, password }) });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const call = async (method, path, body, extra = {}) => {
    const h = { 'x-enzo-admin': '1', origin: ORIGIN, cookie, ...extra };
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(A + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await res.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
    return { status: res.status, d, type: res.headers.get('content-type') || '' };
  };
  return { status: r.status, get: p => call('GET', '/api' + p), post: (p, b) => call('POST', '/api' + p, b ?? {}), put: (p, b) => call('PUT', '/api' + p, b), del: p => call('DELETE', '/api' + p), raw: call };
}
const order = (items, extra = {}) => fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Test ' + RUN, phone: '0300' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'), city: 'Lahore', method: 'delivery', items, ...extra }) }).then(async r => ({ status: r.status, d: await r.json() }));

console.log('\nAuthentication and request safety');
const bad = await session('', 'wrong-password-' + RUN);
ok(bad.status === 401, 'wrong owner password refused');
const anon = await fetch(A + '/api/dashboard');
ok(anon.status === 401, 'no session → 401');
const O = await session('', OWNER_PW);
ok(O.status === 200, 'owner signs in');
ok((await O.raw('POST', '/api/products/bulk', {}, { 'x-enzo-admin': '' })).status === 403, 'mutation without the admin header refused');
ok((await O.raw('POST', '/api/products/bulk', {}, { origin: 'https://evil.example' })).status === 403, 'cross-site mutation refused');
const page = await fetch(A + '/');
ok(/noindex/.test(page.headers.get('x-robots-tag') || '') && /script-src 'self'/.test(page.headers.get('content-security-policy') || ''), 'admin page is noindex with a strict CSP');
ok(!(await page.text()).match(/ADMIN_PASSWORD|GH_TOKEN|pass_hash/), 'no secrets in the admin page');
ok((await O.get('/products?x=1%27%20OR%201=1--')).status === 200 && (await O.get("/orders?q=' OR 1=1 --")).d.length === 0, 'search text is never run as SQL');

console.log('\nProducts');
clearLimits();
const pc = await O.post('/products', { title: 'Test Piece ' + RUN, code: 'TP-' + RUN, quality: 'Test category', colour: 'Ink', colour_hex: '#111111', price_pkr: 1000, cost_price: 600, stock: 1, status: 'active', visible: true });
ok(pc.status === 200 && pc.d.id, 'create product with opening stock', pc.d);
const pid = pc.d.id;
const mc = await O.post('/products', { title: 'Test Metre ' + RUN, code: 'TM-' + RUN, quality: 'Test category', colour: 'Navy', colour_hex: '#1E3585', price_pkr: 5000, price_per_m: 800, cost_per_m: 500, stock: 0, stock_m: 0, status: 'active', visible: true, grade: 'A' });
const mid = mc.d.id;
ok(mc.status === 200, 'create metre product');
ok((await O.post('/products', { title: 'Dup', code: 'TP-' + RUN, quality: 'x', colour: 'x', colour_hex: '#000000', price_pkr: 1 })).status === 409, 'duplicate SKU refused');
let up = await O.put('/products/' + pid, { title: 'Test Piece ' + RUN, code: 'TP-' + RUN, quality: 'Test category', colour: 'Ink', colour_hex: '#111111', price_pkr: 1200, cost_price: 600, status: 'active', visible: true, seo_title: 'SEO ' + RUN });
ok(up.status === 200, 'edit product price and SEO');
ok((await O.get('/audit?q=' + encodeURIComponent('Test Piece ' + RUN))).d.some(a => a.action === 'Changed price'), 'price change is in the audit log');
let exp = await (await fetch(ORIGIN + '/api/export')).json();
ok(exp.products.some(p => p.code === 'TP-' + RUN && p.price_pkr === 1200 && p.seo_title === 'SEO ' + RUN), 'storefront export has the new price and SEO title');
ok(!JSON.stringify(exp).includes('cost_price') && !JSON.stringify(exp).includes('"cost_per_m"'), 'storefront export never contains cost prices');
await O.post('/products/bulk', { ids: [pid], action: 'status', value: 'draft' });
exp = await (await fetch(ORIGIN + '/api/export')).json();
ok(!exp.products.some(p => p.code === 'TP-' + RUN), 'draft product leaves the storefront');
await O.post('/products/bulk', { ids: [pid], action: 'status', value: 'active' });
await O.post('/products/bulk', { ids: [pid, mid], action: 'price_pct', value: 10 });
const afterPct = (await O.get('/products/' + mid)).d;
ok(afterPct.price_per_m === 880 && afterPct.price_pkr === 5500, 'bulk +10% changes piece and metre prices', afterPct.price_per_m);
await O.post('/products/bulk', { ids: [pid, mid], action: 'price_pct', value: -9.0909 });

console.log('\nMetre inventory and thaans');
ok((await O.post('/thaans', { product_id: mid, code: 'T1-' + RUN, metres: 30, grade: 'A', cost_per_m: 500, location: 'Shop' })).status === 200, 'receive thaan 1 (30 m)');
ok((await O.post('/thaans', { product_id: mid, code: 'T2-' + RUN, metres: 20, grade: 'B', location: 'Godown' })).status === 200, 'receive thaan 2 (20 m, grade B)');
ok((await O.post('/thaans', { product_id: mid, code: 'T1-' + RUN, metres: 5 })).status === 409, 'duplicate thaan number refused');
let inv = (await O.get('/inventory/' + mid)).d;
ok(inv.product.stock_m === 50, 'product has 50 m', inv.product.stock_m);
clearLimits();
const o1 = await order([{ slug: inv.product.slug, unit: 'metre', qty: 35 }]);
ok(o1.status === 200, 'order 35 m', o1.d);
inv = (await O.get('/inventory/' + mid)).d;
const t1 = inv.thaans.find(t => t.code === 'T1-' + RUN), t2 = inv.thaans.find(t => t.code === 'T2-' + RUN);
ok(inv.product.stock_m === 15 && t1.metres_left === 0 && t2.metres_left === 15, 'sale takes the oldest thaan first (30 m + 5 m)', [inv.product.stock_m, t1.metres_left, t2.metres_left]);
ok((await O.post('/inventory/' + mid + '/move', { unit: 'metre', kind: 'damage', qty: 2, thaan_id: t2.id, note: 'Stain' })).status === 200, 'record 2 m damaged on thaan 2');
ok((await O.post('/inventory/' + mid + '/move', { unit: 'metre', kind: 'wastage', qty: 100, note: 'x' })).status === 409, 'stock cannot go below zero');
ok((await O.post('/inventory/' + mid + '/move', { unit: 'metre', kind: 'adjust', qty: -1 })).status === 400, 'adjustment without a reason refused');
ok((await O.post('/thaans/' + t2.id + '/transfer', { location: 'Shop' })).status === 200, 'move thaan to another location');
const ledger = sql(`SELECT p.stock_m AS s, (SELECT SUM(qty) FROM stock_moves WHERE product_id = ${mid} AND unit = 'metre') AS l, (SELECT SUM(metres_left) FROM thaans WHERE product_id = ${mid}) AS t FROM products p WHERE id = ${mid}`)[0];
ok(Math.abs(ledger.s - ledger.l) < 0.001 && Math.abs(ledger.s - ledger.t) < 0.001, 'stock = sum of the movement log = sum of thaans', ledger);

console.log('\nOrders: transitions, payments, refunds, cancellation');
const oid1 = sql(`SELECT id FROM orders WHERE ref = '${o1.d.ref}'`)[0].id;
ok((await O.post('/orders/' + oid1 + '/status', { status: 'delivered' })).status === 409, 'pending → delivered refused');
ok((await O.post('/orders/' + oid1 + '/status', { status: 'confirmed' })).status === 200, 'pending → confirmed');
ok((await O.post('/orders/' + oid1 + '/status', { status: 'pending' })).status === 409, 'confirmed → pending refused');
const total1 = o1.d.total;
ok((await O.post('/orders/' + oid1 + '/pay', { amount: total1 + 1, method: 'Raast' })).status === 400, 'payment above balance refused');
ok((await O.post('/orders/' + oid1 + '/pay', { amount: 1000, method: '' })).status === 400, 'payment without a method refused');
ok((await O.post('/orders/' + oid1 + '/pay', { amount: 1000, method: 'Raast', reference: 'R1' })).status === 200, 'part payment recorded');
ok((await O.post('/orders/' + oid1 + '/pay', { amount: total1 - 1000, method: 'Bank transfer', reference: 'B1' })).status === 200, 'balance paid');
let od = (await O.get('/orders/' + oid1)).d;
ok(od.paid_amount === total1 && od.payments.filter(p => p.kind === 'payment').length === 2, 'order paid in full, two payment records', od.paid_amount);
ok((await O.post('/orders/' + oid1 + '/refund', { amount: total1 + 1, note: 'too much' })).status === 400, 'refund above paid refused');
ok((await O.post('/orders/' + oid1 + '/refund', { amount: 500, note: '' })).status === 400, 'refund without a reason refused');
ok((await O.post('/orders/' + oid1 + '/refund', { amount: total1, note: 'Returned', restock: true, method: 'Bank transfer' })).status === 200, 'full refund with restock');
od = (await O.get('/orders/' + oid1)).d;
inv = (await O.get('/inventory/' + mid)).d;
ok(od.status === 'refunded' && inv.product.stock_m === 48, 'refunded order returns its 35 m (48 m after 2 m damage)', [od.status, inv.product.stock_m]);
ok(inv.thaans.find(t => t.code === 'T1-' + RUN).metres_left === 30, 'refund returns metres to the same thaan');
ok((await O.post('/orders/' + oid1 + '/cancel', {})).status === 409, 'cannot cancel a refunded order');

clearLimits();
const o2 = await order([{ slug: (await O.get('/products/' + pid)).d.slug, unit: 'piece', qty: 1 }]);
ok(o2.status === 200, 'order the last piece');
const oid2 = sql(`SELECT id FROM orders WHERE ref = '${o2.d.ref}'`)[0].id;
ok((await O.get('/products/' + pid)).d.stock === 0, 'piece stock now 0');
ok((await order([{ slug: (await O.get('/products/' + pid)).d.slug, unit: 'piece', qty: 1 }])).status === 409, 'sold-out piece cannot be ordered');
ok((await O.post('/orders/' + oid2 + '/cancel', { reason: 'Customer changed mind', restock: true })).status === 200, 'cancel order');
ok((await O.get('/products/' + pid)).d.stock === 1, 'cancel puts the piece back on sale');
ok((await O.post('/orders/' + oid2 + '/cancel', {})).status === 409, 'cannot cancel twice');
ok(sql(`SELECT COUNT(*) AS n FROM stock_moves WHERE order_id = ${oid2} AND kind = 'release'`)[0].n === 1, 'stock returned exactly once');

console.log('\nConcurrent orders for the last piece');
clearLimits();
const slug = (await O.get('/products/' + pid)).d.slug;
const race = await Promise.all(Array.from({ length: 6 }, () => order([{ slug, unit: 'piece', qty: 1 }])));
const won = race.filter(r => r.status === 200).length;
ok(won === 1 && race.every(r => r.status === 200 || r.status === 409), '6 buyers at once → exactly 1 order, others told it is gone', race.map(r => r.status));
ok((await O.get('/products/' + pid)).d.stock === 0, 'stock is 0, never negative');
clearLimits();
const mslug = (await O.get('/products/' + mid)).d.slug;
const race2 = await Promise.all(Array.from({ length: 4 }, () => order([{ slug: mslug, unit: 'metre', qty: 20 }])));
const mWon = race2.filter(r => r.status === 200).length;
const mLeft = (await O.get('/products/' + mid)).d.stock_m;
ok(mWon === 2 && mLeft === 8 && race2.every(r => r.status === 200 || r.status === 409), '4 buyers of 20 m from 48 m → 2 succeed, 8 m left', [race2.map(r => r.status), mLeft]);

console.log('\nNotifications, documents, exports');
const notes = (await O.get('/notifications')).d;
ok(notes.some(n => n.kind === 'order') && notes.some(n => n.kind === 'refund') && notes.some(n => n.kind === 'cancelled') && notes.some(n => n.kind === 'out_of_stock'), 'order, refund, cancel and out-of-stock notifications', [...new Set(notes.map(n => n.kind))]);
ok(notes.every(n => n.link.startsWith('#/')), 'every notification links to a record');
ok((await O.post('/notifications/read', { all: true })).status === 200 && (await O.get('/pulse')).d.unread === 0, 'mark all read');
const inv1 = await O.raw('GET', '/print/invoice/' + oid1), slip = await O.raw('GET', '/print/slip/' + oid1);
ok(inv1.status === 200 && String(inv1.d).includes(o1.d.ref) && String(inv1.d).includes('Balance due'), 'invoice prints');
ok(slip.status === 200 && !String(slip.d).includes('Balance due'), 'packing slip prints without prices');
for (const p of ['/orders.csv', '/payments.csv', '/customers?format=csv', '/inventory/moves?format=csv', '/audit?format=csv', '/analytics.csv?report=articles', '/analytics.csv?report=stock'])
  { const r = await O.get(p); ok(r.status === 200 && r.type.includes('text/csv'), 'CSV ' + p); }

console.log('\nDashboard figures match the database');
const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10), since = new Date(Date.now() - 1000 * 864e5).toISOString().slice(0, 10);
ok((await O.get('/dashboard?from=2000-01-01&to=' + today)).status === 400, 'ranges over three years refused');
const d = (await O.get('/dashboard?from=' + since + '&to=' + today)).d;
const db = sql("SELECT COUNT(*) AS orders, SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END) AS revenue, SUM(CASE WHEN status != 'cancelled' THEN subtotal ELSE 0 END) AS gross, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled FROM orders")[0];
const pays = sql("SELECT SUM(CASE WHEN kind = 'payment' THEN amount ELSE 0 END) AS paid, SUM(CASE WHEN kind = 'refund' THEN amount ELSE 0 END) AS refunds FROM payments")[0];
ok(d.current.orders === db.orders && d.current.revenue === db.revenue && d.current.gross === db.gross && d.current.cancelled === db.cancelled, 'orders, revenue, gross sales and cancellations', [d.current.orders, db.orders, d.current.revenue, db.revenue]);
ok(d.current.collected === (pays.paid || 0) && d.current.refunds === (pays.refunds || 0), 'collected and refunds', [d.current.collected, pays.paid]);
const fin = (await O.get('/finance?from=' + since + '&to=' + today)).d;
const due = sql("SELECT SUM(total - paid_amount + refunded) AS due FROM orders WHERE status NOT IN ('cancelled', 'refunded') AND total - paid_amount + refunded > 0")[0].due || 0;
ok(fin.summary.receivable === due, 'receivables', [fin.summary.receivable, due]);
ok(d.current.gross_profit !== null && d.current.profit_coverage > 0, 'gross profit shown where costs are known', [d.current.gross_profit, d.current.profit_coverage]);
const empty = (await O.get('/dashboard?from=2001-01-01&to=2001-01-02')).d;
ok(empty.current.revenue === 0 && empty.current.orders === 0 && empty.current.conversion === null, 'empty period shows zeros, not invented numbers');

console.log('\nRoles (checked on the server)');
const roles = ['store', 'inventory', 'orders', 'finance', 'content'], S = {};
const pw = 'Test-pass-' + RUN + '-x';
for (const r of roles) ok((await O.post('/users', { name: 'Test ' + r, username: `t${r}${RUN}`, role: r, password: pw })).status === 200, 'create ' + r + ' user');
ok((await O.post('/users', { name: 'Weak', username: 'weak' + RUN, role: 'orders', password: 'short' })).status === 400, 'short password refused');
ok(sql(`SELECT pass_hash FROM users WHERE username = 'torders${RUN}'`)[0].pass_hash.length === 64 && !sql(`SELECT pass_hash FROM users WHERE username = 'torders${RUN}'`)[0].pass_hash.includes(pw), 'password stored as a salted hash');
clearLimits();
for (const r of roles) { S[r] = await session(`t${r}${RUN}`, pw); ok(S[r].status === 200, r + ' signs in'); }
const expect = [
  ['orders', 'GET', '/orders', 200], ['orders', 'GET', '/finance', 403], ['orders', 'POST', `/orders/${oid1}/pay`, 403], ['orders', 'GET', '/products', 403], ['orders', 'GET', '/users', 403],
  ['inventory', 'GET', '/inventory', 200], ['inventory', 'GET', '/orders', 403], ['inventory', 'POST', `/inventory/${mid}/move`, 400], ['inventory', 'GET', '/finance', 403],
  ['finance', 'GET', '/finance', 200], ['finance', 'POST', '/expenses', 400], ['finance', 'GET', '/inventory', 403], ['finance', 'PUT', `/products/${pid}`, 403],
  ['content', 'GET', '/products', 200], ['content', 'GET', '/orders', 403], ['content', 'PUT', '/settings', 403, { bank: { iban: '' } }], ['content', 'GET', '/audit', 403],
  ['store', 'GET', '/audit', 200], ['store', 'GET', '/users', 403], ['store', 'GET', '/finance', 200]
];
for (const [r, m, p, want, b] of expect) { const res = await S[r].raw(m, '/api' + p, m === 'GET' ? undefined : (b || {})); ok(res.status === want, `${r}: ${m} ${p} → ${want}`, res.status); }
const fp = (await S.orders.get('/orders/' + oid1)).d;
ok(fp.items.every(i => !('unit_cost' in i)), 'order manager never receives cost prices');
const cs = (await S.content.get('/settings')).d;
ok(!('bank' in cs), 'content manager never receives bank details');
const ord = (await O.get('/users')).d.users.find(u => u.username === ('torders' + RUN).toLowerCase());
await O.put('/users/' + ord.id, { active: false });
ok((await S.orders.get('/orders')).status === 401, 'deactivated user is signed out at once');
clearLimits();
ok((await session('torders' + RUN, pw)).status === 401, 'deactivated user cannot sign in');

console.log('\nSign-in rate limit');
clearLimits();
for (let i = 0; i < 5; i++) await session('nobody' + RUN, 'wrong');
ok((await session('', OWNER_PW)).status === 429, 'sixth attempt in 15 minutes is blocked, even with the right password');
clearLimits();

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
