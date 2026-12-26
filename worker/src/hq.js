/* ENZO HQ: customer accounts, ENZO Bespoke, tailoring settings, system health and security.
   Part of the existing admin at /secure-admin-portal. Every route checks the staff member's
   permission on the server, and every change is written to the audit log in the same transaction. */
import { Bad, json, text, longText, int, body, csv, esc, money, auditStmt, need, can, getSettings, metreMode, pieceLen, takeStmts } from './lib.js';
import { ensureStock } from './stock.js';
import { CATEGORIES, T_STATUS, FIELDS, designs, bespokeSettings, cleanMeasurements, checkoutSettings } from './account.js';
import { saveImage } from './admin.js';
import { hqRewards, membershipSettings } from './rewards.js';
import M from '../../data/measurements.json';

const FLOW = ['received', 'verifying', 'allocated', 'cutting', 'stitching', 'qc', 'ready', 'dispatched', 'delivered'];
const PAGE = 50;
const note = (env, accId, title, bodyText, link) => env.DB.prepare('INSERT INTO account_notes (account_id, title, body, link) VALUES (?, ?, ?, ?)').bind(accId, title, bodyText, link);
const accEvent = (env, accId, kind, detail) => env.DB.prepare("INSERT INTO account_events (account_id, kind, detail) VALUES (?, ?, ?)").bind(accId, kind, text(detail, 300));
const nowSql = "datetime('now')";

export async function hqApi(req, env, route, m, user) {
  const DB = env.DB, url = new URL(req.url), q = url.searchParams, A = (...a) => auditStmt(env, user, ...a);
  let x;

  /* ================= customer accounts ================= */
  if ((route === '/accounts' || route === '/accounts.csv') && m === 'GET') {
    need(user, route.endsWith('.csv') ? 'accounts.export' : 'accounts');
    const where = [], args = [];
    if (q.get('status') === 'active' || q.get('status') === 'suspended') { where.push('a.status = ?'); args.push(q.get('status')); }
    if (q.get('verified') === '0' || q.get('verified') === '1') { where.push('a.email_verified = ?'); args.push(Number(q.get('verified'))); }
    if (Object.hasOwn(CATEGORIES, q.get('category') || '')) { where.push('a.category = ?'); args.push(q.get('category')); }
    const s = text(q.get('q'), 80);
    if (s) { where.push("(a.name LIKE ?1x OR a.email LIKE ?1x OR a.phone LIKE ?1x OR ('ENZO-' || printf('%06d', a.id)) LIKE ?1x OR a.uid = ?2x OR a.business_name LIKE ?1x)".replace(/\?1x/g, '?').replace(/\?2x/g, '?')); args.push(`%${s}%`, `%${s}%`, `%${/^[\d\s+()-]+$/.test(s) ? s.replace(/\D/g, '') || s : s}%`, `%${s.toUpperCase()}%`, s, `%${s}%`); }
    const sorts = { new: 'a.id DESC', old: 'a.id', name: 'a.name COLLATE NOCASE', login: 'a.last_login_at DESC', spent: 'paid DESC' };
    const order = sorts[q.get('sort')] || sorts.new;
    const page = Math.max(1, Math.round(Number(q.get('page')) || 1));
    const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const sql = `SELECT a.id, a.uid, a.customer_no, a.name, a.email, a.email_verified, a.phone, a.city, a.category, a.business_name, a.status, a.tier, a.points, a.created_at, a.last_login_at,
      (SELECT COUNT(*) FROM orders o WHERE o.account_id = a.id AND o.status != 'cancelled') + (SELECT COUNT(*) FROM tailoring_orders t WHERE t.account_id = a.id AND t.status != 'cancelled') AS orders,
      (SELECT COALESCE(SUM(o.paid_amount - o.refunded), 0) FROM orders o WHERE o.account_id = a.id) + (SELECT COALESCE(SUM(t.paid_amount), 0) FROM tailoring_orders t WHERE t.account_id = a.id) AS paid,
      (SELECT COUNT(*) FROM tailoring_orders t WHERE t.account_id = a.id AND t.status NOT IN ('delivered', 'cancelled')) AS active_bespoke
      FROM accounts a ${W} ORDER BY ${order}`;
    if (route.endsWith('.csv')) {
      const rows = (await DB.prepare(sql + ' LIMIT 20000').bind(...args).all()).results;
      await A('Exported customer accounts', 'account', '', `${rows.length} rows${s ? ', search ' + s : ''}`).run();
      return csv(rows.map(r => ({ ...r, category: CATEGORIES[r.category], email_verified: r.email_verified ? 'yes' : 'no' })), ['customer_no', 'name', 'email', 'email_verified', 'phone', 'city', 'category', 'business_name', 'status', 'tier', 'points', 'orders', 'paid', 'active_bespoke', 'created_at', 'last_login_at', 'uid'], 'enzo-customer-accounts');
    }
    const [rows, n, k] = await DB.batch([
      DB.prepare(sql + ` LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`).bind(...args),
      DB.prepare(`SELECT COUNT(*) AS n FROM accounts a ${W}`).bind(...args),
      DB.prepare("SELECT COUNT(*) AS total, SUM(status = 'suspended') AS suspended, SUM(email_verified = 0) AS unverified, SUM(created_at >= datetime('now', '-7 days')) AS new7 FROM accounts")
    ]);
    return json({ rows: rows.results.map(r => ({ ...r, category_label: CATEGORIES[r.category] })), total: n.results[0].n, page, pages: Math.max(1, Math.ceil(n.results[0].n / PAGE)), counts: k.results[0], categories: CATEGORIES });
  }
  if ((x = route.match(/^\/accounts\/(\d+)(?:\/(suspend|reactivate|revoke|points|notify|reset))?$/))) {
    const id = Number(x[1]), act = x[2];
    const a = await DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first();
    if (!a) throw new Bad(404, 'That account does not exist.');
    const who = `${a.customer_no} ${a.name}`;
    if (!act && m === 'GET') {
      need(user, 'accounts');
      const seeM = can(user, 'measurements');
      const [addr, orders, bsp, profs, ev, saved, pts] = await DB.batch([
        DB.prepare('SELECT * FROM account_addresses WHERE account_id = ? ORDER BY is_default DESC, id').bind(id),
        DB.prepare('SELECT id, ref, status, total, paid_amount, refunded, created_at FROM orders WHERE account_id = ? ORDER BY id DESC LIMIT 100').bind(id),
        DB.prepare('SELECT id, ref, status, fabric, suits, package, total, paid_amount, created_at FROM tailoring_orders WHERE account_id = ? ORDER BY id DESC LIMIT 100').bind(id),
        DB.prepare('SELECT id, name, method, unit, vals, fit, prefs, complete, updated_at FROM measurement_profiles WHERE account_id = ? AND deleted = 0 ORDER BY updated_at DESC').bind(id),
        DB.prepare('SELECT at, kind, detail FROM account_events WHERE account_id = ? ORDER BY id DESC LIMIT 60').bind(id),
        DB.prepare('SELECT list, slug, created_at FROM saved_items WHERE account_id = ? ORDER BY created_at DESC LIMIT 100').bind(id),
        DB.prepare('SELECT at, points, reason, user FROM points_ledger WHERE account_id = ? ORDER BY id DESC LIMIT 50').bind(id)
      ]);
      let vouchers = [];
      try { vouchers = (await DB.prepare('SELECT id, code, kind, name, partner_code, value_pkr, cost_points, status, order_ref, issued_at, expires_at FROM vouchers WHERE account_id = ? ORDER BY id DESC LIMIT 50').bind(id).all()).results; } catch { vouchers = []; }
      const MS = await membershipSettings(env);
      if (seeM) await A('Viewed measurements', 'account', id, who).run();
      return json({
        account: { ...a, category_label: CATEGORIES[a.category] }, addresses: addr.results, orders: orders.results,
        bespoke: bsp.results.map(o => ({ ...o, fabric: JSON.parse(o.fabric), status_label: T_STATUS[o.status] })),
        profiles: profs.results.map(p => ({ id: p.id, name: p.name, method: p.method, unit: p.unit, fit: p.fit, complete: !!p.complete, updated_at: p.updated_at, ...(seeM ? { vals: JSON.parse(p.vals), prefs: JSON.parse(p.prefs) } : {}) })),
        measurements_hidden: !seeM, events: ev.results, saved: saved.results, points: pts.results, vouchers, tiers: MS.tiers,
        can: { manage: can(user, 'accounts.manage'), membership: can(user, 'membership') }, categories: CATEGORIES, reset_ready: !!env.FIREBASE_API_KEY
      });
    }
    if (!act && m === 'PUT') {
      need(user, 'accounts.manage');
      const b = await body(req);
      const f = { name: text(b.name, 80) || a.name, phone: text(b.phone, 20), city: text(b.city, 60), category: Object.hasOwn(CATEGORIES, b.category) ? b.category : a.category, business_name: text(b.business_name, 120), business_address: longText(b.business_address, 400), notes: longText(b.notes, 2000) };
      if (f.phone && !/^[+0-9][0-9\s-]{8,18}$/.test(f.phone)) throw new Bad(400, 'Enter a valid phone number.');
      const changed = Object.keys(f).filter(k => String(f[k]) !== String(a[k] ?? ''));
      if (!changed.length) return json({ ok: true });
      await DB.batch([
        DB.prepare(`UPDATE accounts SET name = ?, phone = ?, city = ?, category = ?, business_name = ?, business_address = ?, notes = ?, updated_at = ${nowSql} WHERE id = ?`).bind(f.name, f.phone, f.city, f.category, f.business_name, f.business_address, f.notes, id),
        accEvent(env, id, 'profile', 'Changed by ENZO staff: ' + changed.join(', ')),
        A('Changed customer account', 'account', id, `${who}: ${changed.map(k => k === 'notes' ? 'notes' : `${k} "${a[k] ?? ''}" → "${f[k]}"`).join('; ')}`)
      ]);
      return json({ ok: true });
    }
    if (m !== 'POST') throw new Bad(405, 'Not allowed.');
    const b = await body(req);
    if (act === 'suspend') {
      need(user, 'accounts.manage');
      const reason = text(b.reason, 200);
      if (reason.length < 3) throw new Bad(400, 'Give a reason. It is kept in the audit log.');
      if (a.status === 'suspended') throw new Bad(409, 'This account is already suspended.');
      // suspension blocks every account request at once; their current sign-ins are also ended
      await DB.batch([
        DB.prepare(`UPDATE accounts SET status = 'suspended', suspended_reason = ?, tokens_valid_after = ${nowSql}, updated_at = ${nowSql} WHERE id = ?`).bind(reason, id),
        accEvent(env, id, 'suspended', reason), A('Suspended customer account', 'account', id, `${who}: ${reason}`)
      ]);
      return json({ ok: true });
    }
    if (act === 'reactivate') {
      need(user, 'accounts.manage');
      if (a.status !== 'suspended') throw new Bad(409, 'This account is not suspended.');
      await DB.batch([
        DB.prepare(`UPDATE accounts SET status = 'active', suspended_reason = '', updated_at = ${nowSql} WHERE id = ?`).bind(id),
        accEvent(env, id, 'reactivated', text(b.reason, 200)), A('Reactivated customer account', 'account', id, `${who}${b.reason ? ': ' + text(b.reason, 200) : ''}`)
      ]);
      return json({ ok: true });
    }
    if (act === 'revoke') {
      need(user, 'accounts.manage');
      await DB.batch([
        DB.prepare(`UPDATE accounts SET tokens_valid_after = ${nowSql} WHERE id = ?`).bind(id),
        accEvent(env, id, 'revoked', 'Signed out on every device by ENZO staff'), A('Signed customer out everywhere', 'account', id, who)
      ]);
      return json({ ok: true });
    }
    if (act === 'reset') {
      need(user, 'accounts.manage');
      if (!a.email) throw new Bad(400, 'This account has no email address.');
      if (!env.FIREBASE_API_KEY) throw new Bad(503, 'Password reset emails are not set up yet (FIREBASE_API_KEY).');
      // Firebase emails the customer a reset link. Nobody at ENZO ever sees or sets the password.
      const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, { method: 'POST', headers: { 'content-type': 'application/json', referer: 'https://shop.enzolhr.com/' }, body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: a.email }) });
      await DB.batch([accEvent(env, id, 'reset', r.ok ? 'Password reset email sent by ENZO staff' : 'Reset email failed'), A('Sent password reset email', 'account', id, `${who}: ${r.ok ? 'sent' : 'failed ' + r.status}`)]);
      if (!r.ok) throw new Bad(502, 'Firebase refused the reset email (' + r.status + '). If the customer signs in with Google, they have no ENZO password.');
      return json({ ok: true });
    }
    if (act === 'points') {
      need(user, 'membership');
      const pts = b.points === '' || b.points == null ? 0 : int(b.points, -1000000, 1000000), reason = text(b.reason, 160);
      const tier = b.tier !== undefined ? text(b.tier, 30) : a.tier;
      if (tier && !(await membershipSettings(env)).tiers.some(t => t.key === tier)) throw new Bad(400, 'Choose a tier from the list. Add tiers in Membership first.');
      if (!pts && tier === a.tier) throw new Bad(400, 'Change the tier, or enter points to add or take away.');
      if (reason.length < 3) throw new Bad(400, 'Give a reason (kept in the points history).');
      if (a.points + pts < 0) throw new Bad(400, 'Points cannot go below zero.');
      await DB.batch([
        ...(pts ? [DB.prepare('INSERT INTO points_ledger (account_id, points, reason, user) VALUES (?, ?, ?, ?)').bind(id, pts, reason, user.username)] : []),
        DB.prepare('UPDATE accounts SET points = points + ?, tier = ? WHERE id = ?').bind(pts, tier, id),
        A(pts ? 'Changed loyalty points' : 'Changed membership tier', 'account', id, `${who}: ${pts > 0 ? '+' : ''}${pts} (${reason})${tier !== a.tier ? `, tier ${a.tier || 'none'} → ${tier || 'none'}` : ''}`)
      ]);
      return json({ ok: true });
    }
    if (act === 'notify') {
      need(user, 'accounts.manage');
      const title = text(b.title, 100), bodyText = longText(b.body, 600);
      if (title.length < 2) throw new Bad(400, 'Enter a title.');
      await DB.batch([note(env, id, title, bodyText, ''), A('Sent account message', 'account', id, `${who}: ${title}`)]);
      return json({ ok: true });
    }
  }

  /* ================= ENZO Bespoke ================= */
  if (route === '/bespoke' && m === 'GET') {
    need(user, 'bespoke');
    const where = [], args = [], st = q.get('status') || '';
    if (st === 'open') where.push("t.status NOT IN ('delivered', 'cancelled')");
    else if (T_STATUS[st]) { where.push('t.status = ?'); args.push(st); }
    const s = text(q.get('q'), 60);
    if (s) { where.push('(t.ref LIKE ? OR t.customer LIKE ? OR t.fabric LIKE ? OR t.tailor LIKE ?)'); args.push(...Array(4).fill(`%${s}%`)); }
    const [rows, counts] = await DB.batch([
      DB.prepare(`SELECT t.id, t.ref, t.status, t.fabric, t.suits, t.package, t.total, t.paid_amount, t.customer, t.tailor, t.created_at, t.updated_at FROM tailoring_orders t ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.id DESC LIMIT 300`).bind(...args),
      DB.prepare('SELECT status, COUNT(*) AS n FROM tailoring_orders GROUP BY status')
    ]);
    return json({ rows: rows.results.map(r => ({ ...r, fabric: JSON.parse(r.fabric), customer: JSON.parse(r.customer), status_label: T_STATUS[r.status] })), counts: Object.fromEntries(counts.results.map(c => [c.status, c.n])), statuses: T_STATUS, flow: FLOW });
  }
  if ((x = route.match(/^\/bespoke\/(BSP-[A-Z0-9-]{6,20})(?:\/(status|update|note|pay|charges|cancel))?$/))) {
    const o = await DB.prepare('SELECT * FROM tailoring_orders WHERE ref = ?').bind(x[1]).first();
    if (!o) throw new Bad(404, 'Bespoke order not found.');
    const act = x[2];
    if (!act && m === 'GET') {
      need(user, 'bespoke');
      const seeM = can(user, 'measurements');
      const [ev, acc, stock] = await DB.batch([
        DB.prepare('SELECT * FROM tailoring_events WHERE order_id = ? ORDER BY id').bind(o.id),
        DB.prepare('SELECT id, customer_no, name, phone, email, status FROM accounts WHERE id = ?').bind(o.account_id),
        DB.prepare('SELECT stock FROM products WHERE id = ?').bind(o.product_id || 0)
      ]);
      const out = { ...o };
      for (const k of ['fabric', 'measurements', 'customer']) out[k] = JSON.parse(out[k]);
      for (const k of ['collar', 'sleeve']) out[k] = out[k] ? JSON.parse(out[k]) : null;
      if (!seeM) out.measurements = { hidden: true, profile: out.measurements.profile };
      else await A('Viewed measurements', 'bespoke', o.ref, '').run();
      return json({ order: out, events: ev.results, account: acc.results[0] || null, stock: stock.results[0] ? stock.results[0].stock : null, statuses: T_STATUS, flow: FLOW, fields: seeM ? FIELDS.map(f => ({ id: f.id, piece: f.piece, label: f.label })) : [], can: { manage: can(user, 'bespoke.manage'), pay: can(user, 'bespoke.pay'), measurements: seeM } });
    }
    if (m !== 'POST') throw new Bad(405, 'Not allowed.');
    const b = await body(req), cust = JSON.parse(o.customer);
    const OID = o.id, label = `${o.ref} (${cust.name})`;
    if (act === 'status') {
      need(user, 'bespoke.manage');
      const to = String(b.status || ''), from = FLOW.indexOf(o.status), ti = FLOW.indexOf(to);
      if (o.status === 'cancelled' || o.status === 'delivered') throw new Bad(409, 'This order is closed.');
      if (ti <= from) throw new Bad(400, 'Orders only move forward. Choose a later stage.');
      const s = [];
      // fabric leaves stock when the order reaches "Fabric allocated" (or skips past it): one piece per suit.
      if (ti >= FLOW.indexOf('allocated') && !o.fabric_allocated) {
        if (!o.product_id) throw new Bad(409, 'The fabric product was deleted. Issue the fabric by hand in Stock issuance, then note it here.');
        // with metre stock, each suit takes one piece length of metres from the shade's pool
        const fab = await DB.prepare('SELECT length_m FROM products WHERE id = ?').bind(o.product_id).first(), metres = metreMode(await getSettings(env)) ? Math.round(o.suits * pieceLen(fab || {}) * 100) / 100 : 0;
        // metres come off the oldest lots, like a sale, so the bespoke order carries their cost and supplier
        if (metres) { await ensureStock(env); s.push(DB.prepare(`UPDATE products SET stock_m = ROUND(stock_m - ?, 2), updated_at = ${nowSql} WHERE id = ?`).bind(metres, o.product_id), ...takeStmts(env, o.product_id, metres, { kind: 'sale', tailoringId: OID, note: 'Bespoke ' + o.ref, user: user.username })); }
        else s.push(DB.prepare(`UPDATE products SET stock = stock - ?, updated_at = ${nowSql} WHERE id = ?`).bind(o.suits, o.product_id),
          DB.prepare("INSERT INTO stock_moves (product_id, kind, unit, qty, tailoring_id, note, user) VALUES (?, 'sale', 'piece', ?, ?, ?, ?)").bind(o.product_id, -o.suits, OID, 'Bespoke ' + o.ref, user.username));
        s.push(
          DB.prepare('UPDATE tailoring_orders SET fabric_allocated = ? WHERE id = ?').bind(o.suits, OID));
      }
      const msg = text(b.note, 300);
      s.push(DB.prepare(`UPDATE tailoring_orders SET status = ?, updated_at = ${nowSql} WHERE id = ?`).bind(to, OID),
        DB.prepare('INSERT INTO tailoring_events (order_id, status, text, user) VALUES (?, ?, ?, ?)').bind(OID, to, T_STATUS[to] + (msg ? '. ' + msg : ''), user.username),
        note(env, o.account_id, `${o.ref}: ${T_STATUS[to]}`, msg || `Your bespoke order is now at: ${T_STATUS[to]}.`, `/account/#bespoke/${o.ref}`),
        A('Changed bespoke stage', 'bespoke', o.ref, `${label}: ${T_STATUS[o.status]} → ${T_STATUS[to]}`));
      try { await DB.batch(s); }
      catch (e) { if (/CHECK|constraint/i.test(String(e.message))) throw new Bad(409, `Not enough stock to allocate ${o.suits} ${o.suits === 1 ? 'piece' : 'pieces'}. Receive stock first, or cancel the order.`); throw e; }
      return json({ ok: true });
    }
    if (act === 'cancel') {
      need(user, 'bespoke.manage');
      const reason = text(b.reason, 200);
      if (reason.length < 3) throw new Bad(400, 'Give a reason.');
      if (['cancelled', 'delivered', 'dispatched'].includes(o.status)) throw new Bad(409, 'This order can no longer be cancelled.');
      const s = [DB.prepare(`UPDATE tailoring_orders SET status = 'cancelled', cancel_reason = ?, fabric_allocated = 0, updated_at = ${nowSql} WHERE id = ?`).bind(reason, OID)];
      // fabric goes back on sale only if it was taken and not yet cut
      const back = o.fabric_allocated && FLOW.indexOf(o.status) < FLOW.indexOf('cutting') && o.product_id;
      // put back exactly what was taken, in the unit it was taken in (pieces, or metres once stock is counted in metres)
      if (back) for (const t of (await DB.prepare("SELECT unit, thaan_id, -SUM(qty) AS q FROM stock_moves WHERE tailoring_id = ? AND kind = 'sale' GROUP BY unit, thaan_id").bind(OID).all()).results.filter(t => t.q > 0))
        s.push(DB.prepare(`UPDATE products SET ${t.unit === 'metre' ? 'stock_m = ROUND(stock_m + ?, 2)' : 'stock = stock + ?'}, updated_at = ${nowSql} WHERE id = ?`).bind(t.q, o.product_id),
          ...(t.thaan_id ? [DB.prepare('UPDATE thaans SET metres_left = ROUND(metres_left + ?, 2) WHERE id = ?').bind(t.q, t.thaan_id)] : []),
          DB.prepare("INSERT INTO stock_moves (product_id, thaan_id, kind, unit, qty, tailoring_id, note, user) VALUES (?, ?, 'release', ?, ?, ?, ?, ?)").bind(o.product_id, t.thaan_id, t.unit, t.q, OID, 'Bespoke ' + o.ref + ' cancelled', user.username));
      s.push(DB.prepare("INSERT INTO tailoring_events (order_id, status, text, user) VALUES (?, 'cancelled', ?, ?)").bind(OID, 'Cancelled: ' + reason, user.username),
        note(env, o.account_id, `${o.ref} cancelled`, reason, `/account/#bespoke/${o.ref}`),
        A('Cancelled bespoke order', 'bespoke', o.ref, `${label}: ${reason}${back ? `, ${o.fabric_allocated} pieces back in stock` : o.fabric_allocated ? ', fabric already cut, not restocked' : ''}`));
      await DB.batch(s);
      return json({ ok: true });
    }
    if (act === 'update') {
      need(user, 'bespoke.manage');
      const tailor = text(b.tailor, 80), notes = longText(b.internal_notes, 3000);
      const ch = [tailor !== o.tailor ? `tailor "${o.tailor}" → "${tailor}"` : '', notes !== o.internal_notes ? 'internal notes' : ''].filter(Boolean);
      if (!ch.length) return json({ ok: true });
      await DB.batch([DB.prepare(`UPDATE tailoring_orders SET tailor = ?, internal_notes = ?, updated_at = ${nowSql} WHERE id = ?`).bind(tailor, notes, OID), A('Changed bespoke order', 'bespoke', o.ref, `${label}: ${ch.join(', ')}`)]);
      return json({ ok: true });
    }
    if (act === 'note') {
      need(user, 'bespoke.manage');
      const t = longText(b.text, 600), pub = b.public ? 1 : 0;
      if (t.length < 2) throw new Bad(400, 'Write the note.');
      await DB.batch([
        DB.prepare('INSERT INTO tailoring_events (order_id, status, text, user, public) VALUES (?, ?, ?, ?, ?)').bind(OID, '', t, user.username, pub),
        ...(pub ? [note(env, o.account_id, `Update on ${o.ref}`, t, `/account/#bespoke/${o.ref}`)] : []),
        A(pub ? 'Messaged bespoke customer' : 'Added bespoke staff note', 'bespoke', o.ref, t.slice(0, 160))
      ]);
      return json({ ok: true });
    }
    if (act === 'charges') {
      need(user, 'bespoke.manage');
      if (o.status === 'cancelled' || o.status === 'delivered') throw new Bad(409, 'This order is closed.');
      const other = int(b.other_charges, 0, 1000000), why = text(b.reason, 160);
      if (why.length < 3) throw new Bad(400, 'Say what the charge is for, for example "Delivery to Karachi".');
      const total = o.tailoring_total + o.fabric_total + other;
      await DB.batch([
        DB.prepare(`UPDATE tailoring_orders SET other_charges = ?, total = ?, updated_at = ${nowSql} WHERE id = ?`).bind(other, total, OID),
        DB.prepare("INSERT INTO tailoring_events (order_id, text, user) VALUES (?, ?, ?)").bind(OID, `Other charges: ${money(other)} (${why}). New total ${money(total)}.`, user.username),
        note(env, o.account_id, `${o.ref}: total updated`, `${why}: ${money(other)}. New total ${money(total)}.`, `/account/#bespoke/${o.ref}`),
        A('Changed bespoke charges', 'bespoke', o.ref, `${label}: other charges ${money(o.other_charges)} → ${money(other)} (${why}), total ${money(o.total)} → ${money(total)}`)
      ]);
      return json({ ok: true });
    }
    if (act === 'pay') {
      need(user, 'bespoke.pay');
      const amt = int(b.amount, 1, 10000000), ref = text(b.reference, 80);
      if (o.paid_amount + amt > o.total) throw new Bad(400, `That is more than the balance due (${money(o.total - o.paid_amount)}).`);
      await DB.batch([
        DB.prepare(`UPDATE tailoring_orders SET paid_amount = paid_amount + ?, updated_at = ${nowSql} WHERE id = ?`).bind(amt, OID),
        DB.prepare("INSERT INTO tailoring_events (order_id, text, user, public) VALUES (?, ?, ?, 1)").bind(OID, `Payment received: ${money(amt)}`, user.username),
        A('Recorded bespoke payment', 'bespoke', o.ref, `${label}: ${money(amt)}${ref ? ' ref ' + ref : ''}`)
      ]);
      return json({ ok: true });
    }
  }
  if ((x = route.match(/^\/print\/measure\/(BSP-[A-Z0-9-]{6,20})$/))) {
    need(user, 'bespoke'); need(user, 'measurements');
    const o = await DB.prepare('SELECT * FROM tailoring_orders WHERE ref = ?').bind(x[1]).first();
    if (!o) throw new Bad(404, 'Not found.');
    await A('Printed measurement sheet', 'bespoke', o.ref, '').run();
    return sheet(env, o);
  }

  /* ================= tailoring settings and designs ================= */
  if (route === '/bespoke-config' && m === 'GET') { need(user, 'bespoke'); return json({ settings: await bespokeSettings(env), designs: await designs(env, true), can: can(user, 'bespoke.config') }); }
  if (route === '/bespoke-config' && m === 'PUT') {
    need(user, 'bespoke.config');
    const b = await body(req), old = await bespokeSettings(env);
    const lines = v => String(Array.isArray(v) ? v.join('\n') : v || '').split('\n').map(s => text(s, 100)).filter(Boolean).slice(0, 12);
    const S = { enabled: !!b.enabled, standard_price: int(b.standard_price, 0, 1000000), designer_price: int(b.designer_price, 0, 1000000), standard_includes: lines(b.standard_includes), designer_includes: lines(b.designer_includes), max_suits: int(b.max_suits || 10, 1, 10) };
    const ch = ['enabled', 'standard_price', 'designer_price', 'max_suits'].filter(k => S[k] !== old[k]).map(k => `${k} ${old[k]} → ${S[k]}`);
    await DB.batch([DB.prepare("INSERT INTO settings (key, value) VALUES ('bespoke', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(S)), A('Changed bespoke settings', 'settings', 'bespoke', ch.join(', ') || 'package wording')]);
    return json({ ok: true });
  }
  if (route === '/designs' && m === 'POST') {
    need(user, 'bespoke.config');
    const b = await body(req), kind = b.kind === 'sleeve' ? 'sleeve' : 'collar', name = text(b.name, 60);
    if (name.length < 2) throw new Bad(400, 'Name the design.');
    const r = await DB.prepare("INSERT INTO tailoring_designs (kind, name, description, art, sort, active) VALUES (?, ?, ?, ?, ?, 0) RETURNING id").bind(kind, name, text(b.description, 200), '', int(b.sort || 50, 0, 999)).first();
    await A('Added tailoring design', 'design', r.id, `${kind}: ${name} (hidden until it has a picture)`).run();
    return json({ id: r.id });
  }
  if ((x = route.match(/^\/designs\/(\d+)(\/image)?$/))) {
    need(user, 'bespoke.config');
    const d = await DB.prepare('SELECT * FROM tailoring_designs WHERE id = ?').bind(Number(x[1])).first();
    if (!d) throw new Bad(404, 'Not found.');
    if (x[2] && m === 'POST') {
      const res = await saveImage(req, env, null, 'design-' + d.id);
      const { id } = await res.clone().json();
      await DB.batch([DB.prepare('UPDATE tailoring_designs SET image_id = ? WHERE id = ?').bind(id, d.id), A('Changed tailoring design picture', 'design', d.id, d.name)]);
      return res;
    }
    if (m === 'PUT') {
      const b = await body(req), active = b.active ? 1 : 0;
      if (active && !d.art && !d.image_id) throw new Bad(400, 'Upload a picture before showing this design to customers.');
      await DB.batch([DB.prepare('UPDATE tailoring_designs SET name = ?, description = ?, sort = ?, active = ? WHERE id = ?').bind(text(b.name, 60) || d.name, text(b.description, 200), int(b.sort ?? d.sort, 0, 999), active, d.id), A('Changed tailoring design', 'design', d.id, `${d.name}${active !== d.active ? (active ? ', shown' : ', hidden') : ''}`)]);
      return json({ ok: true });
    }
  }

  /* ================= reservations: account required ================= */
  if (route === '/checkout-config' && m === 'GET') { if (!can(user, 'settings') && !can(user, 'orders')) throw new Bad(403, 'Your role does not allow this.'); return json({ settings: await checkoutSettings(env), can: can(user, 'settings') }); }
  if (route === '/checkout-config' && m === 'PUT') {
    need(user, 'settings');
    const b = await body(req), old = await checkoutSettings(env), S = { require_account: !!b.require_account, require_verified: !!b.require_account && !!b.require_verified };
    await DB.batch([DB.prepare("INSERT INTO settings (key, value) VALUES ('checkout', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(S)), A('Changed reservation rules', 'settings', 'checkout', `account required ${old.require_account} → ${S.require_account}, confirmed email ${old.require_verified} → ${S.require_verified}`)]);
    return json({ ok: true });
  }

  /* ================= membership: rewards and vouchers ================= */
  if (route.startsWith('/rewards') || route.startsWith('/vouchers/')) { const r = await hqRewards(req, env, route, m, user, { need, can, A, body }); if (r) return r; }
  /* ================= membership foundation ================= */
  if (route === '/membership' && m === 'GET') { need(user, 'accounts'); const r = await DB.prepare("SELECT value FROM settings WHERE key = 'membership'").first(); return json({ settings: r ? JSON.parse(r.value) : { enabled: false, tiers: [] }, can: can(user, 'membership') }); }
  if (route === '/membership' && m === 'PUT') {
    need(user, 'membership');
    const b = await body(req);
    const tiers = (Array.isArray(b.tiers) ? b.tiers : []).slice(0, 8).map(t => ({ key: text(t.name, 30).toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: text(t.name, 30), benefits: text(t.benefits, 200) })).filter(t => t.name);
    const S = { enabled: !!b.enabled, tiers, points_per_100_pkr: Math.max(0, Math.min(100, Number(b.points_per_100_pkr) || 0)) };
    await DB.batch([DB.prepare("INSERT INTO settings (key, value) VALUES ('membership', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(S)), A('Changed membership settings', 'settings', 'membership', `${S.enabled ? 'on' : 'off'}, ${S.points_per_100_pkr} points per Rs 100, tiers: ${tiers.map(t => t.name).join(', ') || 'none'}`)]);
    return json({ ok: true });
  }

  /* ================= HQ summary for the dashboard ================= */
  if (route === '/hq' && m === 'GET') {
    need(user, 'dashboard');
    const [acc, cats, bsp, recent, sec] = await DB.batch([
      DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'suspended'), 0) AS suspended, COALESCE(SUM(created_at >= datetime('now', '-7 days')), 0) AS new7, COALESCE(SUM(created_at >= datetime('now', '-1 day')), 0) AS new1, COALESCE(SUM(last_login_at >= datetime('now', '-30 days')), 0) AS active30, (SELECT COUNT(*) FROM (SELECT account_id FROM (SELECT account_id FROM orders WHERE account_id IS NOT NULL AND status != 'cancelled' UNION ALL SELECT account_id FROM tailoring_orders WHERE status != 'cancelled') GROUP BY account_id HAVING COUNT(*) > 1)) AS repeat_buyers FROM accounts"),
      DB.prepare('SELECT category, COUNT(*) AS n FROM accounts GROUP BY category'),
      DB.prepare('SELECT status, COUNT(*) AS n FROM tailoring_orders GROUP BY status'),
      DB.prepare("SELECT * FROM (SELECT at, 'account' AS kind, title, link FROM notifications WHERE kind IN ('account', 'bespoke') ORDER BY id DESC LIMIT 8) UNION ALL SELECT * FROM (SELECT at, 'staff' AS kind, user || ': ' || action AS title, '' AS link FROM audit WHERE action IN ('Suspended customer account', 'Reactivated customer account', 'Changed staff account', 'Created staff account', 'Failed sign-in', 'Exported customer accounts') ORDER BY id DESC LIMIT 8) ORDER BY at DESC LIMIT 12"),
      DB.prepare("SELECT (SELECT COUNT(*) FROM audit WHERE action = 'Failed sign-in' AND at >= datetime('now', '-1 day')) AS failed_admin, (SELECT COUNT(*) FROM account_events WHERE kind = 'refused' AND at >= datetime('now', '-1 day')) AS refused")
    ]);
    const a = acc.results[0];
    return json({
      customers: { total: a.total, suspended: a.suspended, new7: a.new7, new1: a.new1, active30: a.active30, returning: a.repeat_buyers || 0, categories: Object.fromEntries(cats.results.map(c => [CATEGORIES[c.category] || c.category, c.n])) },
      bespoke: Object.fromEntries(bsp.results.map(r => [r.status, r.n])), statuses: T_STATUS,
      system: { accounts_on: !!env.FIREBASE_PROJECT_ID, failed_admin_24h: sec.results[0].failed_admin, refused_24h: sec.results[0].refused },
      recent: recent.results
    });
  }

  /* ================= system settings: Firebase & integrations ================= */
  if ((route === '/system' && m === 'GET') || (route === '/system/check' && m === 'POST')) {
    need(user, 'system');
    const checks = [];
    const t0 = Date.now();
    try { const r = await DB.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first(); checks.push({ name: 'Database (Cloudflare D1)', ok: true, detail: `Schema version ${r ? r.value : '?'}, answered in ${Date.now() - t0} ms` }); }
    catch (e) { checks.push({ name: 'Database (Cloudflare D1)', ok: false, detail: String(e.message).slice(0, 120) }); }
    checks.push({ name: 'Firebase project', ok: !!env.FIREBASE_PROJECT_ID, detail: env.FIREBASE_PROJECT_ID ? env.FIREBASE_PROJECT_ID : 'FIREBASE_PROJECT_ID is not set in worker/wrangler.toml, so customer sign-in is off.' });
    if (route === '/system/check') {
      const t1 = Date.now();
      try {
        const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
        const k = r.ok ? (await r.json()).keys || [] : [];
        checks.push({ name: 'Firebase sign-in keys (Google)', ok: r.ok && k.length > 0, detail: r.ok ? `${k.length} signing keys fetched in ${Date.now() - t1} ms` : 'HTTP ' + r.status });
      } catch (e) { checks.push({ name: 'Firebase sign-in keys (Google)', ok: false, detail: String(e.message).slice(0, 120) }); }
      if (env.FIREBASE_API_KEY) {
        try {
          const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID || '-')}?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`);
          checks.push({ name: 'Firebase Authentication service', ok: r.ok, detail: r.ok ? 'Project answers' : 'HTTP ' + r.status + (r.status === 403 ? ' (check the API key restrictions)' : '') });
        } catch (e) { checks.push({ name: 'Firebase Authentication service', ok: false, detail: String(e.message).slice(0, 120) }); }
      } else checks.push({ name: 'Firebase Authentication service', ok: false, detail: 'FIREBASE_API_KEY is not set, so staff cannot send password reset emails.' });
      await A('Ran system check', 'system', '', checks.map(c => `${c.name}: ${c.ok ? 'ok' : 'FAILED'}`).join('; ')).run();
    }
    const [last, ev] = await DB.batch([
      DB.prepare("SELECT (SELECT MAX(created_at) FROM accounts) AS last_signup, (SELECT MAX(at) FROM account_events WHERE kind = 'signin') AS last_signin, (SELECT COUNT(*) FROM accounts) AS accounts"),
      DB.prepare("SELECT at, action, detail FROM audit WHERE action = 'Ran system check' ORDER BY id DESC LIMIT 5")
    ]);
    const host = url.hostname;
    // ENZO_DEV is set only in worker/.dev.vars (local), which is never deployed
    return json({ environment: env.ENZO_DEV === '1' ? 'Development' : host === 'shop.enzolhr.com' ? 'Production' : 'Staging', host, project: env.FIREBASE_PROJECT_ID || '', checks, ...last.results[0], history: ev.results,
      note: 'Keys and secrets are never shown or edited here. Firebase settings live in worker/wrangler.toml (public project id) and Cloudflare secrets. Changing the Firebase project is a code change reviewed by the owner.' });
  }

  /* ================= security centre ================= */
  if (route === '/security' && m === 'GET') {
    need(user, 'security');
    const days = Math.min(90, Math.max(1, Math.round(Number(q.get('days')) || 7))), since = `-${days} days`;
    const [adm, refused, susp, priv, exports, byIp, signins] = await DB.batch([
      DB.prepare("SELECT at, user, detail FROM audit WHERE action = 'Failed sign-in' AND at >= datetime('now', ?) ORDER BY id DESC LIMIT 200").bind(since),
      DB.prepare("SELECT e.at, e.detail, a.customer_no, a.name, a.id FROM account_events e LEFT JOIN accounts a ON a.id = e.account_id WHERE e.kind = 'refused' AND e.at >= datetime('now', ?) ORDER BY e.id DESC LIMIT 200").bind(since),
      DB.prepare("SELECT at, user, action, entity_id, detail FROM audit WHERE action IN ('Suspended customer account', 'Reactivated customer account', 'Signed customer out everywhere') AND at >= datetime('now', ?) ORDER BY id DESC LIMIT 200").bind(since),
      DB.prepare("SELECT at, user, action, entity_id, detail FROM audit WHERE action IN ('Created staff account', 'Changed staff account') AND at >= datetime('now', ?) ORDER BY id DESC LIMIT 200").bind(since),
      DB.prepare("SELECT at, user, action, detail FROM audit WHERE (action LIKE 'Exported%' OR action = 'Viewed measurements' OR action = 'Printed measurement sheet') AND at >= datetime('now', ?) ORDER BY id DESC LIMIT 300").bind(since),
      DB.prepare("SELECT ip_hash, COUNT(*) AS n, COUNT(DISTINCT account_id) AS accounts FROM account_events WHERE kind IN ('signin', 'registered') AND at >= datetime('now', ?) AND ip_hash != '' GROUP BY ip_hash HAVING COUNT(DISTINCT account_id) >= 5 ORDER BY accounts DESC LIMIT 20").bind(since),
      DB.prepare("SELECT COUNT(*) AS n FROM account_events WHERE kind = 'signin' AND at >= datetime('now', ?)").bind(since)
    ]);
    // simple alert rules; thresholds are deliberately conservative
    const alerts = [];
    if (adm.results.length >= 10) alerts.push(`${adm.results.length} failed admin sign-ins in ${days} days.`);
    if (refused.results.length >= 20) alerts.push(`${refused.results.length} requests from suspended accounts in ${days} days.`);
    if (byIp.results.length) alerts.push(`${byIp.results.length} connection(s) signed in to 5 or more different accounts.`);
    const exportsByUser = {};
    for (const r of exports.results) if (r.action.startsWith('Exported')) exportsByUser[r.user] = (exportsByUser[r.user] || 0) + 1;
    for (const [u, n] of Object.entries(exportsByUser)) if (n >= 5) alerts.push(`${u} exported data ${n} times in ${days} days.`);
    return json({ days, alerts, failed_admin: adm.results, refused: refused.results, suspensions: susp.results, privilege: priv.results, data_access: exports.results, shared_connections: byIp.results, signins: signins.results[0].n });
  }
  return null;   // not an HQ route: the existing admin handles it
}

/* ---------- printable measurement sheet for the tailoring room ---------- */
async function sheet(env, o) {
  const S = await getSettings(env);
  const f = JSON.parse(o.fabric), me = JSON.parse(o.measurements), c = JSON.parse(o.customer);
  const col = o.collar ? JSON.parse(o.collar) : null, slv = o.sleeve ? JSON.parse(o.sleeve) : null;
  const u = me.unit === 'cm' ? 'cm' : 'in', other = u === 'cm' ? 'in' : 'cm';
  const conv = v => u === 'cm' ? v / 2.54 : v * 2.54;
  const fmt = v => (Math.round(v * 1000) / 1000).toString();   // exactly as typed (eighths of an inch need 3 decimals)
  const fmt2 = v => (Math.round(v * 100) / 100).toString();
  // nearest eighth of an inch, the way a tailor reads the tape, reduced: 4/8 → 1/2
  const eighths = inch => { let w = Math.floor(inch + 1e-9), e = Math.round((inch - w) * 8); if (e === 8) { w++; e = 0; } if (!e) return `${w}`; const g = e % 4 === 0 ? 4 : e % 2 === 0 ? 2 : 1; return `${w} ${e / g}/${8 / g}`; };
  const rows = g => M.fields.map((x, i) => [x, i]).filter(([x]) => x.piece === g).map(([x, i]) => {
    const v = me.vals[x.id];
    const inch = v == null ? null : (u === 'in' ? v : v / 2.54);
    return `<tr><td class="n">${i + 1}</td><td>${esc(x.label)}</td><td class="big">${v == null ? '—' : esc(fmt(v)) + ' ' + u}</td><td class="num">${v == null ? '' : esc(fmt2(conv(v))) + ' ' + other}</td><td class="num">${inch == null ? '' : esc(eighths(inch)) + '"'}</td><td class="tick">☐</td></tr>`;
  }).join('');
  const prefs = Object.entries(me.prefs || {}).filter(([, v]) => v).map(([k, v]) => `<li><b>${esc({ shirt: 'Shirt looseness', sleeve: 'Sleeves', shalwar: 'Shalwar fit', length: 'Lengths', other: 'Other' }[k] || k)}:</b> ${esc(v)}</li>`).join('');
  const day = d => new Date(d.replace(' ', 'T') + 'Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Measurement sheet ${esc(o.ref)}</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/secure-admin-portal/app.css"><script src="/secure-admin-portal/print.js" defer></script></head>
<body class="doc"><div class="doc-tools"><button type="button" data-print>Print</button></div><article class="doc-page msheet">
<header class="doc-h"><img src="/img/logo.webp" alt="ENZO Textiles" width="320" height="122"><div><h1>Tailoring measurement sheet</h1><p><b>${esc(o.ref)}</b><br>${day(o.created_at)}</p></div></header>
<section class="ms-grid">
<div><p class="eyebrow">Customer</p><p><b>${esc(c.name)}</b><br>${esc(c.customer_no)}<br>${esc(c.phone)}${c.city ? '<br>' + esc(c.city) : ''}</p></div>
<div><p class="eyebrow">Fabric</p><p><b>${esc(f.title)}</b><br>${esc(f.code)} · ${esc(f.colour)}${f.grade ? ' · Grade ' + esc(f.grade) : ''}<br>${o.suits} ${o.suits === 1 ? 'suit' : 'suits'} (${o.suits} ${o.suits === 1 ? 'piece' : 'pieces'})</p></div>
<div><p class="eyebrow">Tailoring</p><p><b>${o.package === 'designer' ? 'Designer custom tailoring' : 'Standard custom tailoring'}</b><br>Fit: <b>${esc(M.fits[me.fit] || me.fit)}</b><br>Measured: ${esc(M.methods[me.method] ? M.methods[me.method].label : me.method)}</p></div>
</section>
${o.package === 'designer' ? `<section class="ms-design"><div><p class="eyebrow">Collar</p><p class="big">${esc(col ? col.name : '—')}</p><p>${esc(col ? col.description : '')}</p></div><div><p class="eyebrow">Sleeve / cuff</p><p class="big">${esc(slv ? slv.name : '—')}</p><p>${esc(slv ? slv.description : '')}</p></div></section>` : '<section class="ms-design"><div><p class="eyebrow">Collar and sleeve</p><p class="big">Standard collar, standard sleeves</p></div></section>'}
<div class="ms-tables">
<table class="ms"><thead><tr><th colspan="2">Kameez</th><th>Taken in ${u === 'in' ? 'inches' : 'cm'}</th><th class="num">${other}</th><th class="num">Tape (1/8")</th><th>✓</th></tr></thead><tbody>${rows('kameez')}</tbody></table>
<table class="ms"><thead><tr><th colspan="2">Shalwar</th><th>Taken in ${u === 'in' ? 'inches' : 'cm'}</th><th class="num">${other}</th><th class="num">Tape (1/8")</th><th>✓</th></tr></thead><tbody>${rows('shalwar')}</tbody></table>
</div>
<p class="ms-unit">Values in the third column are exactly as the customer entered them (${me.method === 'garment' ? 'measured from a well-fitting garment, flat measurements already doubled' : 'body measurements, no allowance added'}). Add tailoring allowance as per the fit.</p>
${prefs ? `<section><p class="eyebrow">Fitting preferences</p><ul class="ms-prefs">${prefs}</ul></section>` : ''}
${o.note ? `<section><p class="eyebrow">Customer's instructions</p><p class="ms-note">${esc(o.note)}</p></section>` : ''}
<section class="ms-grid ms-write"><div><p class="eyebrow">Assigned tailor</p><p class="line">${esc(o.tailor)}</p></div><div><p class="eyebrow">Cutting date</p><p class="line"></p></div><div><p class="eyebrow">Checked by</p><p class="line"></p></div></section>
<section><p class="eyebrow">Production notes</p>${o.internal_notes ? `<p class="ms-note">${esc(o.internal_notes)}</p>` : ''}<div class="ms-lines"></div></section>
<footer class="doc-f">ENZO Textiles · ${esc(S.phone_display || '')} · Profile "${esc(me.profile)}", copied ${esc(String(me.copied_at || '').slice(0, 10))}. Later changes to the customer's saved profile do not change this order.</footer>
</article></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self'; frame-ancestors 'none'" } });
}
export { cleanMeasurements };
