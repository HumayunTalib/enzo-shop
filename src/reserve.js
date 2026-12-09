/* Reserving needs an ENZO account with a confirmed email (the server checks both).
   On the bag page this turns the reservation form into "create your account, or sign in":
   the email and phone the customer types become their account, then we email a confirmation link. */
import * as A from './enzo-auth.js';

const form = document.getElementById('reserve');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const box = document.createElement('div');
box.className = 'gate';
let account = null, poll = 0;

function val(n) { return form.elements[n] ? form.elements[n].value.trim() : ''; }
function errOut(html) { const e = form.querySelector('.err'); e.innerHTML = html; }

async function load() {
  const u = await A.ready;
  account = null;
  if (u) { try { const me = await A.api('/me'); account = me.exists ? me.account : null; } catch (e) { if (e.suspended) { box.innerHTML = '<p class="note">This account is suspended. Message us on WhatsApp.</p>'; return; } } }
  draw();
}

function draw() {
  const u = A.user();
  if (u && account) {
    // signed in: fill in what we know, so they do not type it twice
    if (!val('name')) form.elements.name.value = account.name || '';
    if (!val('phone')) form.elements.phone.value = account.phone || '';
    if (!val('city')) form.elements.city.value = account.city || '';
    box.innerHTML = `<p class="who">Reserving as <b>${esc(account.name)}</b> · ${esc(account.customer_no)} · <button type="button" class="linkish" data-out>Not you?</button></p>${u.emailVerified ? '' : verifyHtml(u.email)}`;
  } else if (u) {
    box.innerHTML = `<p class="who">Signed in as <b>${esc(u.email)}</b>. Fill in your name, phone and city: we create your ENZO account when you reserve. <button type="button" class="linkish" data-out>Not you?</button></p>${u.emailVerified ? '' : verifyHtml(u.email)}`;
  } else {
    box.innerHTML = `<fieldset class="acct-in"><legend>Your ENZO account</legend>
      <p class="note">You need an account to reserve. We create it from these details, so the piece is held for you and the order shows in My account. Already registered? Use the same email and password.</p>
      <label>Email<input name="email" type="email" autocomplete="email" maxlength="120" required></label>
      <label>Password <span class="muted">(at least 8 characters)</span><input name="password" type="password" autocomplete="current-password" minlength="8" required></label>
      <button type="button" class="btn ghost" data-google>Continue with Google instead</button>
      <p class="auth-links"><a href="/account/forgot/">Forgot password?</a></p></fieldset>`;
  }
  const out = box.querySelector('[data-out]');
  if (out) out.onclick = () => A.logout().then(() => { account = null; draw(); });
  const g = box.querySelector('[data-google]');
  if (g) g.onclick = async () => { errOut(''); try { await A.google(); await load(); } catch (e) { errOut(esc(A.words(e))); } };
  const r = box.querySelector('[data-resend]');
  if (r) r.onclick = async () => { r.disabled = true; try { await A.resendVerification('/bag/'); r.textContent = 'Sent again'; } catch (e) { errOut(esc(A.words(e))); r.disabled = false; } };
  if (u && !u.emailVerified) watch();
}
const verifyHtml = email => `<div class="verify" role="status"><b>Confirm your email to reserve.</b> We sent a link to ${esc(email)}. Open it, then press <b>Reserve</b> again. Check spam if it is not in your inbox. <button type="button" class="linkish" data-resend>Send the link again</button></div>`;

// once the customer clicks the link in their inbox, this page notices by itself
function watch() {
  clearInterval(poll);
  let n = 0;
  poll = setInterval(async () => {
    if (++n > 180) return clearInterval(poll);   // stop after 15 minutes
    const u = await A.refreshUser().catch(() => null);
    if (u && u.emailVerified) { clearInterval(poll); draw(); errOut('Email confirmed. Press <b>Reserve</b> to send your reservation.'); }
  }, 5000);
}

// Called by shop.js before it sends the reservation. Resolves to a sign-in token, or null when the customer still has a step to do.
async function ensure() {
  errOut('');
  let u = A.user();
  if (!u) {
    const email = val('email'), pw = form.elements.password ? form.elements.password.value : '';
    if (!/^\S+@\S+\.\S+$/.test(email)) { errOut('Enter your email, so we can create your ENZO account.'); form.elements.email.focus(); return null; }
    if (pw.length < 8) { errOut('Choose a password of at least 8 characters (or your existing one).'); form.elements.password.focus(); return null; }
    try { u = await A.register(email, pw, val('name'), '/bag/'); }
    catch (e) {
      if (e.code !== 'auth/email-already-in-use') { errOut(esc(A.words(e))); return null; }
      try { u = await A.login(email, pw); }
      catch (x) { errOut('This email already has an ENZO account and that password does not match. Try again, or <a href="/account/forgot/">reset your password</a>.'); return null; }
    }
  }
  try {
    const me = await A.api('/me');
    account = me.exists ? me.account
      : (await A.api('/register', { method: 'POST', body: { name: val('name'), phone: val('phone'), city: val('city'), category: 'individual' } })).account;
  } catch (e) { errOut(esc(e.message)); draw(); return null; }
  if (!u.emailVerified) {
    await A.refreshUser().catch(() => {});
    u = A.user();
    if (!u.emailVerified) { draw(); return null; }
  }
  draw();
  return A.token(true);   // fresh token, so the server sees the confirmed email
}

if (form) {
  form.querySelector('fieldset').before(box);
  window.enzoReserve = { ensure };
  load();
}
