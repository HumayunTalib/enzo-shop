/* Shared by the sign-in and website tests: the real Worker with Node's built-in SQLite standing in for D1.
   Load with: node --import ./test-loader.mjs <test file> */
import { DatabaseSync } from 'node:sqlite';
import { codeAt, unbase32, stepNow } from './src/twostep-core.js';

// Workers-only API that Node lacks
if (!crypto.subtle.timingSafeEqual) crypto.subtle.timingSafeEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
globalThis.caches = { default: { match: async () => null, put: async () => {} } };

export const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL, agent TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL DEFAULT 0);
CREATE TABLE limits (key TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), user TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '');
CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, title TEXT, body TEXT, link TEXT, at TEXT DEFAULT (datetime('now')), read INTEGER DEFAULT 0);
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super', 'system', 'store', 'inventory', 'orders', 'finance', 'content', 'customer', 'sales', 'tailoring', 'support', 'viewer')),
  pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login_at TEXT);
CREATE TABLE visits (day TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL, country TEXT NOT NULL, device TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path, source, country, device));
CREATE TABLE visit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), path TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '', browser TEXT NOT NULL DEFAULT '');
INSERT INTO visit_log (path, ip, country, device) VALUES ('/', '39.45.107.179', 'PK', 'Phone'), ('/', '74.125.150.67', 'US', 'Computer');
`);
// a small stand-in for Cloudflare D1
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  first: async col => { const r = db.prepare(sql).all(...args)[0]; return r === undefined ? null : col ? r[col] : r; },
  run: async () => { db.prepare(sql).run(...args); return { meta: {} }; },
  _x: () => ({ results: db.prepare(sql).all(...args) })
});
const DB = { prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { const r = list.map(s => s._x()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
export const env = { DB, ADMIN_PASSWORD: 'owner-test-password-123', SKIP_ONE_TIME: true };

export const worker = (await import('./src/index.js')).default;
const ORIGIN = 'https://shop.enzolhr.com', A = ORIGIN + '/secure-admin-portal/api';
export const net = { ip: 1 };
export async function call(method, path, body, cookie) {
  const h = { 'x-enzo-admin': '1', origin: ORIGIN, 'cf-connecting-ip': '10.0.0.' + net.ip };
  if (cookie) h.cookie = cookie;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await worker.fetch(new Request(A + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  const t = await res.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
  return { status: res.status, d, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

