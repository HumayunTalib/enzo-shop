/* ENZO loyalty: customers earn points on delivered orders and spend them on vouchers.
   ENZO vouchers (EV-…) take money off ENZO products at checkout; partner vouchers (PV-…) hand out a code
   from another brand. Rules (points per Rs 100, rewards, tiers) are set in ENZO HQ > Membership. */
import { Bad, json, text, longText, int, money, notifyStmt } from './lib.js';

export async function membershipSettings(env) {
  try {
    const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'membership'").first();
    const s = r ? JSON.parse(r.value) : {};
    return { enabled: !!s.enabled, tiers: Array.isArray(s.tiers) ? s.tiers : [], points_per_100_pkr: Number(s.points_per_100_pkr) || 0 };
  } catch { return { enabled: false, tiers: [], points_per_100_pkr: 0 }; }
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = prefix => prefix + '-' + [...crypto.getRandomValues(new Uint8Array(8))].map(x => ALPHA[x % 32]).join('');

/* Points for an order when it is marked delivered: on what the customer paid for fabric, not delivery.
   Returns statements to run in the same batch as the status change, or [] if nothing is due. */
export async function earnStmts(env, o, user) {
  if (!o.account_id || o.points_awarded) return [];
  const M = await membershipSettings(env);
  if (!M.enabled || !M.points_per_100_pkr) return [];
  const pts = Math.floor(Math.max(0, o.subtotal - o.discount) / 100 * M.points_per_100_pkr);
  if (pts < 1) return [];
  const DB = env.DB;
  return [
    DB.prepare('UPDATE orders SET points_awarded = ? WHERE id = ? AND points_awarded = 0').bind(pts, o.id),
    DB.prepare('INSERT INTO points_ledger (account_id, points, reason, user) SELECT ?, ?, ?, ? WHERE (SELECT points_awarded FROM orders WHERE id = ?) = ?').bind(o.account_id, pts, `Order ${o.ref} delivered`, user.username, o.id, pts),
    DB.prepare('UPDATE accounts SET points = points + ? WHERE id = ? AND (SELECT points_awarded FROM orders WHERE id = ?) = ?').bind(pts, o.account_id, o.id, pts),
    DB.prepare('INSERT INTO account_notes (account_id, title, body, link) VALUES (?, ?, ?, ?)').bind(o.account_id, `You earned ${pts} points`, `For order ${o.ref}. Spend them on vouchers in Membership.`, '/account/#membership')
  ];
}

/* A cancelled order gives its voucher back. */
export function voucherBackStmts(env, o) {
  if (!o.discount_code || !o.discount_code.startsWith('EV-')) return [];
  return [
    env.DB.prepare("UPDATE vouchers SET status = 'issued', used_at = NULL, order_ref = NULL WHERE code = ? AND status = 'used' AND order_ref = ?").bind(o.discount_code, o.ref),
    env.DB.prepare('DELETE FROM voucher_uses WHERE code = ? AND order_ref = ?').bind(o.discount_code, o.ref)
  ];
}

const rewardOut = r => ({ id: r.id, kind: r.kind, name: r.name, partner: r.partner, value_pkr: r.value_pkr, min_total: r.min_total, cost_points: r.cost_points, valid_days: r.valid_days, terms: r.terms, active: !!r.active, left: r.kind === 'partner' ? r.left : null });
const REWARDS_SQL = "SELECT r.*, (SELECT COUNT(*) FROM partner_codes p WHERE p.reward_id = r.id AND p.voucher_code IS NULL) AS left FROM rewards r";
const voucherOut = v => ({ code: v.code, kind: v.kind, name: v.name, partner: v.partner, partner_code: v.partner_code, value_pkr: v.value_pkr, min_total: v.min_total, terms: v.terms, cost_points: v.cost_points, status: v.status !== 'issued' ? v.status : Date.parse(v.expires_at.replace(' ', 'T') + 'Z') < Date.now() ? 'expired' : 'issued', order_ref: v.order_ref, issued_at: v.issued_at, expires_at: v.expires_at, used_at: v.used_at });

/* ---------- customer: /api/account/rewards ---------- */
export async function customerRewards(req, env, path, m, acc, body) {
  const DB = env.DB, M = await membershipSettings(env);
  if (path === '/api/account/rewards' && m === 'GET') {
    if (!M.enabled) return json({ enabled: false });
    const [rw, vs, me] = await DB.batch([
      DB.prepare(REWARDS_SQL + ' WHERE r.active = 1 ORDER BY r.cost_points'),
      DB.prepare('SELECT * FROM vouchers WHERE account_id = ? ORDER BY id DESC LIMIT 50').bind(acc.id),
      DB.prepare('SELECT points, tier FROM accounts WHERE id = ?').bind(acc.id)
    ]);
    const a = me.results[0];
    return json({ enabled: true, points: a.points, tier: M.tiers.find(t => t.key === a.tier) || null, points_per_100_pkr: M.points_per_100_pkr, rewards: rw.results.map(rewardOut), vouchers: vs.results.map(voucherOut) });
  }
  if (path === '/api/account/rewards/redeem' && m === 'POST') {
    if (!M.enabled) throw new Bad(409, 'Membership is not open yet.');
    const b = await body(req), id = int(b.reward_id, 1, 1e9);
    const r = await DB.prepare(REWARDS_SQL + ' WHERE r.id = ? AND r.active = 1').bind(id).first();
    if (!r) throw new Bad(404, 'That reward is no longer available.');
    const code = newCode(r.kind === 'partner' ? 'PV' : 'EV');
    let partnerCode = '';
    if (r.kind === 'partner') {   // claim one unused partner code; two customers can never get the same one
      for (let i = 0; i < 3 && !partnerCode; i++) {
        const p = await DB.prepare('SELECT id, code FROM partner_codes WHERE reward_id = ? AND voucher_code IS NULL ORDER BY id LIMIT 1').bind(r.id).first();
        if (!p) break;
        const u = await DB.prepare('UPDATE partner_codes SET voucher_code = ? WHERE id = ? AND voucher_code IS NULL').bind(code, p.id).run();
        if (u.meta.changes === 1) partnerCode = p.code;
      }
      if (!partnerCode) throw new Bad(409, `${r.partner || 'Partner'} vouchers have run out. Try again later.`);
    }
    // take the points first: points can never go below zero, even with two redemptions at once
    const take = await DB.prepare('UPDATE accounts SET points = points - ? WHERE id = ? AND points >= ?').bind(r.cost_points, acc.id, r.cost_points).run();
    if (take.meta.changes !== 1) {
      if (partnerCode) await DB.prepare('UPDATE partner_codes SET voucher_code = NULL WHERE voucher_code = ?').bind(code).run();
      throw new Bad(409, `You need ${r.cost_points} points for this voucher.`);
    }
    await DB.batch([
      DB.prepare(`INSERT INTO vouchers (code, account_id, reward_id, kind, name, partner, partner_code, value_pkr, min_total, terms, cost_points, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`)
        .bind(code, acc.id, r.id, r.kind, r.name, r.partner, partnerCode, r.value_pkr, r.min_total, r.terms, r.cost_points, `+${r.valid_days} days`),
      DB.prepare('INSERT INTO points_ledger (account_id, points, reason, user) VALUES (?, ?, ?, ?)').bind(acc.id, -r.cost_points, `Redeemed: ${r.name} (${code})`, 'customer'),
      notifyStmt(env, 'account', `Voucher redeemed by ${acc.customer_no}`, `${r.name} for ${r.cost_points} points`, `#/accounts/${acc.id}`)
    ]);
    return json({ ok: true, voucher: voucherOut(await DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first()) });
  }
  return null;
}

/* ---------- ENZO HQ: rewards, partner codes, vouchers ---------- */
export async function hqRewards(req, env, route, m, user, { need, can, A, body }) {
  const DB = env.DB;
  let x;
  if (route === '/rewards' && m === 'GET') {
    need(user, 'accounts');
    const [rw, vs] = await DB.batch([
      DB.prepare(REWARDS_SQL + ' ORDER BY r.active DESC, r.cost_points'),
      DB.prepare('SELECT v.*, a.customer_no, a.name AS account_name FROM vouchers v JOIN accounts a ON a.id = v.account_id ORDER BY v.id DESC LIMIT 100')
    ]);
    return json({ rewards: rw.results.map(rewardOut), vouchers: vs.results.map(v => ({ ...voucherOut(v), id: v.id, account_id: v.account_id, customer_no: v.customer_no, account_name: v.account_name })), can: can(user, 'membership') });
  }
  const input = b => {
    const kind = b.kind === 'partner' ? 'partner' : 'enzo', name = text(b.name, 80), partner = text(b.partner, 60), terms = longText(b.terms, 400);
    const value = int(b.value_pkr || 0, 0, 1000000), cost = int(b.cost_points, 1, 10000000), min = int(b.min_total || 0, 0, 100000000), days = int(b.valid_days || 90, 1, 730);
    if (name.length < 3) throw new Bad(400, 'Give the reward a name customers will understand, e.g. "Rs 100 off ENZO fabric".');
    if (!cost) throw new Bad(400, 'Enter how many points it costs.');
    if (kind === 'enzo' && !value) throw new Bad(400, 'Enter the rupees off.');
    if (kind === 'partner' && partner.length < 2) throw new Bad(400, 'Enter the partner brand.');
    return { kind, name, partner: kind === 'partner' ? partner : '', value_pkr: kind === 'enzo' ? value : 0, min_total: kind === 'enzo' ? min : 0, cost_points: cost, valid_days: days, terms };
  };
  if (route === '/rewards' && m === 'POST') {
    need(user, 'membership');
    const r = input(await body(req));
    await DB.batch([
      DB.prepare('INSERT INTO rewards (kind, name, partner, value_pkr, min_total, cost_points, valid_days, terms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(r.kind, r.name, r.partner, r.value_pkr, r.min_total, r.cost_points, r.valid_days, r.terms),
      A('Created reward', 'reward', '', `${r.name}: ${r.cost_points} points`)
    ]);
    return json({ ok: true });
  }
  if ((x = route.match(/^\/rewards\/(\d+)(\/codes)?$/))) {
    need(user, 'membership');
    const id = Number(x[1]), r = await DB.prepare('SELECT * FROM rewards WHERE id = ?').bind(id).first();
    if (!r) throw new Bad(404, 'Reward not found.');
    const b = await body(req);
    if (x[2] && m === 'POST') {
      if (r.kind !== 'partner') throw new Bad(400, 'Codes are only for partner rewards.');
      const codes = [...new Set(String(b.codes || '').split(/[\s,;]+/).map(c => c.trim()).filter(c => /^[A-Za-z0-9-]{3,40}$/.test(c)))].slice(0, 2000);
      if (!codes.length) throw new Bad(400, 'Paste the codes the partner gave you, one per line.');
      const res = await DB.batch([...codes.map(c => DB.prepare('INSERT OR IGNORE INTO partner_codes (reward_id, code) VALUES (?, ?)').bind(id, c)), A('Added partner codes', 'reward', id, `${r.name}: ${codes.length} codes`)]);
      return json({ ok: true, added: res.slice(0, -1).reduce((n, q) => n + q.meta.changes, 0) });
    }
    if (!x[2] && m === 'PUT') {
      if (b.active !== undefined && Object.keys(b).length === 1) {
        await DB.batch([DB.prepare('UPDATE rewards SET active = ? WHERE id = ?').bind(b.active ? 1 : 0, id), A(b.active ? 'Switched on reward' : 'Switched off reward', 'reward', id, r.name)]);
        return json({ ok: true });
      }
      const n = input({ ...b, kind: r.kind });   // the kind of a reward never changes
      await DB.batch([DB.prepare('UPDATE rewards SET name = ?, partner = ?, value_pkr = ?, min_total = ?, cost_points = ?, valid_days = ?, terms = ? WHERE id = ?').bind(n.name, n.partner, n.value_pkr, n.min_total, n.cost_points, n.valid_days, n.terms, id), A('Changed reward', 'reward', id, `${n.name}: ${n.cost_points} points`)]);
      return json({ ok: true });
    }
  }
  if ((x = route.match(/^\/vouchers\/(\d+)\/cancel$/)) && m === 'POST') {
    need(user, 'membership');
    const v = await DB.prepare('SELECT * FROM vouchers WHERE id = ?').bind(Number(x[1])).first();
    if (!v) throw new Bad(404, 'Voucher not found.');
    if (v.status !== 'issued') throw new Bad(409, `This voucher is already ${v.status}.`);
    const b = await body(req), back = b.refund_points !== false;
    await DB.batch([
      DB.prepare("UPDATE vouchers SET status = 'cancelled' WHERE id = ? AND status = 'issued'").bind(v.id),
      ...(back && v.cost_points ? [
        DB.prepare('UPDATE accounts SET points = points + ? WHERE id = ?').bind(v.cost_points, v.account_id),
        DB.prepare('INSERT INTO points_ledger (account_id, points, reason, user) VALUES (?, ?, ?, ?)').bind(v.account_id, v.cost_points, `Voucher ${v.code} cancelled, points returned`, user.username)
      ] : []),
      A('Cancelled voucher', 'account', v.account_id, `${v.code} (${v.name})${back ? `, ${v.cost_points} points returned` : ''}`)
    ]);
    return json({ ok: true });
  }
  return null;
}
