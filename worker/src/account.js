/* Customer accounts and ENZO Bespoke: shop.enzolhr.com/api/account/*
   Every request carries a Firebase ID token (Authorization: Bearer). The server checks it, then reads
   and writes only the rows of that customer's own account. Nothing here trusts the browser for
   prices, totals, statuses, roles or membership. */
import { Bad, json, text, longText, body, sha, salt, money, notifyStmt, tooMany, catalogue, getSettings, suitsLeft } from './lib.js';
import { verifyIdToken } from './firebase.js';
import { customerRewards, membershipSettings } from './rewards.js';
import M from '../../data/measurements.json';

export const CATEGORIES = { individual: 'Individual', retailer: 'Retailer', wholesaler: 'Wholesaler', manufacturer: 'Garment manufacturer', other: 'Other' };
export const T_STATUS = { received: 'Order received', verifying: 'Measurements verification', allocated: 'Fabric allocated', cutting: 'Cutting', stitching: 'Stitching', qc: 'Quality inspection', ready: 'Ready for dispatch', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
export const FIELDS = M.fields;
const FIELD = Object.fromEntries(M.fields.map(f => [f.id, f]));
const PREF_KEYS = ['shirt', 'sleeve', 'shalwar', 'length', 'other'];
const IN_CM = 2.54;   // exact by definition

/* ---------- measurement checks, shared with ENZO HQ ---------- */
// Values are kept exactly as typed (to 3 decimals, enough for eighths of an inch), in the profile's own unit.
export function cleanMeasurements(src, unit) {
  if (!['in', 'cm'].includes(unit)) throw new Bad(400, 'Choose inches or centimetres.');
  const out = {}, bad = [];
  for (const [k, v] of Object.entries(src && typeof src === 'object' ? src : {})) {
    const f = FIELD[k];
    if (!f || v === '' || v == null) continue;
    const n = Number(v);
    const inches = unit === 'cm' ? n / IN_CM : n;
    if (!Number.isFinite(n) || inches < f.min || inches > f.max) { bad.push(`${f.label} (${f.piece})`); continue; }
    out[k] = Math.round(n * 1000) / 1000;
  }
  if (bad.length) throw new Bad(400, `Check these measurements, they look mistyped: ${bad.join(', ')}.`);
  return out;
}
export const isComplete = vals => M.fields.every(f => vals[f.id] != null);
function cleanPrefs(p) {
  const o = {};
  for (const k of PREF_KEYS) { const v = longText(p && p[k], 400); if (v) o[k] = v; }
  return o;
}
function profileFields(b) {
  const name = text(b.name, 60), unit = b.unit === 'cm' ? 'cm' : 'in';
  if (name.length < 1) throw new Bad(400, 'Give the profile a name, for example "My measurements".');
  const method = b.method === 'garment' ? 'garment' : 'body';
  const fit = ['slim', 'regular', 'relaxed', 'custom'].includes(b.fit) ? b.fit : 'regular';
  const vals = cleanMeasurements(b.vals, unit);
  return { name, unit, method, fit, vals, prefs: cleanPrefs(b.prefs), complete: isComplete(vals) ? 1 : 0 };
}
const profileOut = r => ({ id: r.id, name: r.name, method: r.method, unit: r.unit, vals: JSON.parse(r.vals), fit: r.fit, prefs: JSON.parse(r.prefs), complete: !!r.complete, created_at: r.created_at, updated_at: r.updated_at });

/* ---------- settings ---------- */
export async function bespokeSettings(env) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'bespoke'").first();
  const S = r ? JSON.parse(r.value) : {};
  return { enabled: S.enabled !== false, standard_price: Number(S.standard_price) || 0, designer_price: Number(S.designer_price) || 0, standard_includes: S.standard_includes || [], designer_includes: S.designer_includes || [], max_suits: Math.min(Number(S.max_suits) || 10, 10) };
}
export async function designs(env, all = false) {
  const rows = (await env.DB.prepare(`SELECT id, kind, name, description, art, image_id, active, sort FROM tailoring_designs ${all ? '' : 'WHERE active = 1'} ORDER BY kind, sort, id`).all()).results;
  return rows.map(d => ({ ...d, image: d.image_id ? `/api/img/${d.image_id}-800.webp` : '' }));
}

/* ---------- who is asking ---------- */
const ipHash = async (env, req) => (await sha(await salt(env) + (req.headers.get('cf-connecting-ip') || 'local'))).slice(0, 16);
const event = (env, accId, uid, kind, detail, ip = '') => env.DB.prepare('INSERT INTO account_events (account_id, uid, kind, detail, ip_hash) VALUES (?, ?, ?, ?, ?)').bind(accId, uid, kind, text(detail, 300), ip);

async function caller(req, env) {
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ')) throw new Bad(401, 'Sign in to continue.');
  let tok;
  try { tok = await verifyIdToken(h.slice(7), env, req.url); }
  catch (e) {
    if (e.status === 401 && await tooMany(env, req, 'acct-bad', 30, 15) === true) throw new Bad(429, 'Too many failed sign-in checks. Wait 15 minutes.');
    throw e;
  }
  const acc = await env.DB.prepare('SELECT * FROM accounts WHERE uid = ?').bind(tok.uid).first();
  if (acc) {
    if (acc.status === 'suspended') {
      await event(env, acc.id, tok.uid, 'refused', 'Suspended account tried ' + new URL(req.url).pathname, await ipHash(env, req)).run();
      throw Object.assign(new Bad(403, 'This account is suspended. Contact ENZO on WhatsApp.'), { suspended: true });
    }
    // a staff "sign out everywhere" refuses every sign-in made before it
    if (acc.tokens_valid_after && tok.auth_time * 1000 < Date.parse(acc.tokens_valid_after.replace(' ', 'T') + 'Z')) throw Object.assign(new Bad(401, 'Please sign in again.'), { revoked: true });
  }
  return { tok, acc };
}
const need = acc => { if (!acc) throw new Bad(409, 'Finish creating your account first.'); return acc; };

/* ---------- public bespoke catalogue (no sign-in): prices, designs and fabric that can be stitched ---------- */
export async function bespokePublic(env) {
  const [S, D, list, SS] = await Promise.all([bespokeSettings(env), designs(env), catalogue(env), getSettings(env)]);
  return {
    ...S, designs: D.map(({ active, sort, image_id, ...d }) => d),
    fabrics: list.filter(p => p.status_sale === 'available' && suitsLeft(p, SS) > 0).map(p => ({ slug: p.slug, code: p.code, title: p.title, article: p.article || p.quality, colour: p.colour, colour_hex: p.colour_hex, grade: p.grade || '', price: p.price_pkr, max: Math.min(suitsLeft(p, SS), S.max_suits), image: p.images[0] ? (p.images[0].small || p.images[0].src) : '' }))
  };
}

async function quoteBespoke(env, b) {
  const S = await bespokeSettings(env);
  if (!S.enabled) throw new Bad(409, 'ENZO Bespoke is not taking orders right now.');
  const pkg = b.package === 'designer' ? 'designer' : b.package === 'standard' ? 'standard' : null;
  if (!pkg) throw new Bad(400, 'Choose standard or designer tailoring.');
  const suits = Math.round(Number(b.suits));
  if (!(suits >= 1 && suits <= S.max_suits)) throw new Bad(400, `Choose between 1 and ${S.max_suits} suits.`);
  const p = await env.DB.prepare("SELECT * FROM products WHERE slug = ? AND status = 'active' AND visible = 1").bind(text(b.fabric, 80)).first();
  if (!p) throw new Bad(409, 'That fabric is no longer on sale. Choose another.');
  const left = suitsLeft(p, await getSettings(env));
  if (left < suits) throw new Bad(409, left ? `Only enough ${p.title} for ${left} ${left === 1 ? 'suit' : 'suits'} is in stock.` : `${p.title} is out of stock. Choose another fabric.`);
  const price = pkg === 'designer' ? S.designer_price : S.standard_price;
  const tailoring = price * suits, fabric = p.price_pkr * suits, other = 0;
  return { S, p, pkg, suits, price, tailoring, fabric, other, total: tailoring + fabric + other };
}

/* ---------- routes ---------- */
export async function accountApi(req, env, path) {
  const m = req.method, DB = env.DB;
  if (path === '/api/account/config' && m === 'GET') return json({ project: !!env.FIREBASE_PROJECT_ID });
  if (path === '/api/account/bespoke/catalogue' && m === 'GET') return json(await bespokePublic(env), 200, { 'cache-control': 'public, max-age=30' });

  const { tok, acc } = await caller(req, env);
  const ip = await ipHash(env, req);
  let x;

  /* account */
  if (path === '/api/account/me' && m === 'GET') {
    if (!acc) return json({ exists: false, email: tok.email, name: tok.name });
    const last = acc.last_login_at ? Date.parse(acc.last_login_at.replace(' ', 'T') + 'Z') : 0;
    const s = [DB.prepare("UPDATE accounts SET email = ?, email_verified = ?, sign_in = ?, last_login_at = datetime(?, 'unixepoch') WHERE id = ?").bind(tok.email || acc.email, tok.email_verified ? 1 : 0, tok.provider, Math.max(tok.auth_time, Math.floor(last / 1000)), acc.id)];
    if (tok.auth_time * 1000 > last) s.push(event(env, acc.id, tok.uid, 'signin', tok.provider, ip));
    await DB.batch(s);
    return json({ exists: true, account: await accountOut(env, acc.id) });
  }
  if (path === '/api/account/register' && m === 'POST') {
    if (await tooMany(env, req, 'register', 10, 60) === true) throw new Bad(429, 'Too many sign-ups from this connection. Try again later.');
    const b = await body(req, 4000), f = profileInput(b, tok);
    // INSERT OR IGNORE: registering twice (double click, two tabs) keeps one account and one ENZO number
    const ins = await DB.prepare('INSERT OR IGNORE INTO accounts (uid, email, email_verified, sign_in, name, phone, city, category, business_name, business_address, news_ok, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))')
      .bind(tok.uid, tok.email, tok.email_verified ? 1 : 0, tok.provider, f.name, f.phone, f.city, f.category, f.business_name, f.business_address, f.news_ok).run();
    const a = await DB.prepare('SELECT id, name, customer_no, created_at FROM accounts WHERE uid = ?').bind(tok.uid).first();
    if (ins.meta.changes === 1) await DB.batch([
      event(env, a.id, tok.uid, 'registered', tok.provider, ip),
      notifyStmt(env, 'account', `New customer account ${a.customer_no}`, `${f.name}${f.city ? ', ' + f.city : ''} (${CATEGORIES[f.category]})`, `#/accounts/${a.id}`),
      DB.prepare('INSERT INTO account_notes (account_id, title, body, link) VALUES (?, ?, ?, ?)').bind(a.id, 'Welcome to ENZO', `Your customer number is ${a.customer_no}. Save your measurements once and use them for every bespoke order.`, '/account/#bespoke')
    ]);
    return json({ exists: true, account: await accountOut(env, a.id) });
  }
  const me = need(acc);
  if (path.startsWith('/api/account/rewards')) { const r = await customerRewards(req, env, path, m, me, body); if (r) return r; }

  if (path === '/api/account/profile' && m === 'PUT') {
    const f = profileInput(await body(req, 4000), tok);
    await DB.batch([
      DB.prepare("UPDATE accounts SET name = ?, phone = ?, city = ?, category = ?, business_name = ?, business_address = ?, news_ok = ?, updated_at = datetime('now') WHERE id = ?").bind(f.name, f.phone, f.city, f.category, f.business_name, f.business_address, f.news_ok, me.id),
      event(env, me.id, tok.uid, 'profile', 'Updated profile', ip)
    ]);
    return json({ account: await accountOut(env, me.id) });
  }
  if (path === '/api/account/overview' && m === 'GET') return json(await overview(env, me));

  /* addresses */
  if (path === '/api/account/addresses' && m === 'GET') return json((await DB.prepare('SELECT id, label, name, phone, city, address, is_default FROM account_addresses WHERE account_id = ? ORDER BY is_default DESC, id').bind(me.id).all()).results);
  if (path === '/api/account/addresses' && m === 'POST') {
    const a = addressInput(await body(req));
    const n = await DB.prepare('SELECT COUNT(*) AS n FROM account_addresses WHERE account_id = ?').bind(me.id).first();
    if (n.n >= 10) throw new Bad(400, 'You can save up to 10 addresses.');
    const s = [];
    if (a.is_default || !n.n) s.push(DB.prepare('UPDATE account_addresses SET is_default = 0 WHERE account_id = ?').bind(me.id));
    s.push(DB.prepare('INSERT INTO account_addresses (account_id, label, name, phone, city, address, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(me.id, a.label, a.name, a.phone, a.city, a.address, a.is_default || !n.n ? 1 : 0));
    await DB.batch(s);
    return json({ ok: true });
  }
  if ((x = path.match(/^\/api\/account\/addresses\/(\d+)$/))) {
    const id = Number(x[1]);
    if (!(await DB.prepare('SELECT 1 FROM account_addresses WHERE id = ? AND account_id = ?').bind(id, me.id).first())) throw new Bad(404, 'Not found.');
    if (m === 'DELETE') { await DB.prepare('DELETE FROM account_addresses WHERE id = ? AND account_id = ?').bind(id, me.id).run(); return json({ ok: true }); }
    if (m === 'PUT') {
      const a = addressInput(await body(req));
      await DB.batch([
        ...(a.is_default ? [DB.prepare('UPDATE account_addresses SET is_default = 0 WHERE account_id = ?').bind(me.id)] : []),
        DB.prepare('UPDATE account_addresses SET label = ?, name = ?, phone = ?, city = ?, address = ?, is_default = CASE WHEN ? THEN 1 ELSE is_default END WHERE id = ? AND account_id = ?').bind(a.label, a.name, a.phone, a.city, a.address, a.is_default, id, me.id)
      ]);
      return json({ ok: true });
    }
  }

  /* saved fabric and collections */
  if (path === '/api/account/saved' && m === 'GET') return json((await DB.prepare('SELECT list, slug, created_at FROM saved_items WHERE account_id = ? ORDER BY created_at DESC').bind(me.id).all()).results);
  if (path === '/api/account/saved' && (m === 'POST' || m === 'DELETE')) {
    const b = await body(req), slug = text(b.slug, 80), list = text(b.list, 40) || 'Saved';
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) throw new Bad(400, 'Unknown product.');
    if (m === 'DELETE') { await DB.prepare('DELETE FROM saved_items WHERE account_id = ? AND slug = ? AND list = ?').bind(me.id, slug, list).run(); return json({ ok: true }); }
    if (!(await DB.prepare('SELECT 1 FROM products WHERE slug = ?').bind(slug).first())) throw new Bad(404, 'Unknown product.');
    const n = await DB.prepare('SELECT COUNT(*) AS n FROM saved_items WHERE account_id = ?').bind(me.id).first();
    if (n.n >= 200) throw new Bad(400, 'You can save up to 200 items.');
    await DB.prepare('INSERT OR IGNORE INTO saved_items (account_id, list, slug) VALUES (?, ?, ?)').bind(me.id, list, slug).run();
    return json({ ok: true });
  }

  /* notifications */
  if (path === '/api/account/notifications' && m === 'GET') return json((await DB.prepare('SELECT id, at, title, body, link, read FROM account_notes WHERE account_id = ? ORDER BY id DESC LIMIT 50').bind(me.id).all()).results);
  if (path === '/api/account/notifications/read' && m === 'POST') { await DB.prepare('UPDATE account_notes SET read = 1 WHERE account_id = ?').bind(me.id).run(); return json({ ok: true }); }

  /* measurement profiles */
  if (path === '/api/account/profiles' && m === 'GET') return json((await DB.prepare('SELECT * FROM measurement_profiles WHERE account_id = ? AND deleted = 0 ORDER BY updated_at DESC').bind(me.id).all()).results.map(profileOut));
  if (path === '/api/account/profiles' && m === 'POST') {
    const f = profileFields(await body(req));
    const n = await DB.prepare('SELECT COUNT(*) AS n FROM measurement_profiles WHERE account_id = ? AND deleted = 0').bind(me.id).first();
    if (n.n >= 20) throw new Bad(400, 'You can keep up to 20 measurement profiles. Delete one you no longer use.');
    const r = await DB.prepare('INSERT INTO measurement_profiles (account_id, name, method, unit, vals, fit, prefs, complete) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *')
      .bind(me.id, f.name, f.method, f.unit, JSON.stringify(f.vals), f.fit, JSON.stringify(f.prefs), f.complete).first();
    return json(profileOut(r));
  }
  if ((x = path.match(/^\/api\/account\/profiles\/(\d+)$/))) {
    const id = Number(x[1]);
    const own = await DB.prepare('SELECT id FROM measurement_profiles WHERE id = ? AND account_id = ? AND deleted = 0').bind(id, me.id).first();
    if (!own) throw new Bad(404, 'That profile does not exist.');
    if (m === 'GET') return json(profileOut(await DB.prepare('SELECT * FROM measurement_profiles WHERE id = ?').bind(id).first()));
    if (m === 'DELETE') { await DB.prepare("UPDATE measurement_profiles SET deleted = 1, updated_at = datetime('now') WHERE id = ? AND account_id = ?").bind(id, me.id).run(); return json({ ok: true }); }
    if (m === 'PUT') {
      const f = profileFields(await body(req));
      // orders keep their own copy, so editing a profile never changes an order already placed
      const r = await DB.prepare("UPDATE measurement_profiles SET name = ?, method = ?, unit = ?, vals = ?, fit = ?, prefs = ?, complete = ?, updated_at = datetime('now') WHERE id = ? AND account_id = ? RETURNING *")
        .bind(f.name, f.method, f.unit, JSON.stringify(f.vals), f.fit, JSON.stringify(f.prefs), f.complete, id, me.id).first();
      return json(profileOut(r));
    }
  }

  /* bespoke orders */
  if (path === '/api/account/bespoke/quote' && m === 'POST') {
    const q = await quoteBespoke(env, await body(req));
    return json({ package: q.pkg, suits: q.suits, package_price: q.price, tailoring_total: q.tailoring, fabric_price: q.p.price_pkr, fabric_total: q.fabric, other_charges: q.other, total: q.total, fabric: { slug: q.p.slug, title: q.p.title } });
  }
  if (path === '/api/account/bespoke/orders' && m === 'GET') {
    const rows = (await DB.prepare('SELECT id, ref, status, fabric, suits, package, total, paid_amount, created_at, updated_at FROM tailoring_orders WHERE account_id = ? ORDER BY id DESC LIMIT 100').bind(me.id).all()).results;
    return json(rows.map(r => ({ ...r, fabric: JSON.parse(r.fabric), status_label: T_STATUS[r.status] })));
  }
  if ((x = path.match(/^\/api\/account\/bespoke\/orders\/(BSP-[A-Z0-9-]{6,20})$/)) && m === 'GET') {
    const o = await DB.prepare('SELECT * FROM tailoring_orders WHERE ref = ? AND account_id = ?').bind(x[1], me.id).first();
    if (!o) throw new Bad(404, 'Order not found.');
    const ev = (await DB.prepare('SELECT at, status, text FROM tailoring_events WHERE order_id = ? AND public = 1 ORDER BY id').bind(o.id).all()).results;
    const { internal_notes, tailor, request_key, account_id, product_id, profile_id, fabric_allocated, ...pub } = o;
    for (const k of ['fabric', 'measurements', 'customer']) pub[k] = JSON.parse(pub[k]);
    for (const k of ['collar', 'sleeve']) pub[k] = pub[k] ? JSON.parse(pub[k]) : null;
    return json({ ...pub, status_label: T_STATUS[o.status], events: ev });
  }
  if (path === '/api/account/bespoke/orders' && m === 'POST') return placeBespoke(req, env, me, tok, ip);

  throw new Bad(404, 'Not found.');
}

function profileInput(b, tok) {
  const name = text(b.name, 80) || tok.name, phone = text(b.phone, 20), city = text(b.city, 60);
  if (name.length < 2) throw new Bad(400, 'Enter your full name.');
  if (phone && !/^[+0-9][0-9\s-]{8,18}$/.test(phone)) throw new Bad(400, 'Enter a valid mobile number, for example 0312 6418414.');
  const category = Object.hasOwn(CATEGORIES, b.category) ? b.category : 'individual';
  return { name, phone, city, category, business_name: text(b.business_name, 120), business_address: longText(b.business_address, 400), news_ok: b.news_ok ? 1 : 0 };
}
function addressInput(b) {
  const a = { label: text(b.label, 40), name: text(b.name, 80), phone: text(b.phone, 20), city: text(b.city, 60), address: longText(b.address, 400), is_default: b.is_default ? 1 : 0 };
  if (a.address.length < 5 || a.city.length < 2) throw new Bad(400, 'Enter the address and city.');
  if (a.phone && !/^[+0-9][0-9\s-]{8,18}$/.test(a.phone)) throw new Bad(400, 'Enter a valid phone number.');
  return a;
}
async function accountOut(env, id) {
  const a = await env.DB.prepare('SELECT id, uid, customer_no, email, email_verified, name, phone, city, category, business_name, business_address, news_ok, tier, points, created_at FROM accounts WHERE id = ?').bind(id).first();
  return { ...a, category_label: CATEGORIES[a.category], email_verified: !!a.email_verified, news_ok: !!a.news_ok };
}

async function overview(env, me) {
  const DB = env.DB;
  const [orders, bespoke, profiles, saved, notes, mem] = await DB.batch([
    DB.prepare('SELECT o.id, o.ref, o.status, o.total, o.paid_amount, o.refunded, o.created_at, (SELECT json_group_array(json_object(\'title\', title, \'colour\', colour, \'article\', article, \'qty\', qty, \'unit\', unit, \'slug\', (SELECT slug FROM products WHERE id = oi.product_id))) FROM order_items oi WHERE oi.order_id = o.id) AS items FROM orders o WHERE o.account_id = ? ORDER BY o.id DESC LIMIT 50').bind(me.id),
    DB.prepare('SELECT ref, status, fabric, suits, package, total, created_at FROM tailoring_orders WHERE account_id = ? ORDER BY id DESC LIMIT 50').bind(me.id),
    DB.prepare('SELECT id, name, complete, updated_at FROM measurement_profiles WHERE account_id = ? AND deleted = 0 ORDER BY updated_at DESC').bind(me.id),
    DB.prepare('SELECT list, slug FROM saved_items WHERE account_id = ? ORDER BY created_at DESC').bind(me.id),
    DB.prepare('SELECT COUNT(*) AS n FROM account_notes WHERE account_id = ? AND read = 0').bind(me.id),
    DB.prepare("SELECT value FROM settings WHERE key = 'membership'")
  ]);
  const membership = mem.results[0] ? JSON.parse(mem.results[0].value) : { enabled: false };
  return {
    account: await accountOut(env, me.id),
    orders: orders.results.map(o => ({ ...o, items: JSON.parse(o.items || '[]'), paid: o.paid_amount - (o.refunded || 0) >= o.total })),
    bespoke: bespoke.results.map(o => ({ ...o, fabric: JSON.parse(o.fabric), status_label: T_STATUS[o.status] })),
    profiles: profiles.results, saved: saved.results, unread: notes.results[0].n,
    membership: membership.enabled ? { enabled: true, tier: (membership.tiers || []).find(t => t.key === me.tier) || null, points: me.points } : { enabled: false }
  };
}

async function placeBespoke(req, env, me, tok, ip) {
  const DB = env.DB, b = await body(req, 20000);
  const key = text(b.request_key, 64);
  if (!/^[A-Za-z0-9-]{16,64}$/.test(key)) throw new Bad(400, 'Refresh the page and try again.');
  const dup = await DB.prepare('SELECT ref FROM tailoring_orders WHERE account_id = ? AND request_key = ?').bind(me.id, key).first();
  if (dup) return json({ ref: dup.ref, repeated: true });
  if (await tooMany(env, req, 'bespoke', 10, 60) === true) throw new Bad(429, 'Too many orders in an hour. Message us on WhatsApp.');
  if (!me.phone) throw new Bad(400, 'Add your mobile number in My profile, so the tailor can reach you.');

  const q = await quoteBespoke(env, b);
  // measurements: the saved profile's values are copied as they are now
  const prof = await DB.prepare('SELECT * FROM measurement_profiles WHERE id = ? AND account_id = ? AND deleted = 0').bind(Number(b.profile_id) || 0, me.id).first();
  if (!prof) throw new Bad(400, 'Choose a saved measurement profile.');
  const vals = cleanMeasurements(JSON.parse(prof.vals), prof.unit);
  const missing = M.fields.filter(f => vals[f.id] == null);
  if (missing.length) throw new Bad(400, `Finish these measurements first: ${missing.slice(0, 6).map(f => f.label + ' (' + f.piece + ')').join(', ')}${missing.length > 6 ? ' and ' + (missing.length - 6) + ' more' : ''}.`);
  let collar = '', sleeve = '';
  if (q.pkg === 'designer') {
    const D = await designs(env), pick = (kind, id) => D.find(d => d.kind === kind && d.id === Number(id));
    const c = pick('collar', b.collar_id), s = pick('sleeve', b.sleeve_id);
    if (!c || !s) throw new Bad(400, 'Choose a collar and a sleeve design.');
    collar = JSON.stringify({ id: c.id, name: c.name, description: c.description, art: c.art, image: c.image });
    sleeve = JSON.stringify({ id: s.id, name: s.name, description: s.description, art: s.art, image: s.image });
  }
  const addr = b.address_id ? await DB.prepare('SELECT * FROM account_addresses WHERE id = ? AND account_id = ?').bind(Number(b.address_id), me.id).first() : null;
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const ref = `BSP-${String(d.getUTCFullYear()).slice(2)}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}-` + [...crypto.getRandomValues(new Uint8Array(4))].map(v => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[v % 32]).join('');
  const snap = {
    fabric: { code: q.p.code, slug: q.p.slug, title: q.p.title, article: q.p.article || q.p.quality, colour: q.p.colour, colour_hex: q.p.colour_hex, grade: q.p.grade || '', price: q.p.price_pkr, metres_per_suit: q.p.length_m || null },
    measurements: { profile: prof.name, method: prof.method, unit: prof.unit, vals, fit: prof.fit, prefs: JSON.parse(prof.prefs), copied_at: new Date().toISOString() },
    customer: { customer_no: me.customer_no, name: me.name, phone: me.phone, email: me.email, city: addr ? addr.city : me.city, address: addr ? addr.address : '', delivery_name: addr ? addr.name : '', delivery_phone: addr ? addr.phone : '' }
  };
  const OID = '(SELECT id FROM tailoring_orders WHERE ref = ?)';
  try {
    await DB.batch([
      DB.prepare('INSERT INTO tailoring_orders (ref, account_id, request_key, product_id, fabric, suits, package, package_price, tailoring_total, fabric_total, other_charges, total, measurements, profile_id, collar, sleeve, customer, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(ref, me.id, key, q.p.id, JSON.stringify(snap.fabric), q.suits, q.pkg, q.price, q.tailoring, q.fabric, q.other, q.total, JSON.stringify(snap.measurements), prof.id, collar, sleeve, JSON.stringify(snap.customer), longText(b.note, 1000)),
      DB.prepare(`INSERT INTO tailoring_events (order_id, status, text, user) VALUES (${OID}, 'received', 'Order received. ENZO will check the fabric and your measurements, then confirm on WhatsApp.', 'website')`).bind(ref),
      DB.prepare('INSERT INTO account_notes (account_id, title, body, link) VALUES (?, ?, ?, ?)').bind(me.id, `Bespoke order ${ref} received`, `${q.suits} × ${q.p.title}, ${q.pkg} tailoring. Total ${money(q.total)}. We will confirm on WhatsApp.`, `/account/#bespoke/${ref}`),
      notifyStmt(env, 'bespoke', `New bespoke order ${ref}`, `${me.name} (${me.customer_no}): ${q.suits} × ${q.p.title}, ${q.pkg}, ${money(q.total)}`, `#/bespoke/${ref}`),
      event(env, me.id, tok.uid, 'bespoke', 'Placed ' + ref, ip)
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) { const again = await DB.prepare('SELECT ref FROM tailoring_orders WHERE account_id = ? AND request_key = ?').bind(me.id, key).first(); if (again) return json({ ref: again.ref, repeated: true }); }
    throw e;
  }
  return json({ ref, total: q.total, tailoring_total: q.tailoring, fabric_total: q.fabric, suits: q.suits, package: q.pkg });
}

/* ---------- reservations need an account (settings key "checkout", edited in Delivery & payment) ---------- */
export async function checkoutSettings(env) {
  try { const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'checkout'").first(); const c = r ? JSON.parse(r.value) : {}; return { require_account: c.require_account !== false, require_verified: c.require_verified !== false }; }
  catch { return { require_account: false, require_verified: false }; }   // before the v4 database change
}
// Who is placing this order: { id, verified, phone } for a signed-in active account, or a reason it is missing.
export async function orderAccount(req, env) {
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ') || !env.FIREBASE_PROJECT_ID) return { reason: 'account' };
  try {
    const t = await verifyIdToken(h.slice(7), env, req.url);
    const a = await env.DB.prepare('SELECT id, status, phone, tokens_valid_after FROM accounts WHERE uid = ?').bind(t.uid).first();
    if (!a) return { reason: 'account' };
    if (a.status !== 'active') return { reason: 'suspended' };
    if (a.tokens_valid_after && t.auth_time * 1000 < Date.parse(a.tokens_valid_after.replace(' ', 'T') + 'Z')) return { reason: 'account' };
    return { id: a.id, verified: t.email_verified, phone: a.phone };
  } catch { return { reason: 'account' }; }
}
export const accountIdFor = async (req, env) => (await orderAccount(req, env)).id || null;
