/* ENZO customer accounts: sign in, register, verify, dashboard, measurements and ENZO Bespoke.
   Plain ES module, no framework. Every figure comes from the server. */
import * as A from './enzo-auth.js';
import { studio, designArt } from './studio.js';

const root = document.getElementById('acct');
const PAGE = root.dataset.page;
const CFG = JSON.parse(document.getElementById('m-config').textContent);
const WA = root.dataset.wa;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => 'PKR ' + Math.round(Number(n) || 0).toLocaleString('en-US');
const day = s => s ? new Date(s.replace(' ', 'T') + (s.length > 10 && !/Z$/.test(s) ? 'Z' : '')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }) : '';
const CATS = { individual: 'Individual', retailer: 'Retailer', wholesaler: 'Wholesaler', manufacturer: 'Garment manufacturer', other: 'Other' };
const FLOW = ['received', 'verifying', 'allocated', 'cutting', 'stitching', 'qc', 'ready', 'dispatched', 'delivered'];
const TS = { received: 'Order received', verifying: 'Measurements check', allocated: 'Fabric allocated', cutting: 'Cutting', stitching: 'Stitching', qc: 'Quality inspection', ready: 'Ready for dispatch', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
const next = () => { const n = new URLSearchParams(location.search).get('next') || ''; return /^\/[a-z0-9/#_-]*$/i.test(n) ? n : '/account/'; };
const go = url => { location.href = url; };
const busy = (btn, on) => { if (btn) { btn.disabled = on; btn.dataset.l = btn.dataset.l || btn.textContent; btn.textContent = on ? 'Please wait…' : btn.dataset.l; } };
const formVals = f => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));

/* ================= sign in, register, forgot, verify ================= */
const googleBtn = '<button type="button" class="btn ghost gbtn" data-google><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#1E3585" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#0A0A0A" d="M12 22c2.7 0 5-.9 6.6-2.5l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#4A5578" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9z"/><path fill="#1E3585" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6z"/></svg>Continue with Google</button>';

async function afterSignIn() {
  const me = await A.api('/me');
  if (!me.exists) return go('/account/register/?complete=1' + (location.search.includes('next=') ? '&next=' + encodeURIComponent(next()) : ''));
  go(next());
}
function bindGoogle(err) {
  const b = $('[data-google]', root); if (!b) return;
  b.onclick = async () => { err.textContent = ''; busy(b, true); try { await A.google(); await afterSignIn(); } catch (e) { err.textContent = A.words(e); busy(b, false); } };
}

async function pageLogin() {
  const u = await A.ready;
  if (u) { try { return await afterSignIn(); } catch (e) { if (e.suspended) return suspended(); } }
  root.innerHTML = `<section class="wrap sec narrow auth"><p class="eyebrow">ENZO account</p><h1 class="h big-h">Sign in</h1>
    <p class="intro">Your orders, saved measurements and bespoke tailoring, in one place.</p>
    <form id="f" novalidate><label>Email<input name="email" type="email" autocomplete="email" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required minlength="8"></label>
    <p class="err" role="alert"></p><button class="btn">Sign in</button></form>
    <p class="or"><span>or</span></p>${googleBtn}
    <p class="auth-links"><a href="/account/forgot/">Forgot password?</a><a href="/account/register/${location.search}">Create an account</a></p></section>`;
  const f = $('#f'), err = $('.err', f);
  bindGoogle(err);
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const v = formVals(f), b = $('button', f);
    if (!v.email || !v.password) { err.textContent = 'Enter your email and password.'; return; }
    busy(b, true);
    try { await A.login(v.email, v.password); await afterSignIn(); } catch (x) { err.textContent = x.suspended ? 'This account is suspended. Contact ENZO on WhatsApp.' : A.words(x); busy(b, false); }
  };
}

async function pageRegister() {
  const u = await A.ready;
  let complete = false;
  if (u) { try { const me = await A.api('/me'); if (me.exists) return go(next()); complete = true; } catch (e) { if (e.suspended) return suspended(); } }
  root.innerHTML = `<section class="wrap sec narrow auth"><p class="eyebrow">ENZO account</p><h1 class="h big-h">${complete ? 'Finish your account' : 'Create an account'}</h1>
    <p class="intro">${complete ? 'A few details so we can reach you about your orders.' : 'Register once. Save your measurements and order bespoke tailoring any time.'}</p>
    <form id="f" novalidate>
      <label>Full name<input name="name" autocomplete="name" maxlength="80" required value="${esc(u && u.displayName || '')}"></label>
      ${complete ? `<p class="muted">Signed in as ${esc(u.email)}</p>` : `<label>Email<input name="email" type="email" autocomplete="email" required></label>`}
      <label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="03xx xxxxxxx" required></label>
      ${complete ? '' : '<label>Password <span class="muted">(at least 8 characters)</span><input name="password" type="password" autocomplete="new-password" minlength="8" required></label>'}
      <label>City<input name="city" autocomplete="address-level2" maxlength="60" required></label>
      <fieldset class="chips-in"><legend>You are buying as</legend>${Object.entries(CATS).map(([k, l], i) => `<label><input type="radio" name="category" value="${k}"${i ? '' : ' checked'}><span>${l}</span></label>`).join('')}</fieldset>
      <div data-biz hidden><label>Business name <span class="muted">(optional)</span><input name="business_name" maxlength="120" autocomplete="organization"></label>
      <label>Business address <span class="muted">(optional)</span><textarea name="business_address" maxlength="400" rows="2"></textarea></label></div>
      <label class="check"><input type="checkbox" name="news_ok"> Message me about new fabric and offers. You can turn this off any time.</label>
      <p class="err" role="alert"></p><button class="btn">${complete ? 'Save and continue' : 'Create account'}</button>
      <p class="note">By registering you agree to our <a href="/pages/terms/">terms</a> and <a href="/pages/privacy/">privacy notice</a>.</p></form>
    ${complete ? `<p class="auth-links"><button type="button" class="linkish" data-out>Use a different account</button></p>` : `<p class="or"><span>or</span></p>${googleBtn}<p class="auth-links"><a href="/account/login/${location.search}">I already have an account</a></p>`}</section>`;
  const f = $('#f'), err = $('.err', f);
  bindGoogle(err);
  const out = $('[data-out]'); if (out) out.onclick = () => A.logout().then(() => go('/account/register/'));
  f.addEventListener('change', () => { $('[data-biz]', f).hidden = f.category.value === 'individual'; });
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const v = formVals(f), b = $('button.btn', f);
    if (v.name.length < 2) return void (err.textContent = 'Enter your full name.');
    if (!complete && !/^\S+@\S+\.\S+$/.test(v.email)) return void (err.textContent = 'Enter a valid email address.');
    if (!/^[+0-9][0-9\s-]{8,18}$/.test(v.phone)) return void (err.textContent = 'Enter a valid mobile number, for example 0312 6418414.');
    if (!complete && (v.password || '').length < 8) return void (err.textContent = 'Use at least 8 characters for your password.');
    if (v.city.length < 2) return void (err.textContent = 'Enter your city.');
    busy(b, true);
    try {
      if (!complete) await A.register(v.email, v.password, v.name);
      const r = await A.api('/register', { method: 'POST', body: { name: v.name, phone: v.phone, city: v.city, category: v.category, business_name: v.business_name, business_address: v.business_address, news_ok: !!v.news_ok } });
      const cu = A.user();
      go(cu && !cu.emailVerified ? '/account/verify/?new=' + encodeURIComponent(r.account.customer_no) : next());
    } catch (x) { err.textContent = A.words(x); busy(b, false); }
  };
}

async function pageForgot() {
  root.innerHTML = `<section class="wrap sec narrow auth"><p class="eyebrow">ENZO account</p><h1 class="h big-h">Reset your password</h1>
    <p class="intro">Enter the email you registered with. We will email you a link to choose a new password.</p>
    <form id="f" novalidate><label>Email<input name="email" type="email" autocomplete="email" required></label><p class="err" role="alert"></p><button class="btn">Send reset link</button></form>
    <p class="done" hidden></p><p class="auth-links"><a href="/account/login/">Back to sign in</a></p>
    <p class="note">Signed up with Google? You have no ENZO password; use "Continue with Google" to sign in.</p></section>`;
  const f = $('#f'), err = $('.err', f);
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const v = formVals(f), b = $('button', f);
    if (!/^\S+@\S+\.\S+$/.test(v.email)) return void (err.textContent = 'Enter a valid email address.');
    busy(b, true);
    try { await A.resetPassword(v.email); } catch (x) { if (x.code !== 'auth/user-not-found') { err.textContent = A.words(x); busy(b, false); return; } }
    f.hidden = true; const d = $('.done'); d.hidden = false;
    d.textContent = `If an account exists for ${v.email}, a reset link is on its way. Check your inbox and spam folder.`;
  };
}

async function pageVerify() {
  const u = await A.ready;
  if (!u) return go('/account/login/');
  const no = new URLSearchParams(location.search).get('new');
  const show = () => {
    const v = A.user().emailVerified;
    root.innerHTML = `<section class="wrap sec narrow auth"><p class="eyebrow">ENZO account</p><h1 class="h big-h">${v ? 'Email verified' : 'Check your email'}</h1>
      ${no ? `<p class="idcard">Your ENZO customer number is <b>${esc(no)}</b></p>` : ''}
      ${v ? '<p class="intro">Thank you. Your email address is confirmed.</p><a class="btn" href="/account/">Go to my account</a>'
        : `<p class="intro">We sent a link to <b>${esc(A.user().email)}</b>. Open it to confirm your email address, then come back here.</p>
        <button type="button" class="btn" data-check>I have confirmed it</button><button type="button" class="btn ghost" data-resend>Send the link again</button>
        <p class="err" role="alert"></p><p class="note">You can use your account straight away. Some actions, like placing a bespoke order, are easier to follow up when your email is confirmed.</p><a class="btn ghost" href="/account/">Continue to my account</a>`}</section>`;
    const err = $('.err');
    const c = $('[data-check]'); if (c) c.onclick = async () => { busy(c, true); await A.refreshUser().catch(() => {}); if (A.user().emailVerified) show(); else { err.textContent = 'Not confirmed yet. Open the link in the email first.'; busy(c, false); } };
    const r = $('[data-resend]'); if (r) r.onclick = async () => { busy(r, true); try { await A.resendVerification(); err.textContent = 'Sent. Check your inbox and spam folder.'; } catch (x) { err.textContent = A.words(x); } busy(r, false); };
  };
  await A.refreshUser().catch(() => {});
  show();
}

function suspended() {
  root.innerHTML = `<section class="wrap sec narrow auth"><h1 class="h big-h">Account suspended</h1><p class="intro">This ENZO account is suspended, so its pages are not available. If you think this is a mistake, message us.</p>
    <a class="btn" href="https://wa.me/${WA}" target="_blank" rel="noopener">WhatsApp ENZO</a><button type="button" class="btn ghost" data-out>Sign out</button></section>`;
  $('[data-out]').onclick = () => A.logout().then(() => go('/'));
}

/* ================= dashboard ================= */
let ME = null, PRODUCTS = null, CAT = null;
const products = () => PRODUCTS || (PRODUCTS = fetch('/products.json').then(r => r.json()).catch(() => []));
const catalogue = (fresh) => (!fresh && CAT) || (CAT = A.api('/bespoke/catalogue'));
const NAV = [['overview', 'Overview'], ['orders', 'My orders'], ['bespoke', 'Bespoke'], ['measurements', 'Measurements'], ['saved', 'My collections'], ['membership', 'Membership'], ['settings', 'Settings']];

async function pageHome() {
  const u = await A.ready;
  if (!u) return go('/account/login/?next=' + encodeURIComponent(location.pathname + location.hash));
  try {
    const me = await A.api('/me');
    if (!me.exists) return go('/account/register/?complete=1');
    ME = me.account;
  } catch (e) {
    if (e.suspended) return suspended();
    if (e.revoked) { await A.logout(); return go('/account/login/'); }
    root.innerHTML = `<section class="wrap sec narrow"><p class="err">${esc(e.message)}</p></section>`; return;
  }
  root.innerHTML = `<div class="wrap acct"><aside class="acct-side"><p class="acct-hi">Assalam o Alaikum,<b>${esc(ME.name.split(' ')[0])}</b></p><p class="acct-no">${esc(ME.customer_no)}</p>
    <nav aria-label="My account"><ul>${NAV.map(([k, l]) => `<li><a href="${k === 'settings' ? '/account/settings/' : (PAGE === 'settings' ? '/account/' : '') + '#' + k}" data-nav="${k}">${l}</a></li>`).join('')}<li><button type="button" class="linkish" data-out>Sign out</button></li></ul></nav></aside>
    <div class="acct-main" id="view" tabindex="-1"></div></div>`;
  $('[data-out]').onclick = () => A.logout().then(() => go('/'));
  if (PAGE === 'settings') return settings();
  addEventListener('hashchange', route);
  route();
}

function route() {
  // a bespoke choice made on a product page before signing in or registering (kept for an hour)
  if (!location.hash || location.hash === '#overview') {
    try { const i = JSON.parse(sessionStorage.getItem('enzo-bespoke') || 'null'); if (i && Date.now() - i.at < 36e5 && /^[a-z0-9-]+$/.test(i.fabric)) { history.replaceState(null, '', `#bespoke/new_${i.fabric}_${i.package}`); } } catch (x) { /* ignore */ }
  }
  const [sec, arg] = (location.hash.slice(1) || 'overview').split('/');
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === sec));
  const v = $('#view');
  v.innerHTML = '<p class="muted">Loading…</p>';
  const run = { overview, orders, bespoke, measurements, saved, membership }[sec] || overview;
  Promise.resolve(run(arg)).then(() => { v.focus({ preventScroll: true }); }).catch(e => {
    if (e.suspended) return suspended();
    v.innerHTML = `<p class="err">${esc(e.message)}</p>`;
  });
}
const view = html => { $('#view').innerHTML = html; };
const stTag = s => `<span class="pill${s === 'delivered' ? ' ok' : s === 'cancelled' ? ' off' : ''}">${esc(TS[s] || s)}</span>`;

async function overview() {
  const [d, list] = await Promise.all([A.api('/overview'), products()]);
  ME = d.account;
  const active = d.bespoke.filter(o => !['delivered', 'cancelled'].includes(o.status));
  const fresh = list.filter(p => p.status === 'available').slice(0, 4);
  view(`<header class="acct-h"><h1 class="h big-h">My ENZO</h1><p class="muted">${esc(ME.category_label)}${ME.business_name ? ' · ' + esc(ME.business_name) : ''} · member since ${day(ME.created_at)}</p></header>
    <div class="idcard"><span>Customer number</span><b>${esc(ME.customer_no)}</b><span>${esc(ME.email)}${ME.email_verified ? '' : ' · <a href="/account/verify/">confirm email</a>'}</span></div>
    <div class="tiles">
      <a href="#orders"><b>${d.orders.length}</b>Shop orders</a><a href="#bespoke"><b>${active.length}</b>Bespoke in progress</a>
      <a href="#measurements"><b>${d.profiles.length}</b>Measurement profiles</a><a href="#saved"><b>${d.saved.length}</b>Saved fabric</a></div>
    ${d.unread ? `<section class="blk"><h2 class="h">Messages</h2><div data-notes></div></section>` : ''}
    <section class="blk"><div class="sec-h"><h2 class="h">Bespoke tailoring</h2><a href="#bespoke/new">New bespoke order</a></div>
      ${active.length ? active.map(o => `<a class="row-l" href="#bespoke/${esc(o.ref)}"><span><b>${esc(o.ref)}</b>${o.suits} × ${esc(o.fabric.title)}</span>${stTag(o.status)}</a>`).join('') : `<p class="muted">Choose an ENZO fabric and have it stitched to your measurements: ${'<a href="#bespoke/new">start here</a>'}.</p>`}</section>
    <section class="blk"><div class="sec-h"><h2 class="h">Recent orders</h2><a href="#orders">All orders</a></div>
      ${d.orders.slice(0, 3).map(o => `<div class="row-l"><span><b>${esc(o.ref)}</b>${esc(o.items.map(i => i.title).join(', '))}</span><span>${money(o.total)}</span></div>`).join('') || '<p class="muted">Orders you place while signed in appear here.</p>'}</section>
    ${d.membership.enabled ? `<section class="blk"><h2 class="h">Membership</h2><p>${d.membership.tier ? 'Tier: <b>' + esc(d.membership.tier.name) + '</b>' : 'No tier yet'} · ${d.membership.points} points</p></section>` : ''}
    ${fresh.length ? `<section class="blk"><div class="sec-h"><h2 class="h">In stock now</h2><a href="/collections/all/">Shop all</a></div><ul class="mini">${fresh.map(p => `<li><a href="/products/${esc(p.slug)}/"><img src="${esc(p.image)}" alt="" loading="lazy" width="160" height="200"><span>${esc(p.title)}</span><span class="muted">${money(p.price)}</span></a></li>`).join('')}</ul></section>` : ''}`);
  if (d.unread) {
    const notes = await A.api('/notifications');
    $('[data-notes]').innerHTML = notes.filter(n => !n.read).slice(0, 5).map(n => `<div class="msg"><b>${esc(n.title)}</b><p>${esc(n.body)}</p>${n.link ? `<a href="${esc(n.link)}">Open</a>` : ''}</div>`).join('') + '<button type="button" class="linkish" data-read>Mark all as read</button>';
    $('[data-read]').onclick = () => A.api('/notifications/read', { method: 'POST', body: {} }).then(overview);
  }
}

async function orders() {
  const [d, list] = await Promise.all([A.api('/overview'), products()]);
  const bySlug = Object.fromEntries(list.map(p => [p.slug, p]));
  view(`<header class="acct-h"><h1 class="h big-h">My orders</h1><p class="muted">Shop orders placed while signed in. Bespoke orders are under <a href="#bespoke">Bespoke</a>.</p></header>
    ${d.orders.length ? d.orders.map(o => `<article class="ord"><header><b>${esc(o.ref)}</b><span class="muted">${day(o.created_at)}</span><span class="pill">${esc(o.status)}</span><span class="pill${o.paid ? ' ok' : ''}">${o.paid ? 'Paid' : 'Payment due'}</span></header>
      <ul>${o.items.map(i => { const p = i.slug && bySlug[i.slug]; return `<li><span>${esc(i.title)}<span class="muted"> · ${esc(i.article || '')} · ${esc(i.colour || '')} · ${i.unit === 'metre' ? i.qty + ' m' : i.qty + (i.qty === 1 ? ' piece' : ' pieces')}</span></span>${p ? (p.status === 'available' ? `<a href="/products/${esc(p.slug)}/">Order again</a>` : '<span class="muted">Sold out</span>') : ''}</li>`; }).join('')}</ul>
      <footer><span>Total <b>${money(o.total)}</b></span><a href="https://wa.me/${WA}?text=${encodeURIComponent('Hi ENZO, please send the invoice for order ' + o.ref)}" target="_blank" rel="noopener">Ask for the invoice on WhatsApp</a></footer></article>`).join('')
      : '<p class="muted">No orders yet. Orders placed while you are signed in appear here, with delivery and payment status.</p><a class="btn" href="/collections/all/">Shop fabric</a>'}`);
}

async function saved() {
  const [list, all] = await Promise.all([A.api('/saved'), products()]);
  const bySlug = Object.fromEntries(all.map(p => [p.slug, p]));
  const groups = {};
  list.forEach(s => { (groups[s.list] = groups[s.list] || []).push(s); });
  view(`<header class="acct-h"><h1 class="h big-h">My collections</h1><p class="muted">Fabric and shades you saved. Save from any product page with "Save to my collection".</p></header>
    ${Object.keys(groups).length ? Object.entries(groups).map(([name, items]) => `<section class="blk"><h2 class="h">${esc(name)}</h2><ul class="mini">${items.map(s => { const p = bySlug[s.slug]; return p ? `<li><a href="/products/${esc(p.slug)}/"><img src="${esc(p.image)}" alt="" loading="lazy" width="160" height="200"><span>${esc(p.title)}</span><span class="muted">${p.status === 'available' ? money(p.price) : 'Sold'}</span></a><button type="button" class="linkish" data-rm="${esc(s.slug)}" data-list="${esc(name)}">Remove</button></li>` : ''; }).join('')}</ul></section>`).join('')
      : '<p class="muted">Nothing saved yet.</p><a class="btn" href="/collections/all/">Browse fabric</a>'}`);
  $$('[data-rm]').forEach(b => { b.onclick = () => A.api('/saved', { method: 'DELETE', body: { slug: b.dataset.rm, list: b.dataset.list } }).then(saved); });
}

async function membership() {
  const d = await A.api('/rewards');
  if (!d.enabled) { view(`<header class="acct-h"><h1 class="h big-h">Membership</h1></header><p class="intro">ENZO membership is being prepared. Every order you place while signed in already counts towards it.</p>`); return; }
  const date = t => new Date(t.replace(' ', 'T') + 'Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const STATUS = { issued: 'Ready to use', used: 'Used', cancelled: 'Cancelled', expired: 'Expired' };
  const reward = r => {
    const short = d.points < r.cost_points, out = r.kind === 'partner' && !r.left;
    return `<li class="rw"><div><b>${esc(r.name)}</b><span>${r.kind === 'enzo' ? `${money(r.value_pkr)} off ENZO fabric${r.min_total ? ` on a bag of ${money(r.min_total)} or more` : ''}` : `From ${esc(r.partner)}`}. Valid ${r.valid_days} days.</span>${r.terms ? `<span>${esc(r.terms)}</span>` : ''}</div>
      <div class="rw-buy"><b>${r.cost_points.toLocaleString('en-US')} points</b><button type="button" class="btn${short || out ? ' ghost' : ''}" data-redeem="${r.id}"${short || out ? ' disabled' : ''}>${out ? 'Out of stock' : short ? `${(r.cost_points - d.points).toLocaleString('en-US')} more points` : 'Get voucher'}</button></div></li>`;
  };
  const voucher = v => `<li class="vc vc-${v.status}"><div><b>${esc(v.name)}</b><span>${STATUS[v.status]}${v.status === 'issued' ? ` until ${date(v.expires_at)}` : v.order_ref ? ` on ${esc(v.order_ref)}` : ''}</span>
      ${v.status === 'issued' ? (v.kind === 'enzo' ? `<span>Enter this code in the code box when you reserve.</span>` : `<span>Show or enter this code at ${esc(v.partner)}.</span>`) : ''}</div>
      <code class="vc-code">${esc(v.kind === 'partner' ? v.partner_code : v.code)}</code></li>`;
  view(`<header class="acct-h"><h1 class="h big-h">Membership</h1></header>
    <div class="idcard"><span>${d.tier ? esc(d.tier.name) : 'Your points'}</span><b>${d.points.toLocaleString('en-US')} points</b>${d.points_per_100_pkr ? `<span>You earn ${d.points_per_100_pkr} points for every PKR 100 you spend on fabric, added when your order is delivered.</span>` : ''}</div>
    ${d.tier && d.tier.benefits ? `<p>${esc(d.tier.benefits)}</p>` : ''}
    <section class="blk"><h2 class="h">Spend your points</h2>${d.rewards.length ? `<ul class="rws">${d.rewards.map(reward).join('')}</ul>` : '<p class="muted">Rewards are on their way.</p>'}<p class="err" role="alert"></p></section>
    <section class="blk"><h2 class="h">My vouchers</h2>${d.vouchers.length ? `<ul class="rws">${d.vouchers.map(voucher).join('')}</ul>` : '<p class="muted">Vouchers you get with points show here.</p>'}</section>`);
  document.querySelectorAll('[data-redeem]').forEach(b => {
    b.onclick = async () => {
      const r = d.rewards.find(x => String(x.id) === b.dataset.redeem), err = document.querySelector('#view .err');
      if (!confirm(`Spend ${r.cost_points} points on "${r.name}"?`)) return;
      b.disabled = true; err.textContent = '';
      try { await A.api('/rewards/redeem', { method: 'POST', body: { reward_id: r.id } }); await membership(); }
      catch (e) { err.textContent = A.words(e); b.disabled = false; }
    };
  });
}

/* ---------- measurements ---------- */
async function measurements(arg) {
  if (arg) return editProfile(arg === 'new' ? null : Number(arg));
  const list = await A.api('/profiles');
  view(`<header class="acct-h"><h1 class="h big-h">Measurements</h1><p class="muted">Save measurements for yourself and your family. Each bespoke order keeps its own copy, so changing a profile later never changes an order already placed.</p></header>
    <a class="btn" href="#measurements/new">Add measurements</a>
    <div class="profiles">${list.map(p => `<article class="prof"><h2>${esc(p.name)}</h2><p class="muted">${p.method === 'garment' ? 'From a kameez that fits' : 'Body measurements'} · ${p.unit === 'cm' ? 'cm' : 'inches'} · ${esc(CFG.fits[p.fit] || p.fit)}</p>
      <p>${p.complete ? '<span class="pill ok">Complete</span>' : `<span class="pill">Draft: ${Object.keys(p.vals).length} of ${CFG.fields.length}</span>`} <span class="muted">Updated ${day(p.updated_at)}</span></p>
      <div class="prof-a"><a href="#measurements/${p.id}">Open</a><button type="button" class="linkish" data-dup="${p.id}">Duplicate</button><button type="button" class="linkish" data-del="${p.id}">Delete</button></div></article>`).join('') || '<p class="muted">No measurement profiles yet.</p>'}</div>`);
  $$('[data-dup]').forEach(b => { b.onclick = async () => { const p = list.find(x => x.id === Number(b.dataset.dup)); await A.api('/profiles', { method: 'POST', body: { ...p, name: (p.name + ' (copy)').slice(0, 60) } }); measurements(); }; });
  $$('[data-del]').forEach(b => { b.onclick = async () => { const p = list.find(x => x.id === Number(b.dataset.del)); if (b.dataset.sure) { await A.api('/profiles/' + p.id, { method: 'DELETE' }); measurements(); } else { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; } }; });
}

async function editProfile(id, after) {
  const p = id ? await A.api('/profiles/' + id) : { name: '', method: 'body', unit: 'in', vals: {}, fit: 'regular', prefs: {} };
  const state = { unit: p.unit, method: p.method, vals: { ...p.vals }, fit: p.fit, prefs: { ...p.prefs } };
  view(`<header class="acct-h"><a class="back" href="${after ? '#bespoke/new' : '#measurements'}">← ${after ? 'Back to your order' : 'All measurements'}</a><h1 class="h big-h">${id ? esc(p.name) : 'New measurements'}</h1></header>
    <form id="pf" novalidate class="pf">
      <label>Profile name<input name="name" maxlength="60" required value="${esc(p.name)}" placeholder="My measurements, Father, Brother…"></label>
      <fieldset class="chips-in"><legend>How are you measuring?</legend>${Object.entries(CFG.methods).map(([k, m]) => `<label><input type="radio" name="method" value="${k}"${p.method === k ? ' checked' : ''}><span>${esc(m.label)}</span></label>`).join('')}</fieldset>
      <p class="note" data-method-intro>${esc(CFG.methods[p.method].intro)}</p>
      <details class="guide"><summary>How to measure well</summary><ol><li>Use a soft tailor's tape, not a metal one.</li><li>Wear a thin shirt, or measure a kameez laid flat with no folds.</li><li>Keep the tape level and snug, never tight. Breathe normally.</li><li>Ask someone to help for the shoulder, back and length measurements.</li><li>Measure twice. If the numbers differ, use the larger one.</li><li>Not sure about one? Leave it empty and save a draft; ENZO checks every measurement before cutting.</li></ol></details>
    </form>
    <div id="studio"></div>
    <form id="pf2" novalidate class="pf">
      <fieldset class="chips-in"><legend>Fit</legend>${Object.entries(CFG.fits).map(([k, l]) => `<label><input type="radio" name="fit" value="${k}"${p.fit === k ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</fieldset>
      <p class="note">Your measurements are kept exactly as you enter them. The fit tells the tailor how much room to add.</p>
      <div class="grid2">${[['shirt', 'Shirt looseness'], ['sleeve', 'Sleeves'], ['shalwar', 'Shalwar fit'], ['length', 'Lengths'], ['other', 'Anything else']].map(([k, l]) => `<label>${l} <span class="muted">(optional)</span><textarea name="${k}" maxlength="400" rows="2">${esc(p.prefs[k] || '')}</textarea></label>`).join('')}</div>
      <p class="err" role="alert"></p><div class="actions2"><button class="btn">Save measurements</button></div><p class="muted" data-count></p></form>`);
  const st = studio($('#studio'), CFG, state, { onChange: () => count(), start: CFG.fields[0].id });
  const count = () => { $('[data-count]').textContent = `${st.filled()} of ${st.total} measurements filled in.${st.filled() < st.total ? ' You can save a draft and finish later.' : ''}`; };
  count();
  $('#pf').addEventListener('change', e => { if (e.target.name === 'method') { st.setMethod(e.target.value); $('[data-method-intro]').textContent = CFG.methods[e.target.value].intro; } });
  $('#pf2').onsubmit = async e => {
    e.preventDefault();
    const err = $('.err', e.target), b = $('button', e.target), f1 = formVals($('#pf')), f2 = formVals(e.target);
    err.textContent = '';
    if (!f1.name) { err.textContent = 'Give the profile a name.'; $('#pf input[name=name]').focus(); return; }
    if (!st.valid()) { err.textContent = 'Some measurements look mistyped. They are marked in red.'; return; }
    busy(b, true);
    try {
      const body = { name: f1.name, method: f1.method, unit: state.unit, vals: state.vals, fit: f2.fit, prefs: { shirt: f2.shirt, sleeve: f2.sleeve, shalwar: f2.shalwar, length: f2.length, other: f2.other } };
      const r = await A.api(id ? '/profiles/' + id : '/profiles', { method: id ? 'PUT' : 'POST', body });
      if (after) { after(r); return; }
      location.hash = '#measurements';
    } catch (x) { err.textContent = x.message; busy(b, false); }
  };
}

/* ---------- ENZO Bespoke ---------- */
// #bespoke/new_<fabric slug>_<standard|designer>: started from a product page, so the fabric and package are already chosen
function startFrom(fabric, pkg) {
  Object.keys(W).forEach(k => delete W[k]);
  W.fabric = fabric; if (pkg === 'standard' || pkg === 'designer') W.package = pkg;
  W.step = W.package ? 3 : 2; W.from = fabric;
  try { sessionStorage.removeItem('enzo-bespoke'); } catch (x) { /* nothing to clear */ }
  history.replaceState(null, '', '#bespoke/new');
  return wizard();
}
async function bespoke(arg) {
  const m = /^new_([a-z0-9-]+)_(standard|designer)$/.exec(arg || '');
  if (m) return startFrom(m[1], m[2]);
  if (arg === 'new') return wizard();
  if (arg) return bespokeOrder(arg);
  const [list, c] = await Promise.all([A.api('/bespoke/orders'), catalogue()]);
  view(`<header class="acct-h"><h1 class="h big-h">ENZO Bespoke</h1><p class="intro">Choose an ENZO fabric. We stitch it to your measurements and track it through the workshop.</p></header>
    ${c.enabled ? `<div class="pk2">${pkgCard('standard', c)}${pkgCard('designer', c)}</div><a class="btn" href="#bespoke/new">Start a bespoke order</a>` : '<p class="note">Bespoke orders are paused for now. Message us on WhatsApp for stitching.</p>'}
    <section class="blk"><h2 class="h">My bespoke orders</h2>${list.length ? list.map(o => `<a class="row-l" href="#bespoke/${esc(o.ref)}"><span><b>${esc(o.ref)}</b>${o.suits} × ${esc(o.fabric.title)} · ${o.package === 'designer' ? 'Designer' : 'Standard'} · ${day(o.created_at)}</span><span>${stTag(o.status)} ${money(o.total)}</span></a>`).join('') : '<p class="muted">None yet.</p>'}</section>`);
}
const pkgCard = (k, c, sel) => `<div class="pkg${sel ? ' on' : ''}"><p class="eyebrow">${k === 'designer' ? 'Package B' : 'Package A'}</p><h3>${k === 'designer' ? 'Designer custom tailoring' : 'Standard custom tailoring'}</h3><p class="pkg-p">${money(c[k + '_price'])} <span>per suit</span></p><ul>${(c[k + '_includes'] || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`;

async function bespokeOrder(ref) {
  const o = await A.api('/bespoke/orders/' + encodeURIComponent(ref));
  const at = FLOW.indexOf(o.status), me = o.measurements;
  view(`<header class="acct-h"><a class="back" href="#bespoke">← Bespoke</a><h1 class="h big-h">${esc(o.ref)}</h1><p class="muted">Placed ${day(o.created_at)} · ${stTag(o.status)}</p></header>
    ${o.status === 'cancelled' ? `<p class="note">Cancelled: ${esc(o.cancel_reason)}</p>` : `<ol class="track">${FLOW.map((s, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><span>${esc(TS[s])}</span>${o.events.filter(e => e.status === s).slice(-1).map(e => `<small>${day(e.at)}</small>`).join('')}</li>`).join('')}</ol>`}
    <div class="grid2"><section class="blk"><h2 class="h">Your suit</h2><dl class="dl">
      <div><dt>Fabric</dt><dd>${esc(o.fabric.title)} (${esc(o.fabric.code)})</dd></div><div><dt>Shade</dt><dd>${esc(o.fabric.colour)}</dd></div>
      <div><dt>Suits</dt><dd>${o.suits}</dd></div><div><dt>Tailoring</dt><dd>${o.package === 'designer' ? 'Designer' : 'Standard'}</dd></div>
      ${o.collar ? `<div><dt>Collar</dt><dd>${esc(o.collar.name)}</dd></div><div><dt>Sleeve</dt><dd>${esc(o.sleeve.name)}</dd></div>` : ''}
      <div><dt>Measurements</dt><dd>${esc(me.profile)} · ${esc(CFG.fits[me.fit] || me.fit)}</dd></div></dl></section>
    <section class="blk"><h2 class="h">Price</h2><dl class="dl">
      <div><dt>Fabric ${o.suits} × ${money(o.fabric.price)}</dt><dd>${money(o.fabric_total)}</dd></div><div><dt>Tailoring ${o.suits} × ${money(o.package_price)}</dt><dd>${money(o.tailoring_total)}</dd></div>
      ${o.other_charges ? `<div><dt>Delivery and other</dt><dd>${money(o.other_charges)}</dd></div>` : ''}<div class="tot"><dt>Total</dt><dd>${money(o.total)}</dd></div><div><dt>Paid</dt><dd>${money(o.paid_amount)}</dd></div></dl>
      <p class="note">We confirm the fabric and your measurements on WhatsApp before cutting. Payment by Raast once confirmed.</p></section></div>
    <section class="blk"><h2 class="h">Updates</h2><ul class="tl">${o.events.slice().reverse().map(e => `<li>${esc(e.text)}<small>${day(e.at)}</small></li>`).join('')}</ul></section>
    <a class="btn ghost" href="https://wa.me/${WA}?text=${encodeURIComponent('Hi ENZO, about my bespoke order ' + o.ref)}" target="_blank" rel="noopener">Ask about this order on WhatsApp</a>`);
}

// the guided order: fabric, package, measurements, review, design, quantity, summary, send
const W = { step: 1 };
async function wizard() {
  const [c, profiles, addrs] = await Promise.all([catalogue(true), A.api('/profiles'), A.api('/addresses')]);
  if (!c.enabled) { view('<p class="note">Bespoke orders are paused for now. Message us on WhatsApp.</p>'); return; }
  if (!W.key) W.key = crypto.randomUUID();
  // never land on a step whose earlier choices are missing (or no longer available)
  if (W.fabric && !c.fabrics.some(f => f.slug === W.fabric)) delete W.fabric;
  if (W.profile && !profiles.some(p => p.id === W.profile)) delete W.profile;
  if (!W.step || !W.fabric) W.step = Math.min(W.step || 1, 1);
  else if (!W.package) W.step = Math.min(W.step, 2);
  else if (!W.profile) W.step = Math.min(W.step, 3);
  const steps = ['Fabric', 'Package', 'Measurements', 'Check', ...(W.package === 'designer' ? ['Design'] : []), 'Suits', 'Summary'];
  const stepName = steps[W.step - 1] || 'Fabric';
  const nav = `<ol class="wz-steps">${steps.map((s, i) => `<li class="${i + 1 < W.step ? 'done' : i + 1 === W.step ? 'now' : ''}">${s}</li>`).join('')}</ol>`;
  const fab = c.fabrics.find(f => f.slug === W.fabric), prof = profiles.find(p => p.id === W.profile);
  const foot = (ok, label = 'Continue') => `<div class="wz-foot">${W.step > 1 ? '<button type="button" class="btn ghost" data-back>Back</button>' : ''}<button type="button" class="btn" data-next${ok ? '' : ' disabled'}>${label}</button></div>`;
  const picked = fab && W.from === fab.slug ? `<div class="wz-from">${fab.image ? `<img src="${esc(fab.image)}" alt="" width="64" height="80">` : `<i style="background:${esc(fab.colour_hex)}"></i>`}<span><small>Your fabric</small><b>${esc(fab.title)}</b>${money(fab.price)} a piece${W.package ? ` · ${W.package === 'designer' ? 'Designer' : 'Standard'} tailoring ${money(c[W.package + '_price'])} a suit` : ''}</span><a href="/products/${esc(fab.slug)}/">Change</a></div>` : '';
  let html = `<header class="acct-h"><a class="back" href="#bespoke">← Bespoke</a><h1 class="h big-h">New bespoke order</h1></header>${picked}${nav}`;
  if (stepName === 'Fabric') {
    html += `<h2 class="h">1. Choose your fabric</h2><p class="muted">One 4 m piece makes one shalwar kameez. Only fabric in stock is shown.</p>
      <ul class="fab">${c.fabrics.map(f => `<li><label class="${W.fabric === f.slug ? 'on' : ''}"><input type="radio" name="fab" value="${esc(f.slug)}"${W.fabric === f.slug ? ' checked' : ''}>${f.image ? `<img src="${esc(f.image)}" alt="" loading="lazy" width="160" height="200">` : `<i style="background:${esc(f.colour_hex)}"></i>`}<b>${esc(f.title)}</b><span>${esc(f.article)} · ${esc(f.colour)}${f.grade ? ' · Grade ' + esc(f.grade) : ''}</span><span>${money(f.price)} a piece · ${f.max} in stock</span></label></li>`).join('') || '<li class="muted">No fabric is in stock for bespoke right now.</li>'}</ul>${foot(!!fab)}`;
  } else if (stepName === 'Package') {
    html += `<h2 class="h">2. Choose your tailoring</h2><div class="pk2">${['standard', 'designer'].map(k => `<label class="pk-pick"><input type="radio" name="pkg" value="${k}"${W.package === k ? ' checked' : ''}>${pkgCard(k, c, W.package === k)}</label>`).join('')}</div>${foot(!!W.package)}`;
  } else if (stepName === 'Measurements') {
    html += `<h2 class="h">3. Whose measurements?</h2>${profiles.length ? `<ul class="pick">${profiles.map(p => `<li><label class="${W.profile === p.id ? 'on' : ''}"><input type="radio" name="prof" value="${p.id}"${W.profile === p.id ? ' checked' : ''}><b>${esc(p.name)}</b><span>${p.complete ? 'Complete' : `Draft: ${Object.keys(p.vals).length} of ${CFG.fields.length}`} · ${p.unit === 'cm' ? 'cm' : 'inches'} · updated ${day(p.updated_at)}</span></label></li>`).join('')}</ul>` : '<p class="muted">You have no saved measurements yet.</p>'}
      <button type="button" class="btn ghost" data-newprof>Enter new measurements</button>${foot(!!prof)}`;
  } else if (stepName === 'Check') {
    html += `<h2 class="h">4. Check the measurements</h2><p class="muted">Tap any point to see how it was measured. Change a number with "Edit these measurements".</p><div id="studio"></div>
      ${prof.complete ? '' : `<p class="err">This profile is a draft: ${CFG.fields.length - Object.keys(prof.vals).length} measurements are missing. Fill them in to continue.</p>`}
      <button type="button" class="btn ghost" data-editprof>Edit these measurements</button>${foot(prof.complete)}`;
  } else if (stepName === 'Design') {
    const g = kind => `<ul class="dz">${c.designs.filter(d => d.kind === kind).map(d => `<li><label class="${W[kind] === d.id ? 'on' : ''}"><input type="radio" name="${kind}" value="${d.id}"${W[kind] === d.id ? ' checked' : ''}>${designArt(d)}<b>${esc(d.name)}</b><span>${esc(d.description)}</span></label></li>`).join('')}</ul>`;
    html += `<h2 class="h">5. Collar and sleeves</h2><h3 class="sub-h">Collar</h3>${g('collar')}<h3 class="sub-h">Sleeve and cuff</h3>${g('sleeve')}${foot(!!(W.collar && W.sleeve))}`;
  } else if (stepName === 'Suits') {
    W.suits = Math.min(W.suits || 1, fab.max);
    html += `<h2 class="h">${steps.indexOf('Suits') + 1}. How many suits?</h2><p class="muted">Each suit uses one piece of ${esc(fab.title)}. ${fab.max} in stock.</p>
      <div class="qty"><button type="button" data-q="-1" aria-label="One fewer">−</button><output>${W.suits}</output><button type="button" data-q="1" aria-label="One more">+</button></div>${foot(true)}`;
  } else {
    let q; try { q = await A.api('/bespoke/quote', { method: 'POST', body: { fabric: W.fabric, package: W.package, suits: W.suits } }); } catch (x) { html += `<p class="err">${esc(x.message)}</p>${foot(false)}`; view(html); bindWizard(c, profiles); return; }
    const col = c.designs.find(d => d.id === W.collar), slv = c.designs.find(d => d.id === W.sleeve);
    html += `<h2 class="h">${steps.length}. Summary</h2><dl class="dl sum">
      <div><dt>Fabric</dt><dd>${esc(fab.title)} · ${esc(fab.colour)}</dd></div><div><dt>Fabric quantity</dt><dd>${W.suits} ${W.suits === 1 ? 'piece' : 'pieces'} (4 m each)</dd></div>
      <div><dt>Suits</dt><dd>${W.suits}</dd></div><div><dt>Tailoring</dt><dd>${W.package === 'designer' ? 'Designer' : 'Standard'} custom tailoring</dd></div>
      ${W.package === 'designer' ? `<div><dt>Collar</dt><dd>${esc(col.name)}</dd></div><div><dt>Sleeve</dt><dd>${esc(slv.name)}</dd></div>` : ''}
      <div><dt>Measurements</dt><dd>${esc(prof.name)} · ${esc(CFG.fits[prof.fit])}</dd></div>
      <div><dt>Tailoring per suit</dt><dd>${money(q.package_price)}</dd></div><div><dt>Tailoring charges</dt><dd>${money(q.tailoring_total)}</dd></div>
      <div><dt>Fabric charges</dt><dd>${money(q.fabric_total)}</dd></div><div><dt>Other charges</dt><dd>${q.other_charges ? money(q.other_charges) : 'Delivery agreed on WhatsApp'}</dd></div>
      <div class="tot"><dt>Total</dt><dd>${money(q.total)}</dd></div></dl>
      <form id="sf" novalidate>${addrs.length ? `<label>Deliver to<select name="address_id"><option value="">Pickup in Lahore, or agree on WhatsApp</option>${addrs.map(a => `<option value="${a.id}"${a.is_default ? ' selected' : ''}>${esc((a.label ? a.label + ': ' : '') + a.address + ', ' + a.city)}</option>`).join('')}</select></label>` : '<p class="muted">Add a delivery address in <a href="/account/settings/">Settings</a>, or we agree delivery on WhatsApp.</p>'}
      <label>Instructions for the tailor <span class="muted">(optional)</span><textarea name="note" maxlength="1000" rows="3"></textarea></label>
      <p class="note">ENZO checks the fabric and your measurements, then confirms on WhatsApp before cutting. Nothing is charged until then.</p><p class="err" role="alert"></p>
      <div class="wz-foot"><button type="button" class="btn ghost" data-back>Back</button><button class="btn">Send my order to ENZO</button></div></form>`;
  }
  view(html);
  bindWizard(c, profiles);
}
function bindWizard(c, profiles) {
  const v = $('#view'), steps = () => ['Fabric', 'Package', 'Measurements', 'Check', ...(W.package === 'designer' ? ['Design'] : []), 'Suits', 'Summary'];
  v.onchange = e => {
    const t = e.target;
    if (t.name === 'fab') W.fabric = t.value; else if (t.name === 'pkg') W.package = t.value; else if (t.name === 'prof') W.profile = Number(t.value);
    else if (t.name === 'collar' || t.name === 'sleeve') W[t.name] = Number(t.value); else return;
    wizard();
  };
  const on = (s, fn) => { const b = $(s, v); if (b) b.onclick = fn; };
  on('[data-next]', () => { W.step = Math.min(W.step + 1, steps().length); wizard().then(() => scrollTo(0, 0)); });
  on('[data-back]', () => { W.step = Math.max(1, W.step - 1); wizard(); });
  on('[data-newprof]', () => editProfile(null, r => { W.profile = r.id; W.step = 4; location.hash = '#bespoke/new'; wizard(); }));
  on('[data-editprof]', () => editProfile(W.profile, () => { W.step = 4; wizard(); }));
  $$('[data-q]', v).forEach(b => { b.onclick = () => { const max = c.fabrics.find(f => f.slug === W.fabric).max; W.suits = Math.max(1, Math.min(max, (W.suits || 1) + Number(b.dataset.q))); $('output', v).textContent = W.suits; }; });
  const st = $('#studio', v);
  if (st) { const p = profiles.find(x => x.id === W.profile); studio(st, CFG, { unit: p.unit, method: p.method, vals: { ...p.vals }, fit: p.fit, prefs: p.prefs }, { readOnly: true }); }
  const sf = $('#sf', v);
  if (sf) sf.onsubmit = async e => {
    e.preventDefault();
    const err = $('.err', sf), b = $('button.btn:not(.ghost)', sf), f = formVals(sf);
    err.textContent = ''; busy(b, true);
    try {
      const r = await A.api('/bespoke/orders', { method: 'POST', body: { request_key: W.key, fabric: W.fabric, package: W.package, suits: W.suits, profile_id: W.profile, collar_id: W.collar, sleeve_id: W.sleeve, address_id: f.address_id ? Number(f.address_id) : null, note: f.note } });
      Object.keys(W).forEach(k => delete W[k]); W.step = 1;
      location.hash = '#bespoke/' + r.ref;
    } catch (x) { err.textContent = x.message; busy(b, false); }
  };
}

/* ---------- settings ---------- */
async function settings() {
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === 'settings'));
  const [me, addrs] = await Promise.all([A.api('/me'), A.api('/addresses')]);
  const a = me.account, u = A.user(), pw = u.providerData.some(p => p.providerId === 'password');
  view(`<header class="acct-h"><h1 class="h big-h">Settings</h1><p class="muted">${esc(a.customer_no)} · registered ${day(a.created_at)}</p></header>
    <form id="pf" class="blk" novalidate><h2 class="h">My profile</h2>
      <label>Full name<input name="name" maxlength="80" required value="${esc(a.name)}" autocomplete="name"></label>
      <label>Mobile number<input name="phone" type="tel" maxlength="20" value="${esc(a.phone)}" autocomplete="tel"></label>
      <label>City<input name="city" maxlength="60" value="${esc(a.city)}"></label>
      <label>You are buying as<select name="category">${Object.entries(CATS).map(([k, l]) => `<option value="${k}"${a.category === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Business name <span class="muted">(optional)</span><input name="business_name" maxlength="120" value="${esc(a.business_name)}"></label>
      <label>Business address <span class="muted">(optional)</span><textarea name="business_address" maxlength="400" rows="2">${esc(a.business_address)}</textarea></label>
      <label class="check"><input type="checkbox" name="news_ok"${a.news_ok ? ' checked' : ''}> Message me about new fabric and offers</label>
      <p class="err" role="alert"></p><button class="btn">Save profile</button></form>
    <section class="blk"><h2 class="h">Addresses</h2><div data-addrs>${addrs.map(x => `<div class="row-l"><span><b>${esc(x.label || 'Address')}</b>${esc(x.address)}, ${esc(x.city)}${x.is_default ? ' · default' : ''}</span><button type="button" class="linkish" data-adel="${x.id}">Remove</button></div>`).join('') || '<p class="muted">No saved addresses.</p>'}</div>
      <details class="guide"><summary>Add an address</summary><form id="af" novalidate><label>Label <span class="muted">(Home, Shop…)</span><input name="label" maxlength="40"></label><label>Name<input name="name" maxlength="80" value="${esc(a.name)}"></label><label>Phone<input name="phone" type="tel" maxlength="20" value="${esc(a.phone)}"></label><label>Address<textarea name="address" maxlength="400" rows="2" required></textarea></label><label>City<input name="city" maxlength="60" required value="${esc(a.city)}"></label><label class="check"><input type="checkbox" name="is_default"> Use as my default address</label><p class="err" role="alert"></p><button class="btn">Save address</button></form></details></section>
    <section class="blk"><h2 class="h">Sign-in and security</h2><dl class="dl"><div><dt>Email</dt><dd>${esc(u.email)} ${u.emailVerified ? '<span class="pill ok">Confirmed</span>' : '<a href="/account/verify/">Confirm it</a>'}</dd></div><div><dt>Signs in with</dt><dd>${pw ? 'Email and password' : ''}${pw && u.providerData.length > 1 ? ', ' : ''}${u.providerData.some(p => p.providerId === 'google.com') ? 'Google' : ''}</dd></div></dl>
      ${pw ? '<button type="button" class="btn ghost" data-pw>Email me a link to change my password</button>' : ''}<p class="note" data-pwmsg></p>
      <button type="button" class="btn ghost" data-out2>Sign out on this device</button>
      <p class="note">To close your account and delete your data, message us on <a href="https://wa.me/${WA}?text=${encodeURIComponent('Hi ENZO, please close my account ' + a.customer_no)}" target="_blank" rel="noopener">WhatsApp</a>. Records we must keep for orders are kept as the law requires.</p></section>`);
  const pf = $('#pf');
  pf.onsubmit = async e => { e.preventDefault(); const err = $('.err', pf), b = $('button', pf), v = formVals(pf); err.textContent = ''; busy(b, true); try { await A.api('/profile', { method: 'PUT', body: { ...v, news_ok: !!v.news_ok } }); err.textContent = 'Saved.'; } catch (x) { err.textContent = x.message; } busy(b, false); };
  const af = $('#af');
  af.onsubmit = async e => { e.preventDefault(); const err = $('.err', af), b = $('button', af), v = formVals(af); err.textContent = ''; busy(b, true); try { await A.api('/addresses', { method: 'POST', body: { ...v, is_default: !!v.is_default } }); settings(); } catch (x) { err.textContent = x.message; busy(b, false); } };
  $$('[data-adel]').forEach(b => { b.onclick = () => A.api('/addresses/' + b.dataset.adel, { method: 'DELETE' }).then(settings); });
  const p = $('[data-pw]'); if (p) p.onclick = async () => { busy(p, true); try { await A.resetPassword(u.email); $('[data-pwmsg]').textContent = 'Sent. Open the link in the email to choose a new password.'; } catch (x) { $('[data-pwmsg]').textContent = A.words(x); } busy(p, false); };
  $('[data-out2]').onclick = () => A.logout().then(() => go('/'));
}

/* ---------- "Save to my collection" from a product page: /account/save/?slug=... ---------- */
async function pageSave() {
  const slug = new URLSearchParams(location.search).get('slug') || '';
  const u = await A.ready;
  if (!u) return go('/account/login/?next=' + encodeURIComponent('/account/save/?slug=' + slug));
  try { await A.api('/saved', { method: 'POST', body: { slug, list: 'Saved' } }); go('/account/#saved'); }
  catch (e) { if (e.suspended) return suspended(); if (e.status === 409) return go('/account/register/?complete=1'); root.innerHTML = `<section class="wrap sec narrow"><p class="err">${esc(e.message)}</p><a class="btn ghost" href="/account/#saved">My collections</a></section>`; }
}

/* ---------- start ---------- */
({ login: pageLogin, register: pageRegister, forgot: pageForgot, verify: pageVerify, home: pageHome, settings: pageHome, save: pageSave })[PAGE]().catch(e => {
  root.innerHTML = `<section class="wrap sec narrow"><p class="err">${esc(A.words(e))}</p><a class="btn ghost" href="/account/login/">Sign in again</a></section>`;
});
