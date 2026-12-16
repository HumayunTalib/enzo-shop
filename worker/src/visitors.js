/* Visitor log: one row per shop page view, with the visitor's IP address, the country, region and city
   Cloudflare gives for that address, and the kind of device, system and browser.
   Personal data under UK and EU law, so: shown only to the owner (permission 'visitors'), kept 90 days,
   skipped for visitors whose browser asks not to be tracked, and described on the shop's Privacy page.
   The table creates itself, so no hand-run database change is needed. */
import { json, csv, range, text } from './lib.js';

export const KEEP_DAYS = 90;
const TABLE = `CREATE TABLE IF NOT EXISTS visit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  path TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT ''
)`;
let ready = false;
export async function ensureVisitLog(env) {
  if (ready) return;
  await env.DB.batch([env.DB.prepare(TABLE), env.DB.prepare('CREATE INDEX IF NOT EXISTS visit_log_at ON visit_log (at)')]);
  ready = true;
}

export function systemOf(ua) {
  return /windows phone/i.test(ua) ? 'Windows Phone' : /android/i.test(ua) ? 'Android' : /iphone|ipod/i.test(ua) ? 'iOS' : /ipad/i.test(ua) ? 'iPadOS'
    : /cros/i.test(ua) ? 'ChromeOS' : /windows/i.test(ua) ? 'Windows' : /mac os x|macintosh/i.test(ua) ? 'macOS' : /linux/i.test(ua) ? 'Linux' : 'Other';
}
export function browserOf(ua) {
  return /instagram/i.test(ua) ? 'Instagram app' : /fban|fbav|fb_iab/i.test(ua) ? 'Facebook app' : /tiktok|musical_ly|bytedance/i.test(ua) ? 'TikTok app'
    : /edg\//i.test(ua) ? 'Edge' : /opr\/|opera/i.test(ua) ? 'Opera' : /samsungbrowser/i.test(ua) ? 'Samsung Internet' : /ucbrowser/i.test(ua) ? 'UC Browser'
    : /firefox|fxios/i.test(ua) ? 'Firefox' : /crios|chrome|chromium/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'Other';
}

// called from /api/hit after the page has been checked and the visit counted
export async function logVisit(req, env, path, source, device) {
  const ua = req.headers.get('user-agent') || '', cf = req.cf || {};
  await ensureVisitLog(env);
  const stmts = [env.DB.prepare('INSERT INTO visit_log (path, source, ip, country, region, city, device, os, browser) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(path, source, text(req.headers.get('cf-connecting-ip'), 45), text(cf.country, 2) || 'XX', text(cf.region, 60), text(cf.city, 60), device, systemOf(ua), browserOf(ua))];
  if (Math.random() < 0.05) stmts.push(env.DB.prepare("DELETE FROM visit_log WHERE at < datetime('now', ?)").bind(`-${KEEP_DAYS} days`));
  await env.DB.batch(stmts);
}

const COLS = ['at', 'country', 'region', 'city', 'ip', 'device', 'os', 'browser', 'path', 'source'];
function filters(req) {
  const R = range(req.url), q = new URL(req.url).searchParams;
  const country = /^[A-Z]{2}$|^XX$|^T1$/.test(q.get('country') || '') ? q.get('country') : '';
  const ip = text(q.get('ip'), 45).replace(/[^0-9a-fA-F:.]/g, '');
  let where = 'at >= ? AND at < ?'; const args = [R.start, R.end];
  if (country) { where += ' AND country = ?'; args.push(country); }
  if (ip) { where += ' AND ip = ?'; args.push(ip); }
  return { R, where, args, country, ip };
}

export async function visitors(env, req) {
  await ensureVisitLog(env);
  const { R, where, args, country, ip } = filters(req), DB = env.DB;
  const page = Math.max(0, Math.min(1000, Number(new URL(req.url).searchParams.get('page')) || 0)), size = 100;
  const [tot, countries, cities, devices, rows] = await DB.batch([
    DB.prepare(`SELECT COUNT(*) AS visits, COUNT(DISTINCT ip) AS ips, COUNT(DISTINCT country) AS countries FROM visit_log WHERE ${where}`).bind(...args),
    DB.prepare(`SELECT country AS name, COUNT(*) AS visits, COUNT(DISTINCT ip) AS ips FROM visit_log WHERE ${where} GROUP BY country ORDER BY visits DESC LIMIT 15`).bind(...args),
    DB.prepare(`SELECT city, region, country, COUNT(*) AS visits FROM visit_log WHERE ${where} AND city != '' GROUP BY city, region, country ORDER BY visits DESC LIMIT 15`).bind(...args),
    DB.prepare(`SELECT device || ' · ' || os AS name, COUNT(*) AS visits FROM visit_log WHERE ${where} GROUP BY device, os ORDER BY visits DESC LIMIT 10`).bind(...args),
    DB.prepare(`SELECT ${COLS.join(', ')} FROM visit_log WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...args, size + 1, page * size)
  ]);
  const list = rows.results;
  return json({ range: { from: R.from, to: R.to, days: R.days }, keep_days: KEEP_DAYS, country, ip, page, more: list.length > size,
    totals: tot.results[0], countries: countries.results, cities: cities.results, devices: devices.results, visits: list.slice(0, size) });
}

export async function visitorsCsv(env, req) {
  await ensureVisitLog(env);
  const { R, where, args } = filters(req);
  const cols = ['pakistan_time', ...COLS.slice(1)];
  const r = await env.DB.prepare(`SELECT datetime(at, '+5 hours') AS pakistan_time, ${COLS.slice(1).join(', ')} FROM visit_log WHERE ${where} ORDER BY id DESC LIMIT 50000`).bind(...args).all();
  return csv(r.results, cols, `enzo-visitors-${R.from}-to-${R.to}`);
}
