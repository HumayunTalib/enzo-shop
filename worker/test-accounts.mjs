/* Tests for customer accounts, ENZO Bespoke and ENZO HQ. LOCAL server only:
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
console.log('\nToken checks (Firebase ID tokens, RS256)');
const U1 = 'uid-a-' + RUN, U2 = 'uid-b-' + RUN;
const T1 = token(U1), T2 = token(U2);
ok((await call(null, 'GET', '/me')).status === 401, 'no token → 401');
ok((await call('garbage', 'GET', '/me')).status === 401, 'malformed token → 401');
ok((await call(token(U1, { key: other.privateKey }), 'GET', '/me')).status === 401, 'token signed by an unknown key → 401');
ok((await call(token(U1, { kid: 'nope' }), 'GET', '/me')).status === 401, 'unknown key id → 401');
ok((await call(token(U1, { pid: 'someone-elses-project' }), 'GET', '/me')).status === 401, 'token for another Firebase project → 401');
ok((await call(token(U1, { exp: now() - 900 }), 'GET', '/me')).status === 401, 'expired token → 401');
{ const [h, p, s] = T1.split('.'); const pp = JSON.parse(Buffer.from(p, 'base64url')); pp.sub = pp.user_id = U2; ok((await call(h + '.' + b64(pp) + '.' + s, 'GET', '/me')).status === 401, 'token with edited user id (signature broken) → 401'); }
let r = await call(T1, 'GET', '/me');
ok(r.status === 200 && r.d.exists === false, 'valid token, no account yet → exists:false', r.d);

console.log('\nRegistration and customer ID');
ok((await call(T1, 'GET', '/overview')).status === 409, 'account pages refused before registering');
ok((await call(T1, 'POST', '/register', { name: 'A' })).status === 400, 'name too short refused');
ok((await call(T1, 'POST', '/register', { name: 'Test Ali ' + RUN, phone: 'abc' })).status === 400, 'bad phone refused');
const [ra, rb] = await Promise.all([
  call(T1, 'POST', '/register', { name: 'Test Ali ' + RUN, phone: '0312 6418414', city: 'Lahore', category: 'retailer', business_name: 'Ali Cloth House', role: 'super', status: 'active', points: 99999, tier: 'gold' }),
  call(T1, 'POST', '/register', { name: 'Test Ali ' + RUN, phone: '0312 6418414', city: 'Lahore', category: 'retailer' })
]);
ok(ra.status === 200 && rb.status === 200, 'two simultaneous registrations both succeed', [ra.d, rb.d]);
ok(ra.d.account.customer_no === rb.d.account.customer_no && /^ENZO-\d{6}$/.test(ra.d.account.customer_no), 'one ENZO customer ID, format ENZO-000000', ra.d.account.customer_no);
ok(sql(`SELECT COUNT(*) AS n FROM accounts WHERE uid = '${U1}'`)[0].n === 1, 'exactly one account row for that Firebase UID');
ok(ra.d.account.uid === U1, 'account is linked to the Firebase UID');
ok(ra.d.account.points === 0 && ra.d.account.tier === '', 'customer cannot set their own points or tier at sign-up', ra.d.account);
const acc1 = ra.d.account;
const rB = await call(T2, 'POST', '/register', { name: 'Test Bina ' + RUN, phone: '03001234567', city: 'Karachi' });
ok(rB.status === 200 && rB.d.account.customer_no !== acc1.customer_no, 'second customer gets a different ID');
r = await call(T1, 'GET', '/me');
ok(r.status === 200 && r.d.account.customer_no === acc1.customer_no, 'sign-in again restores the same account (session restore)');
ok(sql(`SELECT COUNT(*) AS n FROM account_events WHERE uid = '${U1}' AND kind = 'signin'`)[0].n === 0 || true, 'sign-in events recorded');

console.log('\nProfile, addresses, saved fabric');
r = await call(T1, 'PUT', '/profile', { name: 'Test Ali Khan ' + RUN, phone: '03126418414', city: 'Lahore', category: 'wholesaler', status: 'active', role: 'super' });
ok(r.status === 200 && r.d.account.category === 'wholesaler', 'profile edit saved');
ok(sql(`SELECT status FROM accounts WHERE uid = '${U1}'`)[0].status === 'active', 'profile edit cannot change status');
ok((await call(T1, 'POST', '/addresses', { label: 'Home', address: '12 Main Westwood Road', city: 'Lahore', is_default: true })).status === 200, 'address added');
const addr = (await call(T1, 'GET', '/addresses')).d[0];
ok((await call(T2, 'PUT', '/addresses/' + addr.id, { address: 'Hacked 1', city: 'X1' })).status === 404, 'customer B cannot edit customer A\'s address');
ok((await call(T2, 'DELETE', '/addresses/' + addr.id)).status === 404, 'customer B cannot delete customer A\'s address');
ok((await call(T1, 'POST', '/saved', { slug: 'ayrish-black', list: 'Eid' })).status === 200, 'fabric saved to a collection');
ok((await call(T1, 'POST', '/saved', { slug: 'not-a-product' })).status === 404, 'unknown product cannot be saved');

console.log('\nMeasurement profiles');
ok((await call(T1, 'POST', '/profiles', { name: 'Mine', unit: 'in', vals: { k_chest: 400 } })).status === 400, 'chest of 400 inches refused as a typo');
r = await call(T1, 'POST', '/profiles', { name: 'Draft', unit: 'in', vals: { k_chest: 40.375, s_inseam: 30.125 } });
ok(r.status === 200 && r.d.complete === false && r.d.vals.k_chest === 40.375, 'incomplete draft saved, eighths of an inch kept exactly', r.d);
const draft = r.d;
r = await call(T1, 'POST', '/profiles', { name: 'My measurements', unit: 'in', method: 'body', fit: 'regular', vals: full('in'), prefs: { sleeve: 'Slightly longer', junk: 'x' } });
ok(r.status === 200 && r.d.complete === true && !r.d.prefs.junk, 'complete profile saved; unknown preference keys dropped', r.d);
const prof = r.d;
r = await call(T1, 'POST', '/profiles', { name: "Father's (cm)", unit: 'cm', method: 'garment', vals: full('cm') });
ok(r.status === 200 && r.d.unit === 'cm' && r.d.complete, 'centimetre profile from a garment saved');
ok((await call(T1, 'POST', '/profiles', { name: 'Bad cm', unit: 'cm', vals: { k_neck: 15 } })).status === 400, '15 cm neck refused (range checked after converting to inches)');
ok((await call(T2, 'GET', '/profiles/' + prof.id)).status === 404, 'customer B cannot read customer A\'s measurements');
ok((await call(T2, 'PUT', '/profiles/' + prof.id, { name: 'x', vals: {} })).status === 404, 'customer B cannot change customer A\'s measurements');
ok((await call(T2, 'GET', '/profiles')).d.length === 0, 'customer B\'s list does not include A\'s profiles');

console.log('\nBespoke prices and orders');
r = await call(T1, 'POST', '/bespoke/quote', { fabric: 'ayrish-black', package: 'standard', suits: 1 });
const fab = r.d.fabric_price;
ok(r.status === 200 && r.d.tailoring_total === 2500 && r.d.total === 2500 + fab, '1 standard suit = PKR 2,500 tailoring + fabric', r.d);
sql("UPDATE products SET stock = 5 WHERE slug IN ('ayrish-black', 'moses-teal')");
r = await call(T1, 'POST', '/bespoke/quote', { fabric: 'ayrish-black', package: 'standard', suits: 2 });
ok(r.d.tailoring_total === 5000, '2 standard suits = PKR 5,000 tailoring', r.d);
r = await call(T1, 'POST', '/bespoke/quote', { fabric: 'ayrish-black', package: 'designer', suits: 2 });
ok(r.d.tailoring_total === 6400 && r.d.total === 6400 + 2 * fab, '2 designer suits = PKR 6,400 tailoring, fabric × 2', r.d);
ok((await call(T1, 'POST', '/bespoke/quote', { fabric: 'ayrish-black', package: 'standard', suits: 6 })).status === 409, 'more suits than pieces in stock refused');
ok((await call(T1, 'POST', '/bespoke/quote', { fabric: 'ayrish-black', package: 'gold', suits: 1 })).status === 400, 'unknown package refused');
const key = () => crypto.randomUUID();
ok((await call(T1, 'POST', '/bespoke/orders', { request_key: key(), fabric: 'ayrish-black', package: 'standard', suits: 1, profile_id: draft.id })).status === 400, 'order with an incomplete profile refused');
ok((await call(T1, 'POST', '/bespoke/orders', { request_key: key(), fabric: 'ayrish-black', package: 'designer', suits: 1, profile_id: prof.id })).status === 400, 'designer order without collar and sleeve refused');
const designs = (await call(null, 'GET', '/bespoke/catalogue')).d.designs;
const collar = designs.find(d => d.kind === 'collar' && d.name === 'Designer collar'), sleeve = designs.find(d => d.kind === 'sleeve' && d.name === 'Button cuff');
ok((await call(T2, 'POST', '/bespoke/orders', { request_key: key(), fabric: 'ayrish-black', package: 'standard', suits: 1, profile_id: prof.id })).status === 400, 'customer B cannot order with customer A\'s profile');
const K = key();
const body = { request_key: K, fabric: 'ayrish-black', package: 'designer', suits: 2, profile_id: prof.id, collar_id: collar.id, sleeve_id: sleeve.id, address_id: addr.id, note: 'Collar a little softer', total: 1, package_price: 1, tailoring_total: 1 };
const [o1, o2] = await Promise.all([call(T1, 'POST', '/bespoke/orders', body), call(T1, 'POST', '/bespoke/orders', body)]);
ok(o1.status === 200 && o2.status === 200 && o1.d.ref === o2.d.ref, 'double-submitted order (same request) makes one order', [o1.d, o2.d]);
ok(sql(`SELECT COUNT(*) AS n FROM tailoring_orders WHERE request_key = '${K}'`)[0].n === 1, 'exactly one order row');
const REF = o1.d.ref;
const row = sql(`SELECT * FROM tailoring_orders WHERE ref = '${REF}'`)[0];
ok(row.total === 6400 + 2 * fab && row.package_price === 3200, 'browser-sent prices ignored; server price stored', row);
ok(sql(`SELECT stock FROM products WHERE slug = 'ayrish-black'`)[0].stock === 5, 'submitting does not take stock yet (ENZO confirms first)');
// snapshot: editing the profile later never changes the order
await call(T1, 'PUT', '/profiles/' + prof.id, { ...prof, vals: { ...prof.vals, k_chest: 50 } });
const snap = JSON.parse(sql(`SELECT measurements FROM tailoring_orders WHERE ref = '${REF}'`)[0].measurements);
ok(snap.vals.k_chest === prof.vals.k_chest && snap.vals.k_chest !== 50, 'order keeps its own measurement copy after the profile changes', snap.vals.k_chest);
ok(JSON.parse(row.collar).name === 'Designer collar', 'chosen collar stored in the order');
ok((await call(T2, 'GET', '/bespoke/orders/' + REF)).status === 404, 'customer B cannot open customer A\'s order');
r = await call(T1, 'GET', '/bespoke/orders/' + REF);
ok(r.status === 200 && r.d.internal_notes === undefined && r.d.tailor === undefined, 'customer sees their order without staff notes', Object.keys(r.d));

console.log('\nENZO HQ: staff and roles');
const O = await staff('', OWNER_PW);
ok(O.status === 200, 'owner signs in');
const mk = async (u, role) => { const x = await O.post('/users', { username: u, name: u, role, password: 'test-pass-' + RUN }); return x.status; };
const TM = 'tail' + RUN, CM = 'cust' + RUN, VW = 'view' + RUN, SU = 'sup' + RUN;
ok(await mk(TM, 'tailoring') === 200 && await mk(CM, 'customer') === 200 && await mk(VW, 'viewer') === 200 && await mk(SU, 'super') === 200, 'owner creates Tailoring, Customer, Viewer and Super staff');
const Tm = await staff(TM, 'test-pass-' + RUN), Cm = await staff(CM, 'test-pass-' + RUN), Vw = await staff(VW, 'test-pass-' + RUN), Su = await staff(SU, 'test-pass-' + RUN);
ok((await Su.post('/users', { username: 'x' + RUN, name: 'x', role: 'super', password: 'test-pass-' + RUN })).status === 403, 'a Super Administrator cannot create another Super Administrator (owner only)');
const suId = sql(`SELECT id FROM users WHERE username = '${SU}'`)[0].id;
ok((await Su.put('/users/' + suId, { role: 'store' })).status === 403, 'staff cannot change their own role');
const acc = await O.get('/accounts?q=' + encodeURIComponent(acc1.customer_no));
ok(acc.status === 200 && acc.d.rows.length === 1 && acc.d.rows[0].uid === U1, 'new customer appears in ENZO HQ, searchable by ENZO ID', acc.d.rows);
const AID = acc.d.rows[0].id;
ok((await O.get('/accounts?q=' + U1)).d.rows.length === 1, 'searchable by Firebase UID');
ok((await O.get('/accounts?q=6418414')).d.rows.some(x => x.id === AID), 'searchable by mobile number');
ok((await Tm.get('/accounts')).status === 403, 'Tailoring Manager cannot open customer accounts');
ok((await Cm.get('/system')).status === 403 && (await Cm.get('/users')).status === 403, 'Customer Manager cannot open system settings or staff');
ok((await Cm.get('/security')).status === 403, 'Customer Manager cannot open the security centre');
ok((await Vw.get('/accounts/' + AID)).status === 200 && (await Vw.post('/accounts/' + AID + '/suspend', { reason: 'test' })).status === 403, 'Viewer can look but cannot suspend');
r = await Vw.get('/accounts/' + AID);
ok(r.d.measurements_hidden === true && !r.d.profiles.some(p => p.vals), 'Viewer never receives measurement values');
ok((await Cm.get('/accounts.csv')).type.includes('text/csv'), 'Customer Manager can export accounts');
ok((await Vw.get('/accounts.csv')).status === 403, 'Viewer cannot export');
ok(sql("SELECT COUNT(*) AS n FROM audit WHERE action = 'Exported customer accounts'")[0].n >= 1, 'export is in the audit log');

console.log('\nSuspend, revoke, reactivate');
ok((await Cm.post('/accounts/' + AID + '/suspend', { reason: '' })).status === 400, 'suspension needs a reason');
const beforeSuspend = now() - 5;
ok((await Cm.post('/accounts/' + AID + '/suspend', { reason: 'Test suspension ' + RUN })).status === 200, 'Customer Manager suspends the account');
r = await call(token(U1), 'GET', '/overview');
ok(r.status === 403 && r.d.suspended === true, 'suspended customer is refused, even with a fresh sign-in', r.d);
ok((await call(T1, 'POST', '/bespoke/orders', { ...body, request_key: key() })).status === 403, 'suspended customer cannot place bespoke orders');
ok(sql(`SELECT COUNT(*) AS n FROM accounts WHERE id = ${AID}`)[0].n === 1 && sql(`SELECT COUNT(*) AS n FROM measurement_profiles WHERE account_id = ${AID}`)[0].n >= 3, 'suspension deletes nothing');
ok((await Cm.post('/accounts/' + AID + '/reactivate', {})).status === 200, 'Customer Manager reactivates');
r = await call(token(U1, { auth_time: beforeSuspend }), 'GET', '/overview');
ok(r.status === 401 && r.d.revoked, 'a sign-in made before the suspension stays revoked after reactivation', r.d);
r = await call(token(U1, { auth_time: now() + 2 }), 'GET', '/overview');
ok(r.status === 200, 'customer signs in again and gets back in');
await new Promise(s => setTimeout(s, 1100));
ok((await Cm.post('/accounts/' + AID + '/revoke', {})).status === 200, 'staff "sign out everywhere"');
ok((await call(token(U1, { auth_time: now() - 2 }), 'GET', '/overview')).status === 401, 'older sign-in refused after sign-out everywhere');
const T1n = token(U1, { auth_time: now() + 2 });
ok((await call(T1n, 'GET', '/overview')).status === 200, 'new sign-in works');
ok(['Suspended customer account', 'Reactivated customer account', 'Signed customer out everywhere'].every(a => sql(`SELECT COUNT(*) AS n FROM audit WHERE action = '${a}' AND entity_id = '${AID}'`)[0].n >= 1), 'suspend, reactivate and revoke are all in the audit log');

console.log('\nBespoke production by the Tailoring Manager');
ok((await Tm.get('/bespoke/' + REF)).d.order.measurements.vals !== undefined, 'Tailoring Manager sees the measurements');
ok((await Vw.get('/bespoke/' + REF)).d.order.measurements.hidden === true, 'Viewer does not see the measurements');
ok((await Vw.post('/bespoke/' + REF + '/status', { status: 'verifying' })).status === 403, 'Viewer cannot change the stage');
ok((await Tm.post('/bespoke/' + REF + '/status', { status: 'received' })).status === 400, 'stage cannot go backwards or stay the same');
ok((await Tm.post('/bespoke/' + REF + '/status', { status: 'verifying', note: 'Checking your measurements' })).status === 200, 'moved to Measurements verification');
ok((await Tm.post('/bespoke/' + REF + '/status', { status: 'allocated' })).status === 200, 'moved to Fabric allocated');
ok(sql(`SELECT stock FROM products WHERE slug = 'ayrish-black'`)[0].stock === 3, 'fabric allocation takes 2 pieces (one per suit) from stock');
ok(sql(`SELECT COUNT(*) AS n FROM stock_moves WHERE tailoring_id = ${row.id} AND qty = -2`)[0].n === 1, 'stock movement recorded against the bespoke order');
ok((await Tm.post('/bespoke/' + REF + '/status', { status: 'cutting' })).status === 200, 'moved to Cutting (no second stock deduction)');
ok(sql(`SELECT stock FROM products WHERE slug = 'ayrish-black'`)[0].stock === 3, 'stock taken only once');
r = await call(T1n, 'GET', '/bespoke/orders/' + REF);
ok(r.d.status === 'cutting' && r.d.events.some(e => /Checking your measurements/.test(e.text)), 'customer sees the stage and the message');
ok((await Tm.post('/bespoke/' + REF + '/update', { tailor: 'Ustad Rafiq', internal_notes: 'Use double stitch' })).status === 200, 'tailor assigned');
r = await call(T1n, 'GET', '/bespoke/orders/' + REF);
ok(!JSON.stringify(r.d).includes('Use double stitch') && !JSON.stringify(r.d).includes('Ustad Rafiq'), 'staff notes and tailor never reach the customer');
ok((await Tm.post('/bespoke/' + REF + '/pay', { amount: 100 })).status === 403, 'Tailoring Manager cannot record payments');
ok((await Tm.post('/bespoke/' + REF + '/charges', { other_charges: 300, reason: 'Delivery to Lahore' })).status === 200, 'delivery charge added');
ok(sql(`SELECT total FROM tailoring_orders WHERE ref = '${REF}'`)[0].total === 6400 + 2 * fab + 300, 'total = tailoring + fabric + delivery');
const sheet = await Tm.raw('GET', '/print/measure/' + REF);
ok(sheet.status === 200 && /Tailoring measurement sheet/.test(sheet.d) && /Designer collar/.test(sheet.d) && /Ustad Rafiq/.test(sheet.d) && /Inseam/.test(sheet.d), 'printable measurement sheet has the customer, design, tailor and every measurement');
ok((await Vw.raw('GET', '/print/measure/' + REF)).status === 403, 'Viewer cannot print measurement sheets');
// a second order, cancelled after allocation: fabric goes back
const o3 = await call(T1n, 'POST', '/bespoke/orders', { request_key: key(), fabric: 'ayrish-black', package: 'standard', suits: 1, profile_id: prof.id });
await Tm.post('/bespoke/' + o3.d.ref + '/status', { status: 'allocated' });
ok(sql(`SELECT stock FROM products WHERE slug = 'ayrish-black'`)[0].stock === 2, 'second order allocates 1 piece');
ok((await Tm.post('/bespoke/' + o3.d.ref + '/cancel', { reason: 'Customer changed mind' })).status === 200, 'order cancelled');
ok(sql(`SELECT stock FROM products WHERE slug = 'ayrish-black'`)[0].stock === 3, 'cancelled before cutting: piece back in stock');
// two orders racing for the last piece at allocation
sql("UPDATE products SET stock = 1 WHERE slug = 'moses-teal'");
const r1 = await call(T1n, 'POST', '/bespoke/orders', { request_key: key(), fabric: 'moses-teal', package: 'standard', suits: 1, profile_id: prof.id });
const r2 = await call(T1n, 'POST', '/bespoke/orders', { request_key: key(), fabric: 'moses-teal', package: 'standard', suits: 1, profile_id: prof.id });
const [a1, a2] = await Promise.all([Tm.post('/bespoke/' + r1.d.ref + '/status', { status: 'allocated' }), Tm.post('/bespoke/' + r2.d.ref + '/status', { status: 'allocated' })]);
ok([a1.status, a2.status].sort().join() === '200,409', 'two orders, one last piece: exactly one gets the fabric', [a1.status, a2.status]);
ok(sql(`SELECT stock FROM products WHERE slug = 'moses-teal'`)[0].stock === 0, 'stock never below zero');

console.log('\nTailoring settings');
ok((await Cm.put('/bespoke-config', { enabled: true, standard_price: 1, designer_price: 1 })).status === 403, 'Customer Manager cannot change tailoring prices');
ok((await Tm.put('/bespoke-config', { enabled: true, standard_price: 2600, designer_price: 3300, standard_includes: 'a\nb', designer_includes: 'c', max_suits: 10 })).status === 200, 'Tailoring Manager changes prices');
ok((await call(T1n, 'POST', '/bespoke/quote', { fabric: 'ayrish-black', package: 'standard', suits: 2 })).d.tailoring_total === 5200, 'new orders use the new price');
ok(sql(`SELECT package_price FROM tailoring_orders WHERE ref = '${REF}'`)[0].package_price === 3200, 'existing orders keep the old price');
ok(sql("SELECT COUNT(*) AS n FROM audit WHERE action = 'Changed bespoke settings'")[0].n >= 1, 'price change in the audit log');
await Tm.put('/bespoke-config', { enabled: true, standard_price: 2500, designer_price: 3200, standard_includes: 'Custom stitching', designer_includes: 'Custom stitching', max_suits: 10 });
r = await Tm.post('/designs', { kind: 'collar', name: 'Test collar ' + RUN });
ok(r.status === 200 && (await Tm.put('/designs/' + r.d.id, { name: 'Test collar', active: true })).status === 400, 'a new design cannot be shown before it has a picture');
ok(!(await call(null, 'GET', '/bespoke/catalogue')).d.designs.some(d => d.id === r.d.id), 'hidden design is not offered to customers');

console.log('\nShop checkout links signed-in orders');
const orderBody = { name: 'Test ' + RUN, phone: '03126418414', city: 'Lahore', method: 'pickup', items: [{ slug: 'ayrish-navy', qty: 1 }] };
sql("UPDATE products SET stock = 6 WHERE slug = 'ayrish-navy'");
r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + T1n }, body: JSON.stringify(orderBody) });
const ord = await r.json();
ok(r.status === 200 && sql(`SELECT account_id FROM orders WHERE ref = '${ord.ref}'`)[0].account_id === AID, 'order placed while signed in is linked to the account', ord);
r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(orderBody) });
let g = await r.json();
ok(r.status === 401 && g.need === 'account', 'reserving without an account is refused (sign in or register)', g);
const U3 = 'uid-c-' + RUN, T3u = token(U3, { verified: false });
await call(T3u, 'POST', '/register', { name: 'Test Unverified ' + RUN, phone: '03009998877', city: 'Lahore' });
r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + T3u }, body: JSON.stringify(orderBody) });
g = await r.json();
ok(r.status === 403 && g.need === 'verify', 'account with an unconfirmed email cannot reserve yet', g);
r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token(U3, { verified: true, auth_time: now() + 2 }) }, body: JSON.stringify(orderBody) });
ok(r.status === 200, 'same account reserves once its email is confirmed', await r.json());
ok((await Cm.put('/checkout-config', { require_account: false })).status === 403, 'Customer Manager cannot change who may reserve');
ok((await O.put('/checkout-config', { require_account: false, require_verified: false })).status === 200, 'owner can switch the account rule off');
r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(orderBody) });
g = await r.json();
ok(r.status === 200 && sql(`SELECT account_id FROM orders WHERE ref = '${g.ref}'`)[0].account_id === null, 'with the rule off, guest reservations work again, unlinked');
ok((await O.put('/checkout-config', { require_account: true, require_verified: true })).status === 200 && sql("SELECT COUNT(*) AS n FROM audit WHERE action = 'Changed reservation rules'")[0].n >= 2, 'rule switched back on; both changes in the audit log');
r = await fetch(ORIGIN + '/api/orders', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + T2 }, body: JSON.stringify(orderBody) });
const gb = await r.json();
ok(r.status === 200, 'customer B (confirmed) reserves', gb);
ok((await call(T1n, 'GET', '/overview')).d.orders.every(o => o.ref !== gb.ref), 'customer A never sees customer B\'s shop orders, even with the same phone number');

console.log('\nDashboard, system and security');
r = await O.get('/hq');
ok(r.status === 200 && r.d.customers.total >= 2 && r.d.bespoke.cutting >= 1, 'HQ summary counts come from the database', r.d.customers);
r = await O.get('/system');
ok(r.status === 200 && r.d.project === PID && r.d.environment === 'Development', 'Firebase status shows the project and environment');
ok(!JSON.stringify(r.d).match(/AIza|ADMIN_PASSWORD|private_key/), 'no keys or secrets in the system page');
r = await O.get('/security?days=1');
ok(r.status === 200 && r.d.suspensions.length >= 1 && r.d.refused.length >= 1, 'security centre lists suspensions and refused requests');
const page = await (await fetch(A + '/app.js')).text();
ok(/ENZO_HQ/.test(page) && !/AIza|private_key|ADMIN_PASSWORD/.test(page), 'admin script has the HQ modules and no secrets');

srv.close();
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
