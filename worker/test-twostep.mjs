/* Checks the two-step sign-in codes against RFC 6238's published test values. No server needed: node test-twostep.mjs */
import { base32, unbase32, codeAt, checkCode, newSecret, newBackupCodes, normBackup, otpauthUrl } from './src/twostep-core.js';
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x) : '')); } };

console.log('\nRFC 6238 test values (8 digits, SHA-1, secret "12345678901234567890")');
const key = new TextEncoder().encode('12345678901234567890');
for (const [t, want] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037']])
  ok(await codeAt(key, Math.floor(t / 30), 8) === want, `time ${t} → ${want}`, await codeAt(key, Math.floor(t / 30), 8));

console.log('\nBase32 round trip');
const s = newSecret();
ok(/^[A-Z2-7]{32}$/.test(s), 'new secret is 32 base32 letters', s);
ok(base32(unbase32(s)) === s, 'decode then encode gives the same secret');
ok(base32(key) === 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'RFC secret in base32');

console.log('\nChecking a code');
const t0 = 1766400000000, step = Math.floor(t0 / 30000), code = await codeAt(unbase32(s), step);
ok(await checkCode(s, code, 0, t0) === step, 'current code accepted');
ok(await checkCode(s, code.slice(0, 3) + ' ' + code.slice(3), 0, t0) === step, 'spaces ignored');
ok(await checkCode(s, code, 0, t0 + 30000) === step, 'previous 30 seconds accepted');
ok(await checkCode(s, code, 0, t0 + 90000) === null, 'two minutes later refused');
ok(await checkCode(s, code, step, t0) === null, 'the same code cannot be used twice');
ok(await checkCode(s, '000000', 0, t0) === null || code === '000000', 'wrong code refused');
ok(await checkCode(s, '12345', 0, t0) === null, 'five digits refused');

console.log('\nBackup codes and app link');
const b = newBackupCodes();
ok(b.length === 10 && b.every(x => /^[a-z2-9]{4}-[a-z2-9]{4}$/.test(x)), '10 codes like abcd-efgh', b[0]);
ok(new Set(b).size === 10, 'all different');
ok(normBackup(' AB3D-ef9H ') === 'ab3def9h', 'typed with capitals or spaces still matches');
ok(otpauthUrl(s, 'owner').startsWith('otpauth://totp/ENZO%3Aowner?secret=' + s), 'authenticator link', otpauthUrl(s, 'owner'));

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
