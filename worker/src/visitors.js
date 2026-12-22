/* Visitor log: one row per page view on the shop or on enzolhr.com, with the visitor's IP address, the country, region
   and city Cloudflare gives for that address, the network number (ASN), and the kind of device, system and browser.
   Personal data under UK and EU law, so: shown only to the owner (permission 'visitors'), kept 90 days,
   skipped for visitors whose browser asks not to be tracked, and described on each site's Privacy page.
   The tables create and update themselves, so no hand-run database change is needed. */
import { json, csv, range, text } from './lib.js';
import { likelyBot, GOOGLE_IP_SQL } from './visit-rules.js';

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
  browser TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT 'shop',
  asn INTEGER NOT NULL DEFAULT 0,
  likely_bot INTEGER NOT NULL DEFAULT 0
)`;
// daily counts for enzolhr.com, the same shape as the shop's visits table
const MAIN_TABLE = `CREATE TABLE IF NOT EXISTS main_visits (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  source TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, source, country, device)
)`;
// columns added after the first version; added in place, existing rows keep their data
const ADDED = [['site', "TEXT NOT NULL DEFAULT 'shop'"], ['asn', 'INTEGER NOT NULL DEFAULT 0'], ['likely_bot', 'INTEGER NOT NULL DEFAULT 0']];
let ready = false;
export async function ensureVisitLog(env) {
  if (ready) return;
  const DB = env.DB;
  await DB.batch([DB.prepare(TABLE), DB.prepare('CREATE INDEX IF NOT EXISTS visit_log_at ON visit_log (at)'), DB.prepare(MAIN_TABLE)]);
  const have = new Set((await DB.prepare('PRAGMA table_info(visit_log)').all()).results.map(c => c.name));
  const missing = ADDED.filter(([c]) => !have.has(c));
  if (missing.length) {
    const stmts = missing.map(([c, type]) => DB.prepare(`ALTER TABLE visit_log ADD COLUMN ${c} ${type}`));
    // rows saved before the network number was kept: mark Google's own addresses (Merchant Center and other checks)
    if (missing.some(([c]) => c === 'likely_bot')) stmts.push(DB.prepare(`UPDATE visit_log SET likely_bot = 1 WHERE asn = 0 AND (${GOOGLE_IP_SQL.map(() => 'ip LIKE ?').join(' OR ')})`).bind(...GOOGLE_IP_SQL));
    try { await DB.batch(stmts); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }   // two requests at once: the other one added it
  }
  await DB.prepare('CREATE INDEX IF NOT EXISTS visit_log_site_at ON visit_log (site, at)').run();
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
export async function logVisit(req, env, path, source, device, site = 'shop') {
  const ua = req.headers.get('user-agent') || '', cf = req.cf || {};
  await ensureVisitLog(env);
  const ip = text(req.headers.get('cf-connecting-ip'), 45), asn = Number(cf.asn) || 0;
  const stmts = [env.DB.prepare('INSERT INTO visit_log (path, source, ip, country, region, city, device, os, browser, site, asn, likely_bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(path, source, ip, text(cf.country, 2) || 'XX', text(cf.region, 60), text(cf.city, 60), device, systemOf(ua), browserOf(ua), site, asn, likelyBot(asn, ip))];
  if (Math.random() < 0.05) stmts.push(env.DB.prepare("DELETE FROM visit_log WHERE at < datetime('now', ?)").bind(`-${KEEP_DAYS} days`));
  await env.DB.batch(stmts);
}

const COLS = ['at', 'country', 'region', 'city', 'ip', 'device', 'os', 'browser', 'path', 'source', 'likely_bot', 'asn'];
function filters(req, ipsAllowed = true) {
  const R = range(req.url), q = new URL(req.url).searchParams;
  const country = /^[A-Z]{2}$|^XX$|^T1$/.test(q.get('country') || '') ? q.get('country') : '';
  const ip = ipsAllowed ? text(q.get('ip'), 45).replace(/[^0-9a-fA-F:.]/g, '') : '';
  const site = q.get('site') === 'main' ? 'main' : 'shop', robots = q.get('robots') === 'show';
  let base = 'site = ? AND at >= ? AND at < ?'; const baseArgs = [site, R.start, R.end];
  let where = base; const args = [...baseArgs];
  if (!robots) where += ' AND likely_bot = 0';
  if (country) { where += ' AND country = ?'; args.push(country); }
  if (ip) { where += ' AND ip = ?'; args.push(ip); }
  return { R, where, args, base, baseArgs, country, ip, site, robots };
}

export async function visitors(env, req, show = { ips: true }) {
  await ensureVisitLog(env);
  const { R, where, args, base, baseArgs, country, ip, site, robots } = filters(req, show.ips), DB = env.DB;
  const page = Math.max(0, Math.min(1000, Number(new URL(req.url).searchParams.get('page')) || 0)), size = 100;
  // "people (est.)": each IP address once per Pakistan day. Shared mobile addresses make it low, changing addresses make it high.
  const [tot, countries, cities, devices, rows, bots, last] = await DB.batch([
    DB.prepare(`SELECT COUNT(*) AS visits, COUNT(DISTINCT ip) AS ips, COUNT(DISTINCT ip || ' ' || date(at, '+5 hours')) AS people, COUNT(DISTINCT country) AS countries FROM visit_log WHERE ${where}`).bind(...args),
    DB.prepare(`SELECT country AS name, COUNT(*) AS visits, COUNT(DISTINCT ip) AS ips FROM visit_log WHERE ${where} GROUP BY country ORDER BY visits DESC LIMIT 15`).bind(...args),
    DB.prepare(`SELECT city, region, country, COUNT(*) AS visits FROM visit_log WHERE ${where} AND city != '' GROUP BY city, region, country ORDER BY visits DESC LIMIT 15`).bind(...args),
    DB.prepare(`SELECT device || ' · ' || os AS name, COUNT(*) AS visits FROM visit_log WHERE ${where} GROUP BY device, os ORDER BY visits DESC LIMIT 10`).bind(...args),
    DB.prepare(`SELECT ${COLS.join(', ')} FROM visit_log WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...args, size + 1, page * size),
    DB.prepare(`SELECT COUNT(*) AS n FROM visit_log WHERE ${base} AND likely_bot = 1`).bind(...baseArgs),
    // health: the newest view received for this site, robots included, whatever the dates picked
    DB.prepare('SELECT MAX(at) AS at FROM visit_log WHERE site = ?').bind(site)
  ]);
  const list = rows.results, lastAt = last.results[0].at || null;
  const hours = lastAt ? Math.round((Date.now() - Date.parse(lastAt.replace(' ', 'T') + 'Z')) / 36e5) : null;
  return json({ range: { from: R.from, to: R.to, days: R.days }, keep_days: KEEP_DAYS, site, robots, country, ip, page, more: list.length > size,
    totals: tot.results[0], robots_hidden: robots ? 0 : bots.results[0].n, robots_total: bots.results[0].n,
    health: { last_at: lastAt, hours_since: hours, ok: hours != null && hours < 48 },
    countries: countries.results, cities: cities.results, devices: devices.results, ips_shown: !!show.ips,
    visits: list.slice(0, size).map(v => show.ips ? v : { ...v, ip: '' }) });
}

export async function visitorsCsv(env, req) {
  await ensureVisitLog(env);
  const { R, where, args, site } = filters(req);
  const cols = ['pakistan_time', ...COLS.slice(1)];
  const r = await env.DB.prepare(`SELECT datetime(at, '+5 hours') AS pakistan_time, ${COLS.slice(1).join(', ')} FROM visit_log WHERE ${where} ORDER BY id DESC LIMIT 50000`).bind(...args).all();
  return csv(r.results, cols, `enzo-${site === 'main' ? 'website' : 'shop'}-visitors-${R.from}-to-${R.to}`);
}
