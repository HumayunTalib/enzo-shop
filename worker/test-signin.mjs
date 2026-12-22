/* Sign-in tests for the admin, run against the real Worker code with an in-memory database (Node's built-in SQLite
   standing in for D1). Nothing touches the live shop.
     node --import ./test-loader.mjs test-signin.mjs
   Covers: password-only sign-in, turning two-step on, the code step, wrong codes, code reuse, backup codes, turning it off,
   the website roles (including widening the staff role list) and Visitors without IP addresses for the Analyst role. */
import { worker, db, env, call, net } from './test-harness.mjs';
import { codeAt, unbase32, stepNow } from './src/twostep-core.js';
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };
const code = async (secret, offset = 0) => codeAt(unbase32(secret), stepNow() + offset);

console.log('\nOwner sign-in without two-step (unchanged)');
let r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
ok(r.status === 200 && r.d.ok && r.cookie.startsWith('enzo_admin='), 'password alone signs in', r);
let owner = r.cookie;
r = await call('GET', '/two-step', undefined, owner);
ok(r.status === 200 && r.d.on === false, 'two-step is off at first', r.d);

console.log('\nTurning two-step on');
r = await call('POST', '/two-step/start', {}, owner);
const secret = r.d.secret;
ok(/^[A-Z2-7]{32}$/.test(secret) && r.d.url.startsWith('otpauth://totp/'), 'set up gives a key and an app link', r.d);
r = await call('POST', '/two-step/confirm', { code: '000000' === await code(secret) ? '111111' : '000000' }, owner);
ok(r.status === 400, 'a wrong code does not turn it on', r);
ok((await call('GET', '/two-step', undefined, owner)).d.on === false, 'still off after a wrong code');
r = await call('POST', '/two-step/confirm', { code: await code(secret) }, owner);
ok(r.status === 200 && r.d.backup_codes.length === 10, 'the right code turns it on and gives 10 backup codes', r.d);
const backups = r.d.backup_codes;
ok((await call('GET', '/two-step', undefined, owner)).d.on === true, 'now on');

console.log('\nSigning in with two-step on');
net.ip++;
r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
ok(r.status === 200 && r.d.two_step === true && /^[a-f0-9]{64}$/.test(r.d.ticket) && !r.cookie, 'password alone no longer signs in', r);
let ticket = r.d.ticket;
r = await call('POST', '/login/code', { ticket, code: '123456' });
ok(r.status === 401 && !r.cookie, 'wrong code refused', r);
r = await call('POST', '/login/code', { ticket, code: await code(secret, 1) === await code(secret) ? '' : await code(secret, 2) });
ok(r.status === 401, 'a code from a minute ahead is refused', r);
// the confirm step used the current code, so it cannot be used again; the next 30-second code works
r = await call('POST', '/login/code', { ticket, code: await code(secret) });
ok(r.status === 401, 'the code already used to turn it on cannot be used again', r);
r = await call('POST', '/login/code', { ticket, code: await code(secret, 1) });
ok(r.status === 200 && r.cookie.startsWith('enzo_admin='), 'the next code signs in', r);
r = await call('POST', '/login/code', { ticket, code: await code(secret, 1) });
ok(r.status === 401, 'a ticket works only once', r);

console.log('\nBackup codes');
net.ip++;
ticket = (await call('POST', '/login', { username: '', password: 'owner-test-password-123' })).d.ticket;
r = await call('POST', '/login/code', { ticket, code: backups[0].toUpperCase() });
ok(r.status === 200 && r.cookie, 'a backup code signs in', r);
owner = r.cookie;
ok((await call('GET', '/two-step', undefined, owner)).d.backup_left === 9, '9 backup codes left');
net.ip++;
ticket = (await call('POST', '/login', { username: '', password: 'owner-test-password-123' })).d.ticket;
r = await call('POST', '/login/code', { ticket, code: backups[0] });
ok(r.status === 401, 'the same backup code cannot be used twice', r);
ok(db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'Used a backup code to sign in'").get().n === 1, 'backup-code sign-in is in the audit log');

console.log('\nFive wrong codes end the attempt');
net.ip++;
ticket = (await call('POST', '/login', { username: '', password: 'owner-test-password-123' })).d.ticket;
for (let i = 0; i < 4; i++) await call('POST', '/login/code', { ticket, code: '00000' + i });
r = await call('POST', '/login/code', { ticket, code: '000009' });
ok(r.status === 401 && /password again/.test(r.d.error) || r.status === 429, 'fifth wrong code ends the attempt', r);
r = await call('POST', '/login/code', { ticket, code: await code(secret, 1) });
ok(r.status === 401 || r.status === 429, 'even the right code does not work after that', r);

console.log('\nWebsite roles');
r = await call('POST', '/users', { username: 'webed', name: 'Web Editor', role: 'web_editor', password: 'web-editor-pass-1' }, owner);
ok(r.status === 200, 'a Website Editor can be created (role list widened)', r);
ok(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'users'").get().sql.includes("'analyst'"), 'users table now accepts the new roles');
ok(db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 1, 'no staff accounts lost in the change');
r = await call('POST', '/users', { username: 'ana', name: 'Ana Lyst', role: 'analyst', password: 'analyst-pass-123' }, owner);
ok(r.status === 200, 'an Analyst can be created', r);
net.ip++;
r = await call('POST', '/login', { username: 'ana', password: 'analyst-pass-123' });
const ana = r.cookie;
ok(r.status === 200 && ana, 'Analyst signs in with password (two-step is per person)', r);
r = await call('GET', '/visitors?from=2026-01-01&to=2028-12-31&robots=show', undefined, ana);
ok(r.status === 200 && r.d.ips_shown === false && r.d.visits.every(v => v.ip === ''), 'Analyst sees Visitors without IP addresses', r.d);
ok(r.d.totals && r.d.totals.visits === 2, 'and with the same counts', r.d.totals);
r = await call('GET', '/visitors.csv?from=2026-01-01&to=2028-12-31', undefined, ana);
ok(r.status === 403, 'Analyst cannot download the CSV with IP addresses', r.status);
r = await call('GET', '/orders', undefined, ana);
ok(r.status === 403, 'Analyst cannot open orders', r.status);
r = await call('GET', '/visitors?from=2026-01-01&to=2028-12-31&robots=show', undefined, owner);
ok(r.status === 200 && r.d.ips_shown === true && r.d.visits.some(v => v.ip), 'owner still sees IP addresses', r.d.ips_shown);

console.log('\nTurning two-step off');
r = await call('POST', '/two-step/off', { code: '123456' }, owner);
ok(r.status === 400, 'needs a right code', r);
r = await call('POST', '/two-step/off', { code: backups[1] }, owner);
ok(r.status === 200, 'a backup code turns it off', r);
net.ip++;
r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
ok(r.status === 200 && r.cookie, 'password alone signs in again', r);

console.log('\nWrong password still refused');
net.ip++;
r = await call('POST', '/login', { username: '', password: 'nope' });
ok(r.status === 401, 'wrong password', r.status);

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
