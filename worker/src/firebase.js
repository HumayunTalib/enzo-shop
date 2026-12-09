/* Checks Firebase Authentication ID tokens on the server, with no Firebase Admin key.
   A token is accepted only if Google signed it (RS256, Google's published keys), it is for this
   project (aud and iss), it is current (exp, iat, auth_time) and it names a user (sub).
   Docs: https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library */
import { Bad } from './lib.js';

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SKEW = 300;            // seconds of clock difference allowed
let keyCache = { at: 0, ttl: 0, keys: {} };

const b64url = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const part = s => { try { return JSON.parse(new TextDecoder().decode(b64url(s))); } catch { throw new Bad(401, 'Sign in again.'); } };

async function googleKeys(env) {
  const now = Date.now();
  if (now - keyCache.at < keyCache.ttl && Object.keys(keyCache.keys).length) return keyCache.keys;
  const res = await fetch(env.FIREBASE_JWKS_URL && isDev(env) ? env.FIREBASE_JWKS_URL : JWKS_URL, { cf: { cacheTtl: 3600 } });
  if (!res.ok) throw new Bad(503, 'Sign-in check is unavailable. Try again in a moment.');
  const { keys = [] } = await res.json();
  const out = {};
  for (const k of keys) if (k.kty === 'RSA' && k.kid) out[k.kid] = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const age = Number(((res.headers.get('cache-control') || '').match(/max-age=(\d+)/) || [])[1]) || 3600;
  keyCache = { at: now, ttl: Math.min(age, 6 * 3600) * 1000, keys: out };
  return out;
}

// Local testing only: both flags live in worker/.dev.vars, which is never deployed.
const isDev = env => env.ENZO_DEV === '1' && env.ENZO_DEV_HOST === 'local';

export async function verifyIdToken(token, env, reqUrl) {
  const pid = env.FIREBASE_PROJECT_ID;
  if (!pid) throw new Bad(503, 'Customer accounts are not switched on yet.');
  if (typeof token !== 'string' || token.length > 4096) throw new Bad(401, 'Sign in again.');
  const bits = token.split('.');
  if (bits.length !== 3) throw new Bad(401, 'Sign in again.');
  const [h, p] = [part(bits[0]), part(bits[1])];

  // The Firebase Auth emulator signs nothing. Accepted only on a local dev server, never on shop.enzolhr.com.
  // (wrangler dev rewrites the request URL to the live route, so the URL cannot tell local from live; the flags can.)
  const emulator = h.alg === 'none' && isDev(env) && env.FIREBASE_AUTH_EMULATOR === '1';
  if (!emulator) {
    if (h.alg !== 'RS256' || !h.kid) throw new Bad(401, 'Sign in again.');
    const keys = await googleKeys(env);
    let key = keys[h.kid];
    if (!key) { keyCache.ttl = 0; key = (await googleKeys(env))[h.kid]; }   // Google rotated its keys
    if (!key) throw new Bad(401, 'Sign in again.');
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(bits[2]), new TextEncoder().encode(bits[0] + '.' + bits[1]));
    if (!ok) throw new Bad(401, 'Sign in again.');
  }
  const now = Math.floor(Date.now() / 1000);
  if (p.aud !== pid || p.iss !== 'https://securetoken.google.com/' + pid) throw new Bad(401, 'Sign in again.');
  if (!(p.exp > now - SKEW) || !(p.iat <= now + SKEW) || !(p.auth_time <= now + SKEW)) throw new Bad(401, 'Your sign-in has expired. Sign in again.');
  if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) throw new Bad(401, 'Sign in again.');
  return {
    uid: p.sub, email: typeof p.email === 'string' ? p.email.slice(0, 120) : '', email_verified: p.email_verified === true,
    name: typeof p.name === 'string' ? p.name.slice(0, 80) : '', provider: (p.firebase && p.firebase.sign_in_provider) || '', auth_time: p.auth_time
  };
}
export const _resetKeysForTests = () => { keyCache = { at: 0, ttl: 0, keys: {} }; };
