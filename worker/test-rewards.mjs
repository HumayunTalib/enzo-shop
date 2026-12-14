/* Tests for loyalty points, rewards and vouchers. LOCAL server only:
     worker/.dev.vars must contain ENZO_DEV=1, ENZO_DEV_HOST=local, FIREBASE_AUTH_EMULATOR=1,
     FIREBASE_JWKS_URL=http://127.0.0.1:8798/jwks (this script serves a test signing key there)
     npx wrangler dev --local --port 8799 --ip 127.0.0.1
     node test-accounts.mjs
   Signs RS256 tokens with its own key, the way Firebase does, so the server's signature,
   audience, issuer and expiry checks run for real. Never point it at the live shop. */
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import { execSync } from 'child_process';

const ORIGIN = 'http://127.0.0.1:8799', A = ORIGIN + '/secure-admin-portal', PID = 'enzo-shop-c4fee';
const vars = fs.readFileSync(new URL('./.dev.vars', import.meta.url), 'utf8');
const OWNER_PW = vars.match(/ADMIN_PASSWORD\s*=\s*"?([^"\r\n]+)/)[1];
if (!/FIREBASE_JWKS_URL=http:\/\/127\.0\.0\.1:8798\/jwks/.test(vars)) { console.error('Add FIREBASE_JWKS_URL=http://127.0.0.1:8798/jwks to .dev.vars and restart wrangler dev.'); process.exit(1); }
const _fetch = globalThis.fetch;
globalThis.fetch = (u, o) => _fetch(u, o).catch(e => { if (e.cause && e.cause.code === 'ECONNRESET') return _fetch(u, o); throw e; });
let pass = 0, failed = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 400) : '')); } };
const sql1 = q => JSON.parse(execSync(`npx wrangler d1 execute enzo-shop --local --json --command "${q.replace(/"/g, '\\"')}"`, { cwd: new URL('.', import.meta.url), stdio: ['ignore', 'pipe', 'ignore'], shell: true }).toString())[0].results;
// the wrangler command sometimes crashes on Windows while the dev server is busy; every query here is safe to repeat
const sql = q => { for (let n = 1; ; n++) try { return sql1(q); } catch (e) { if (n === 4) throw e; } };
sql('DELETE FROM limits');

/* ---------- a fake "Google" that signs tokens like Firebase ---------- */
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-kid-1';
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };
const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=3600' }); res.end(JSON.stringify({ keys: [jwk] })); }).listen(8798, '127.0.0.1');
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
function token(uid, o = {}) {
  const t = now(), h = { alg: 'RS256', kid: o.kid || KID, typ: 'JWT' };
  const p = { iss: 'https://securetoken.google.com/' + (o.pid || PID), aud: o.pid || PID, auth_time: o.auth_time ?? t - 5, user_id: uid, sub: uid, iat: o.iat ?? t - 5, exp: o.exp ?? t + 3600, email: o.email || uid + '@example.com', email_verified: o.verified ?? true, firebase: { sign_in_provider: 'password' } };
  const body = b64(h) + '.' + b64(p);
  return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), o.key || privateKey).toString('base64url');
}
const RUN = Date.now().toString(36);
const call = async (tok, method, path, body, extra = {}) => {
  const h = { ...extra }; if (tok) h.authorization = 'Bearer ' + tok; if (body !== undefined) h['content-type'] = 'application/json';
  const r = await fetch(ORIGIN + '/api/account' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
  return { status: r.status, d };
};
async function staff(username, password) {
  const r = await fetch(A + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-enzo-admin': '1', origin: ORIGIN }, body: JSON.stringify({ username, password }) });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const go = async (method, path, body) => { const h = { 'x-enzo-admin': '1', origin: ORIGIN, cookie }; if (body !== undefined) h['content-type'] = 'application/json'; const res = await fetch(A + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await res.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: res.status, d, type: res.headers.get('content-type') || '' }; };
  return { status: r.status, get: p => go('GET', '/api' + p), post: (p, b) => go('POST', '/api' + p, b ?? {}), put: (p, b) => go('PUT', '/api' + p, b), raw: go };
}
const full = unit => { const v = {}; JSON.parse(fs.readFileSync(new URL('../data/measurements.json', import.meta.url))).fields.forEach(f => { const mid = (f.min + f.max) / 2; v[f.id] = unit === 'cm' ? Math.round(mid * 2.54 * 10) / 10 : mid; }); return v; };


/* ======================================================================= */
const O = await staff('', OWNER_PW);
ok(O.status === 200, 'owner signs in');
const U1 = 'uid-r1-' + RUN, U2 = 'uid-r2-' + RUN, T1 = token(U1), T2 = token(U2);
await call(T1, 'POST', '/register', { name: 'Test Points ' + RUN, phone: '03001112233', city: 'Lahore' });
await call(T2, 'POST', '/register', { name: 'Test Other ' + RUN, phone: '03004445566', city: 'Lahore' });
const AID = sql(`SELECT id FROM accounts WHERE uid = '${U1}'`)[0].id;
const order = async (tok, code) => { const r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ name: 'Test ' + RUN, phone: '03001112233', city: 'Lahore', method: 'pickup', items: [{ slug: 'ayrish-navy', qty: 1 }], ...(code ? { code } : {}) }) }); return { status: r.status, d: await r.json() }; };
sql("UPDATE products SET stock = 20 WHERE slug = 'ayrish-navy'");
sql('DELETE FROM limits');

console.log('\nMembership settings');
ok((await O.put('/membership', { enabled: false, tiers: [], points_per_100_pkr: 2 })).status === 200, 'saved closed');
ok((await call(T1, 'GET', '/rewards')).d.enabled === false, 'closed membership: customer sees nothing to redeem');
ok((await O.put('/membership', { enabled: true, tiers: [{ name: 'Gold', benefits: 'Early access' }], points_per_100_pkr: 2 })).status === 200, 'opened with no tier requirement');

console.log('\nEarning on delivery');
let o1 = await order(T1);
ok(o1.status === 200, 'order placed', o1.d);
const oid = sql(`SELECT id, subtotal FROM orders WHERE ref = '${o1.d.ref}'`)[0];
await O.post('/orders/' + oid.id + '/status', { status: 'confirmed' });
await O.post('/orders/' + oid.id + '/status', { status: 'dispatched' });
ok(sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points === 0, 'no points before delivery');
ok((await O.post('/orders/' + oid.id + '/status', { status: 'delivered' })).status === 200, 'marked delivered');
const earned = Math.floor(oid.subtotal / 100 * 2);
ok(sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points === earned, `earned ${earned} points (2 per Rs 100)`);
ok(sql(`SELECT points_awarded FROM orders WHERE id = ${oid.id}`)[0].points_awarded === earned, 'order records points given');
ok((await O.post('/orders/' + oid.id + '/status', { status: 'delivered' })).status === 409 && sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points === earned, 'cannot be paid twice');

console.log('\nTier is chosen from the list');
ok((await O.post('/accounts/' + AID + '/points', { tier: 'platinum', reason: 'test' })).status === 400, 'unknown tier refused');
ok((await O.post('/accounts/' + AID + '/points', { tier: 'gold', reason: 'Loyal buyer' })).status === 200 && sql(`SELECT tier FROM accounts WHERE id = ${AID}`)[0].tier === 'gold', 'tier changed without touching points');
ok((await call(T1, 'GET', '/rewards')).d.tier.name === 'Gold', 'customer sees tier');
await O.post('/accounts/' + AID + '/points', { points: 200, reason: 'Test top-up' });
const pts0 = sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points;

console.log('\nRewards');
ok((await O.post('/rewards', { kind: 'enzo', name: 'Rs 100 off ENZO fabric', value_pkr: 100, cost_points: 100, valid_days: 90 })).status === 200, 'ENZO reward created');
ok((await O.post('/rewards', { kind: 'partner', name: 'Test scoop', cost_points: 50 })).status === 400, 'partner reward needs a brand');
ok((await O.post('/rewards', { kind: 'partner', partner: 'Test Partner', name: 'Test scoop', cost_points: 50, valid_days: 30 })).status === 200, 'partner reward created');
let R = (await O.get('/rewards')).d.rewards;
const enzoR = R.find(r => r.name === 'Rs 100 off ENZO fabric'), partR = R.find(r => r.name === 'Test scoop');
ok(partR.left === 0, 'partner reward starts with no codes');
let x = await call(T1, 'POST', '/rewards/redeem', { reward_id: partR.id });
ok(x.status === 409 && sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points === pts0, 'no partner codes: refused and no points taken', x.d);
ok((await O.post('/rewards/' + partR.id + '/codes', { codes: 'BR-111\nBR-222\nBR-222' })).d.added === 2, 'partner codes added once each');

console.log('\nRedeeming');
x = await call(T1, 'POST', '/rewards/redeem', { reward_id: partR.id });
ok(x.status === 200 && x.d.voucher.partner_code === 'BR-111', 'partner voucher gives the first code', x.d);
ok(sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points === pts0 - 50, '50 points taken');
x = await call(T1, 'POST', '/rewards/redeem', { reward_id: enzoR.id });
ok(x.status === 200 && /^EV-[A-Z2-9]{8}$/.test(x.d.voucher.code), 'ENZO voucher issued', x.d);
const EV = x.d.voucher.code;
ok(sql(`SELECT SUM(points) AS s FROM points_ledger WHERE account_id = ${AID}`)[0].s === sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points, 'ledger matches the balance');
x = await call(T2, 'POST', '/rewards/redeem', { reward_id: enzoR.id });
ok(x.status === 409, 'customer without enough points refused');
const many = await Promise.all([1, 2, 3, 4, 5].map(() => call(T1, 'POST', '/rewards/redeem', { reward_id: enzoR.id })));
ok(sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points >= 0, 'five redemptions at once never take points below zero', many.map(m => m.status));

console.log('\nUsing the voucher at checkout');
x = await order(T2, EV);
ok(x.status === 400 || x.status === 401, 'another customer cannot use it', x.d);
x = await order(null, EV);
ok(x.status === 401, 'guest cannot use it', x.d);
x = await order(T1, EV);
ok(x.status === 200 && x.d.discount === 100, 'owner uses it: Rs 100 off', x.d);
const ref2 = x.d.ref;
ok(sql(`SELECT status FROM vouchers WHERE code = '${EV}'`)[0].status === 'used', 'voucher marked used');
x = await order(T1, EV);
ok(x.status === 400, 'cannot be used twice', x.d);
const oid2 = sql(`SELECT id FROM orders WHERE ref = '${ref2}'`)[0].id;
ok((await O.post('/orders/' + oid2 + '/cancel', { reason: 'test' })).status === 200, 'order cancelled');
ok(sql(`SELECT status FROM vouchers WHERE code = '${EV}'`)[0].status === 'issued', 'cancelling the order gives the voucher back');
x = await order(T1, EV);
ok(x.status === 200 && x.d.discount === 100, 'voucher works again after the cancel', x.d);

console.log('\nAdmin cancels a voucher');
const vid = sql(`SELECT id, cost_points FROM vouchers WHERE account_id = ${AID} AND status = 'issued' AND kind = 'enzo' LIMIT 1`)[0];
if (vid) {
  const before = sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points;
  ok((await O.post('/vouchers/' + vid.id + '/cancel', { refund_points: true })).status === 200, 'cancelled');
  ok(sql(`SELECT points FROM accounts WHERE id = ${AID}`)[0].points === before + vid.cost_points, 'points returned');
} else ok(false, 'a spare ENZO voucher exists for the cancel test');
ok((await call(T1, 'GET', '/rewards')).d.vouchers.length >= 2, 'customer sees their vouchers');

/* clean up the test customers and rewards */
sql(`DELETE FROM partner_codes WHERE reward_id IN (SELECT id FROM rewards WHERE name IN ('Rs 100 off ENZO fabric', 'Test scoop'))`);
sql(`DELETE FROM vouchers WHERE account_id IN (SELECT id FROM accounts WHERE uid IN ('${U1}', '${U2}'))`);
sql(`DELETE FROM rewards WHERE name IN ('Rs 100 off ENZO fabric', 'Test scoop')`);
srv.close();
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
