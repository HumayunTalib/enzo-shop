/* Two-step sign-in codes (TOTP, RFC 6238: 6 digits, 30 seconds, SHA-1), the kind every authenticator app makes.
   No imports, so worker/test-twostep.mjs can check it against the RFC's own test values in Node. */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes) {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function unbase32(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, ''), out = [];
  let bits = 0, val = 0;
  for (const c of clean) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export async function codeAt(secretBytes, step, digits = 6, hash = 'SHA-1') {
  const msg = new Uint8Array(8); let s = step;
  for (let i = 7; i >= 0; i--) { msg[i] = s & 255; s = Math.floor(s / 256); }
  const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, '0');
}
export const stepNow = (ms = Date.now()) => Math.floor(ms / 30000);
// the code for now, or 30 seconds either side (phone clocks drift); never a step at or before lastStep, so a code works once
export async function checkCode(secretB32, code, lastStep = 0, ms = Date.now()) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) return null;
  const key = unbase32(secretB32), now = stepNow(ms);
  for (const step of [now, now - 1, now + 1]) {
    if (step <= lastStep) continue;
    if (await codeAt(key, step) === c) return step;
  }
  return null;
}
export const newSecret = () => base32(crypto.getRandomValues(new Uint8Array(20)));
// backup codes: 10 of them, like 7f3k-9d2m, each works once
export function newBackupCodes(n = 10) {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789', out = [];
  for (let i = 0; i < n; i++) { const r = crypto.getRandomValues(new Uint8Array(8)); const s = [...r].map(x => A[x % A.length]).join(''); out.push(s.slice(0, 4) + '-' + s.slice(4)); }
  return out;
}
export const normBackup = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const otpauthUrl = (secret, account, issuer = 'ENZO') =>
  `otpauth://totp/${encodeURIComponent(issuer + ':' + account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
