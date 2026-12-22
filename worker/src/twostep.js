/* Two-step sign-in for the admin: after the password, a 6-digit code from an authenticator app (or a one-time backup code).
   Each person switches it on for themselves under Administration > Sign-in security; nothing changes until they do.
   Works for the owner account (user 0) and staff accounts alike. The tables create themselves. */
import { Bad, json, text, sha, hex, auditStmt } from './lib.js';
import { checkCode, newSecret, newBackupCodes, normBackup, otpauthUrl } from './twostep-core.js';

let ready = false;
export async function ensureTwoStep(env) {
  if (ready) return;
  await env.DB.batch([
    // secret is the authenticator key; on_since is empty until the first code is confirmed; backup holds hashes of unused backup codes
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS two_step (
      user_id INTEGER PRIMARY KEY, secret TEXT NOT NULL, on_since TEXT, last_step INTEGER NOT NULL DEFAULT 0,
      backup TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now')))`),
    // a password that was right, waiting for its code: 5 minutes and 5 tries
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS login_tickets (
      hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0)`)
  ]);
  ready = true;
}

export async function twoStepOn(env, userId) {
  await ensureTwoStep(env);
  return !!(await env.DB.prepare('SELECT 1 AS x FROM two_step WHERE user_id = ? AND on_since IS NOT NULL').bind(userId).first());
}

export async function newTicket(env, userId) {
  const t = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_tickets WHERE expires_at < datetime('now')"),
    env.DB.prepare("INSERT INTO login_tickets (hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+5 minutes'))").bind(await sha(t), userId)
  ]);
  return t;
}

// checks a code for a ticket; returns the user id when right, throws a plain message when not
export async function useTicket(env, ticket, code) {
  await ensureTwoStep(env);
  if (!/^[a-f0-9]{64}$/.test(String(ticket || ''))) throw new Bad(400, 'Start again with your password.');
  const h = await sha(ticket), DB = env.DB;
  const t = await DB.prepare("SELECT user_id, tries FROM login_tickets WHERE hash = ? AND expires_at > datetime('now')").bind(h).first();
  if (!t) throw new Bad(401, 'That took more than 5 minutes. Enter your password again.');
  const ok = await matchCode(env, t.user_id, code);
  if (!ok) {
    if (t.tries + 1 >= 5) { await DB.prepare('DELETE FROM login_tickets WHERE hash = ?').bind(h).run(); throw new Bad(401, 'Wrong code five times. Enter your password again.'); }
    await DB.prepare('UPDATE login_tickets SET tries = tries + 1 WHERE hash = ?').bind(h).run();
    throw new Bad(401, 'That code is not right. Check the time on your phone and try the newest code.');
  }
  await DB.prepare('DELETE FROM login_tickets WHERE hash = ?').bind(h).run();
  return { userId: t.user_id, backup: ok === 'backup' };
}

// true for a right app code, 'backup' for a right backup code (which is then used up), false otherwise
async function matchCode(env, userId, code) {
  const r = await env.DB.prepare('SELECT secret, last_step, backup FROM two_step WHERE user_id = ? AND on_since IS NOT NULL').bind(userId).first();
  if (!r) return false;
  const step = await checkCode(r.secret, code, r.last_step);
  if (step) { await env.DB.prepare('UPDATE two_step SET last_step = ? WHERE user_id = ? AND last_step < ?').bind(step, userId, step).run(); return true; }
  const b = normBackup(code);
  if (b.length !== 8) return false;
  const list = JSON.parse(r.backup || '[]'), hb = await sha('backup:' + b);
  if (!list.includes(hb)) return false;
  await env.DB.prepare('UPDATE two_step SET backup = ? WHERE user_id = ?').bind(JSON.stringify(list.filter(x => x !== hb)), userId).run();
  return 'backup';
}

/* ---------- Administration > Sign-in security (each person, for their own account) ---------- */
export async function twoStepApi(req, env, route, m, user, body) {
  if (!route.startsWith('/two-step')) return null;
  await ensureTwoStep(env);
  const DB = env.DB, A = (action, detail = '') => auditStmt(env, user, action, 'user', user.username, detail);
  const row = await DB.prepare('SELECT secret, on_since, backup FROM two_step WHERE user_id = ?').bind(user.id).first();
  if (route === '/two-step' && m === 'GET')
    return json({ on: !!(row && row.on_since), since: row && row.on_since || null, backup_left: row && row.on_since ? JSON.parse(row.backup || '[]').length : 0 });
  if (route === '/two-step/start' && m === 'POST') {
    if (row && row.on_since) throw new Bad(409, 'Two-step sign-in is already on.');
    const secret = newSecret();
    await DB.prepare("INSERT INTO two_step (user_id, secret) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, on_since = NULL, last_step = 0, backup = '[]'").bind(user.id, secret).run();
    return json({ secret, url: otpauthUrl(secret, user.username === 'owner' ? 'owner' : user.username) });
  }
  if (route === '/two-step/confirm' && m === 'POST') {
    const b = await body(req, 200);
    if (!row || row.on_since) throw new Bad(409, 'Start again: open Sign-in security and press Set up.');
    const step = await checkCode(row.secret, b.code, 0);
    if (!step) throw new Bad(400, 'That code is not right. Check the time on your phone and try the newest code.');
    const codes = newBackupCodes(), hashes = await Promise.all(codes.map(c => sha('backup:' + normBackup(c))));
    await DB.batch([
      DB.prepare("UPDATE two_step SET on_since = datetime('now'), last_step = ?, backup = ? WHERE user_id = ?").bind(step, JSON.stringify(hashes), user.id),
      A('Turned on two-step sign-in')
    ]);
    return json({ ok: true, backup_codes: codes });
  }
  if (route === '/two-step/backup' && m === 'POST') {   // a fresh set of backup codes; the old ones stop working
    const b = await body(req, 200);
    if (!row || !row.on_since) throw new Bad(409, 'Two-step sign-in is off.');
    if (!(await matchCode(env, user.id, b.code))) throw new Bad(400, 'That code is not right.');
    const codes = newBackupCodes(), hashes = await Promise.all(codes.map(c => sha('backup:' + normBackup(c))));
    await DB.batch([DB.prepare('UPDATE two_step SET backup = ? WHERE user_id = ?').bind(JSON.stringify(hashes), user.id), A('Made new backup codes')]);
    return json({ ok: true, backup_codes: codes });
  }
  if (route === '/two-step/off' && m === 'POST') {
    const b = await body(req, 200);
    if (!row || !row.on_since) { await DB.prepare('DELETE FROM two_step WHERE user_id = ?').bind(user.id).run(); return json({ ok: true }); }
    if (!(await matchCode(env, user.id, b.code))) throw new Bad(400, 'Enter a current code from your app, or a backup code, to turn it off.');
    await DB.batch([DB.prepare('DELETE FROM two_step WHERE user_id = ?').bind(user.id), A('Turned off two-step sign-in')]);
    return json({ ok: true });
  }
  throw new Bad(404, 'Not found.');
}
