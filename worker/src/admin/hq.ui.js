/* ENZO HQ modules for the admin: customer accounts, ENZO Bespoke, tailoring settings, membership,
   security centre and Firebase & integrations. Served in front of app.ui.js and plugged in through
   window.ENZO_HQ, so they share its helpers, menu and look. The server checks every permission. */
window.ENZO_HQ = window.ENZO_HQ || [];
window.ENZO_HQ.push(function (H) {
  'use strict';
  var $ = H.$, $$ = H.$$, view = H.view, api = H.api, esc = H.esc, n0 = H.n0, money = H.money, when = H.when, date = H.date, ago = H.ago, wa = H.wa, icon = H.icon;
  var toast = H.toast, fail = H.fail, bind = H.bind, field = H.field, area = H.area, select = H.select, empty = H.empty, head = H.head, section = H.section, dl = H.dl, act = H.act, kpi = H.kpi, can = H.can, pages = H.pages;
  var BASE = H.BASE;

  /* icons for the new menu items (same 24px grid) */
  H.IC.scissors = 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12';
  H.IC.ruler = 'M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2';
  H.IC.id = 'M3 5h18v14H3zM7 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM5.5 16c.5-1.5 2-2.5 3.5-2.5s3 1 3.5 2.5M14 9h5M14 13h4';
  H.IC.pulse = 'M3 12h4l3-8 4 16 3-8h4';
  H.IC.star = 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z';
  H.IC.plug = 'M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4';

  /* menu: new items sit inside the existing groups */
  var group = function (name) { for (var i = 0; i < H.NAV.length; i++) if (H.NAV[i][0] === name) return H.NAV[i][1]; var g = [name, []]; H.NAV.push(g); return g[1]; };
  group('Sales').splice(2, 0, ['accounts', 'Customer accounts', 'id', 'accounts']);
  var sales = H.NAV.findIndex(function (g) { return g[0] === 'Sales'; });
  H.NAV.splice(sales + 1, 0, ['Bespoke', [['bespoke', 'Bespoke orders', 'scissors', 'bespoke'], ['tailoring', 'Tailoring settings', 'ruler', 'bespoke']]]);
  var adm = group('Administration');
  adm.push(['membership', 'Membership', 'star', 'accounts'], ['security', 'Security', 'shield', 'security'], ['system', 'Firebase & integrations', 'plug', 'system']);
  H.TITLES.accounts = 'Customer accounts'; H.TITLES.bespoke = 'Bespoke orders'; H.TITLES.tailoring = 'Tailoring settings';
  H.TITLES.membership = 'Membership'; H.TITLES.security = 'Security'; H.TITLES.system = 'Firebase & integrations';

  var CAT = { individual: 'Individual', retailer: 'Retailer', wholesaler: 'Wholesaler', manufacturer: 'Garment manufacturer', other: 'Other' };
  var stTag = function (s) { return s === 'suspended' ? '<span class="tag dark">Suspended</span>' : '<span class="tag blue">Active</span>'; };
  var TS = { received: 'Order received', verifying: 'Measurements verification', allocated: 'Fabric allocated', cutting: 'Cutting', stitching: 'Stitching', qc: 'Quality inspection', ready: 'Ready for dispatch', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  var FLOW = ['received', 'verifying', 'allocated', 'cutting', 'stitching', 'qc', 'ready', 'dispatched', 'delivered'];
  var bTag = function (s) { return '<span class="tag' + (s === 'received' ? ' dark' : s === 'delivered' ? ' blue' : s === 'cancelled' ? ' plain' : '') + '">' + esc(TS[s] || s) + '</span>'; };
  var pkg = function (p) { return p === 'designer' ? 'Designer' : 'Standard'; };
  var qs = function (o) { return Object.keys(o).filter(function (k) { return o[k] !== '' && o[k] != null; }).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); };

  /* ================= DASHBOARD: ENZO HQ panels under the existing figures ================= */
  var dash = pages[''];
  pages[''] = function (arg, q) {
    return dash(arg, q).then(function () {
      return api('/hq').then(function (d) {
        var c = d.customers, b = d.bespoke, s = d.system, bs = function (k) { return b[k] || 0; };
        var open = FLOW.slice(0, -1).reduce(function (t, k) { return t + bs(k); }, 0);
        var html = section('Customer intelligence') + '<div class="kpis">' +
          kpi('Registered customers', n0(c.total), { hero: 1, href: can('accounts') ? '#/accounts' : '' }) + kpi('New, last 7 days', n0(c.new7), { sub: n0(c.new1) + ' today', href: can('accounts') ? '#/accounts?sort=new' : '' }) +
          kpi('Active, last 30 days', n0(c.active30), { tip: 'Signed in at least once in the last 30 days.' }) + kpi('Returning', n0(c.returning), { tip: 'Accounts with more than one order (shop or bespoke).' }) +
          kpi('Suspended', n0(c.suspended), { alert: c.suspended > 0, href: can('accounts') ? '#/accounts?status=suspended' : '' }) +
          kpi('By category', Object.keys(c.categories).length ? Object.keys(c.categories).map(function (k) { return esc(k) + ' ' + c.categories[k]; }).join('<br>') : '—') + '</div>' +
          section('Bespoke operations', can('bespoke') ? '<a class="btn ghost small" href="#/bespoke?status=open">Open orders</a>' : '') + '<div class="kpis">' +
          kpi('New requests', n0(bs('received')), { alert: bs('received') > 0, href: '#/bespoke?status=received' }) + kpi('Measurement check', n0(bs('verifying')), { href: '#/bespoke?status=verifying' }) +
          kpi('Cutting', n0(bs('cutting') + bs('allocated')), { sub: n0(bs('allocated')) + ' fabric allocated', href: '#/bespoke?status=cutting' }) + kpi('Stitching', n0(bs('stitching')), { href: '#/bespoke?status=stitching' }) +
          kpi('Quality inspection', n0(bs('qc')), { href: '#/bespoke?status=qc' }) + kpi('Ready for dispatch', n0(bs('ready')), { href: '#/bespoke?status=ready', alert: bs('ready') > 0 }) + kpi('All open', n0(open)) + '</div>' +
          section('System health', can('system') ? '<a class="btn ghost small" href="#/system">Run a check</a>' : '') + '<div class="kpis">' +
          kpi('Customer sign-in', s.accounts_on ? 'On' : 'Off', { alert: !s.accounts_on, sub: s.accounts_on ? 'Firebase Authentication' : 'Firebase project not set' }) +
          kpi('Failed admin sign-ins', n0(s.failed_admin_24h), { sub: 'last 24 hours', alert: s.failed_admin_24h >= 5, href: can('security') ? '#/security' : '' }) +
          kpi('Suspended-account requests', n0(s.refused_24h), { sub: 'last 24 hours', href: can('security') ? '#/security' : '' }) + '</div>' +
          (d.recent.length ? section('Recent activity') + '<div class="card flush"><ul class="list" style="padding:6px 20px 12px">' + d.recent.map(function (r) { return '<li><span>' + (r.link ? '<a href="' + esc(r.link) + '">' + esc(r.title) + '</a>' : esc(r.title)) + '<span class="sub">' + (r.kind === 'staff' ? 'Staff action' : 'Customer') + '</span></span><span class="when">' + ago(r.at) + '</span></li>'; }).join('') + '</ul></div>' : '');
        view.insertAdjacentHTML('beforeend', '<div class="hq">' + html + '</div>');
      }).catch(function () {});
    });
  };

  /* ================= Delivery & payment: reservation rules ================= */
  var delivery = pages.delivery;
  if (delivery) pages.delivery = function (arg, q) {
    return delivery(arg, q).then(function () {
      return api('/checkout-config').then(function (d) {
        var S = d.settings, dis = d.can ? '' : ' disabled';
        view.insertAdjacentHTML('beforeend', '<form class="card" id="ckf"><h3>Who can reserve</h3>' +
          '<label class="check"><input type="checkbox" name="require_account"' + (S.require_account ? ' checked' : '') + dis + '> Customers must sign in or create an ENZO account to reserve</label>' +
          '<label class="check"><input type="checkbox" name="require_verified"' + (S.require_verified ? ' checked' : '') + dis + '> …and confirm their email first (Google sign-ins are already confirmed)</label>' +
          '<p class="muted small">Account and email are checked on the server. If the shop server is down, customers can still reserve on WhatsApp.</p><p class="err" role="alert"></p>' + (d.can ? '<button>Save</button>' : '') + '</form>');
        if (d.can) bind($('#ckf'), function (v) { return api('/checkout-config', { method: 'PUT', body: { require_account: !!v.require_account, require_verified: !!v.require_verified } }); }, function () { toast('Checkout rules saved.', 'ok'); });
      }).catch(function () {});
    });
  };

  /* ================= CUSTOMER ACCOUNTS ================= */
  pages.accounts = function (arg, q) {
    if (arg) return accountPage(Number(arg));
    var f = { q: q.get('q') || '', status: q.get('status') || '', category: q.get('category') || '', verified: q.get('verified') || '', sort: q.get('sort') || 'new', page: q.get('page') || 1 };
    return api('/accounts?' + qs(f)).then(function (d) {
      var k = d.counts, link = function (o) { var x = {}; for (var i in f) x[i] = f[i]; for (var j in o) x[j] = o[j]; x.page = o.page || 1; return '#/accounts?' + qs(x); };
      view.innerHTML = head('Customer accounts', 'Everyone who registered on shop.enzolhr.com. Sign-in is handled by Firebase; ENZO never sees passwords.', can('accounts.export') ? dl(BASE + '/accounts.csv?' + qs(f), 'Export CSV') : '') +
        '<div class="kpis">' + kpi('Accounts', n0(k.total), { hero: 1 }) + kpi('New, 7 days', n0(k.new7)) + kpi('Email not verified', n0(k.unverified), { href: link({ verified: '0' }) }) + kpi('Suspended', n0(k.suspended), { alert: k.suspended > 0, href: link({ status: 'suspended' }) }) + '</div>' +
        '<nav class="tabs">' + [['', 'All'], ['active', 'Active'], ['suspended', 'Suspended']].map(function (t) { return '<a href="' + link({ status: t[0] }) + '"' + (t[0] === f.status ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<form class="tools" id="acf"><input class="search" name="q" value="' + esc(f.q) + '" placeholder="Customer ID, name, email, mobile or Firebase UID" aria-label="Search">' +
        '<select name="category" aria-label="Category"><option value="">All categories</option>' + Object.keys(CAT).map(function (c) { return '<option value="' + c + '"' + (c === f.category ? ' selected' : '') + '>' + CAT[c] + '</option>'; }).join('') + '</select>' +
        '<select name="verified" aria-label="Email"><option value="">Any email status</option><option value="1"' + (f.verified === '1' ? ' selected' : '') + '>Email verified</option><option value="0"' + (f.verified === '0' ? ' selected' : '') + '>Not verified</option></select>' +
        '<select name="sort" aria-label="Sort"><option value="new">Newest first</option><option value="old"' + (f.sort === 'old' ? ' selected' : '') + '>Oldest first</option><option value="name"' + (f.sort === 'name' ? ' selected' : '') + '>Name</option><option value="login"' + (f.sort === 'login' ? ' selected' : '') + '>Last sign-in</option><option value="spent"' + (f.sort === 'spent' ? ' selected' : '') + '>Most paid</option></select><button class="ghost">Search</button></form>' +
        '<div class="card flush">' + (d.rows.length ? '<div class="tbl"><table><thead><tr><th>Customer</th><th>Category</th><th>Status</th><th>Registered</th><th>Last sign-in</th><th class="num">Orders</th><th class="num">Paid</th><th class="num">Active bespoke</th><th>Tier</th></tr></thead><tbody>' + d.rows.map(function (a) {
          return '<tr class="click" data-go="#/accounts/' + a.id + '"><td><b>' + esc(a.name || '(no name)') + '</b><span class="sub">' + esc(a.customer_no) + ' · ' + esc(a.email) + (a.email_verified ? '' : ' (not verified)') + (a.phone ? ' · ' + esc(a.phone) : '') + '</span></td><td>' + esc(a.category_label) + (a.business_name ? '<span class="sub">' + esc(a.business_name) + '</span>' : '') + '</td><td>' + stTag(a.status) + '</td><td class="nowrap">' + date(a.created_at) + '</td><td class="nowrap">' + (a.last_login_at ? ago(a.last_login_at) : '—') + '</td><td class="num">' + a.orders + '</td><td class="num">' + money(a.paid) + '</td><td class="num">' + (a.active_bespoke || '—') + '</td><td>' + esc(a.tier || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty('No accounts found', f.q ? 'Try another search.' : 'Accounts appear here as customers register on the shop.', 'users')) + '</div>' +
        (d.pages > 1 ? '<nav class="tabs" aria-label="Pages">' + (d.page > 1 ? '<a href="' + link({ page: d.page - 1 }) + '">← Previous</a>' : '') + '<a class="on">Page ' + d.page + ' of ' + d.pages + ' · ' + n0(d.total) + ' accounts</a>' + (d.page < d.pages ? '<a href="' + link({ page: d.page + 1 }) + '">Next →</a>' : '') + '</nav>' : '');
      $('#acf').onsubmit = function (e) { e.preventDefault(); var v = H.formData(e.target); location.hash = link({ q: v.q, category: v.category, verified: v.verified, sort: v.sort }); };
    });
  };

  function accountPage(id) {
    return api('/accounts/' + id).then(function (d) {
      var a = d.account, M = d.can.manage;
      var html = head(esc(a.name || '(no name)') + ' ' + stTag(a.status), esc(a.customer_no) + ' · ' + esc(a.category_label) + ' · registered ' + date(a.created_at),
        '<div class="actions">' + (a.phone ? '<a class="btn ghost small" href="' + wa(a.phone) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') + (a.email ? '<a class="btn ghost small" href="mailto:' + esc(a.email) + '">Email</a>' : '') + '</div>');
      if (a.status === 'suspended') html += '<p class="note">Suspended: ' + esc(a.suspended_reason) + '. The customer can still sign in to Firebase but every ENZO account page and bespoke request is refused.</p>';
      var paid = d.orders.reduce(function (t, o) { return t + o.paid_amount - o.refunded; }, 0) + d.bespoke.reduce(function (t, o) { return t + o.paid_amount; }, 0);
      html += '<div class="kpis">' + kpi('Shop orders', n0(d.orders.length)) + kpi('Bespoke orders', n0(d.bespoke.length)) + kpi('Paid', money(paid)) + kpi('Measurement profiles', n0(d.profiles.length)) + kpi('Last sign-in', a.last_login_at ? ago(a.last_login_at) : '—', { sub: a.sign_in === 'google.com' ? 'Google' : a.sign_in === 'password' ? 'Email and password' : '' }) + kpi('Points', n0(a.points), { sub: a.tier ? 'Tier: ' + esc(a.tier) : 'No tier' }) + '</div>';
      html += '<div class="split" style="margin-top:16px"><div>';
      html += '<form class="card" id="apf"><h3>Profile</h3><dl class="kv"><dt>Customer ID</dt><dd>' + esc(a.customer_no) + '</dd><dt>Firebase UID</dt><dd><code>' + esc(a.uid) + '</code></dd><dt>Email</dt><dd>' + esc(a.email || '—') + ' ' + (a.email_verified ? '<span class="tag blue">verified</span>' : '<span class="tag plain">not verified</span>') + '</dd><dt>Messages about new fabric</dt><dd>' + (a.news_ok ? 'Agreed' : 'Not agreed') + '</dd></dl>' +
        '<div class="row2">' + field('Name', 'name', a.name, 'maxlength="80"' + (M ? '' : ' disabled')) + field('Mobile', 'phone', a.phone, 'maxlength="20"' + (M ? '' : ' disabled')) + field('City', 'city', a.city, 'maxlength="60"' + (M ? '' : ' disabled')) + select('Category', 'category', Object.keys(CAT).map(function (k) { return [k, CAT[k]]; }), a.category, M ? '' : 'disabled') + '</div>' +
        '<div class="row2">' + field('Business name', 'business_name', a.business_name, 'maxlength="120"' + (M ? '' : ' disabled')) + field('Business address', 'business_address', a.business_address, 'maxlength="400"' + (M ? '' : ' disabled')) + '</div>' +
        area('Staff notes (the customer never sees these)', 'notes', a.notes, 'maxlength="2000"' + (M ? '' : ' disabled')) + '<p class="err" role="alert"></p>' + (M ? '<button>Save</button>' : '<p class="muted small">Your role can view this account but not change it.</p>') + '</form>';
      html += '<div class="card flush"><h3>Shop orders</h3>' + (d.orders.length ? '<div class="tbl"><table><tbody>' + d.orders.map(function (o) { return '<tr' + (can('orders') ? ' class="click" data-go="#/orders/' + o.id + '"' : '') + '><td><b>' + esc(o.ref) + '</b><span class="sub">' + when(o.created_at) + '</span></td><td>' + esc(o.status) + '</td><td class="num">' + money(o.total) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted" style="padding:0 20px 16px">Orders placed while signed in appear here. Guest orders are never matched by phone number.</p>') + '</div>';
      html += '<div class="card flush"><h3>Bespoke orders</h3>' + (d.bespoke.length ? '<div class="tbl"><table><tbody>' + d.bespoke.map(function (o) { return '<tr class="click" data-go="#/bespoke/' + esc(o.ref) + '"><td><b>' + esc(o.ref) + '</b><span class="sub">' + when(o.created_at) + '</span></td><td>' + o.suits + ' × ' + esc(o.fabric.title) + '<span class="sub">' + pkg(o.package) + '</span></td><td>' + bTag(o.status) + '</td><td class="num">' + money(o.total) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted" style="padding:0 20px 16px">No bespoke orders yet.</p>') + '</div>';
      html += '<div class="card"><h3>Measurement profiles</h3>' + (d.measurements_hidden ? '<p class="muted small">Your role cannot see measurement values.</p>' : '') + (d.profiles.length ? d.profiles.map(function (p) {
        return '<details class="mprof"><summary><b>' + esc(p.name) + '</b> · ' + (p.method === 'garment' ? 'from a garment' : 'body') + ' · ' + (p.unit === 'cm' ? 'cm' : 'inches') + ' · ' + esc(p.fit) + (p.complete ? '' : ' · <span class="tag plain">draft</span>') + '<span class="sub">Updated ' + when(p.updated_at) + '</span></summary>' +
          (p.vals ? '<dl class="kv">' + Object.keys(p.vals).map(function (k) { return '<dt>' + esc(k.replace(/^k_/, 'Kameez ').replace(/^s_/, 'Shalwar ').replace(/_/g, ' ')) + '</dt><dd>' + esc(p.vals[k]) + ' ' + (p.unit === 'cm' ? 'cm' : 'in') + '</dd>'; }).join('') + '</dl>' + (p.prefs && Object.keys(p.prefs).length ? '<p class="small">' + Object.keys(p.prefs).map(function (k) { return '<b>' + esc(k) + ':</b> ' + esc(p.prefs[k]); }).join('<br>') + '</p>' : '') : '') + '</details>';
      }).join('') : '<p class="muted">None saved.</p>') + '</div>';
      html += '</div><div>';
      html += '<div class="card"><h3>Account control</h3>' + (M ? '<div class="actions">' + (a.status === 'active' ? '<button type="button" class="danger small" id="susp">Suspend account</button>' : '<button type="button" class="blue small" id="react">Reactivate account</button>') +
        '<button type="button" class="ghost small" id="revoke">Sign out everywhere</button><button type="button" class="ghost small" id="reset"' + (d.reset_ready && a.email && a.sign_in !== 'google.com' ? '' : ' disabled title="Only for email-and-password accounts"') + '>Send password reset email</button><button type="button" class="ghost small" id="msg">Send account message</button></div>' +
        '<p class="muted small" style="margin-top:12px">Suspending ends the customer\'s current sign-ins at once and refuses every account and bespoke request until reactivated. Nothing is deleted. Every action is logged with your name.</p>' : '<p class="muted small">Your role cannot change account status.</p>') + '</div>';
      if (d.can.membership) html += '<div class="card"><h3>Membership</h3><dl class="kv"><dt>Tier</dt><dd>' + esc((function (k) { var t = (d.tiers || []).filter(function (x) { return x.key === k; })[0]; return t ? t.name : (k || 'None'); })(a.tier)) + '</dd><dt>Points</dt><dd>' + n0(a.points) + '</dd></dl><div class="actions" style="margin-top:10px"><button type="button" class="ghost small" id="tier">Change tier</button><button type="button" class="ghost small" id="pts">Add or take away points</button></div>' +
        ((d.vouchers || []).length ? '<h4 style="margin-top:14px">Vouchers</h4><ul class="list">' + d.vouchers.map(function (v) { return '<li><span><b>' + esc(v.name) + '</b><span class="sub">' + esc(v.code) + (v.partner_code ? ' · partner code ' + esc(v.partner_code) : '') + ' · ' + esc(v.status) + (v.order_ref ? ' on ' + esc(v.order_ref) : '') + ' · until ' + date(v.expires_at) + '</span></span>' + (v.status === 'issued' ? '<button type="button" class="ghost small" data-vcancel="' + v.id + '">Cancel</button>' : '') + '</li>'; }).join('') + '</ul>' : '') +
        (d.points.length ? '<h4 style="margin-top:14px">Points history</h4><ul class="list">' + d.points.map(function (p) { return '<li><span>' + esc(p.reason) + '<span class="sub">' + when(p.at) + ' · ' + esc(p.user) + '</span></span><span class="num">' + (p.points > 0 ? '+' : '') + n0(p.points) + '</span></li>'; }).join('') + '</ul>' : '') + '</div>';
      html += '<div class="card"><h3>Addresses</h3>' + (d.addresses.length ? '<ul class="list">' + d.addresses.map(function (x) { return '<li><span>' + (x.label ? '<b>' + esc(x.label) + '</b> · ' : '') + esc(x.address) + ', ' + esc(x.city) + (x.is_default ? ' <span class="tag blue">default</span>' : '') + '<span class="sub">' + esc([x.name, x.phone].filter(Boolean).join(' · ')) + '</span></span></li>'; }).join('') + '</ul>' : '<p class="muted">None saved.</p>') + '</div>';
      html += '<div class="card"><h3>Saved fabric</h3>' + (d.saved.length ? '<ul class="list">' + d.saved.map(function (s) { return '<li><span><a href="https://shop.enzolhr.com/products/' + esc(s.slug) + '/" target="_blank" rel="noopener">' + esc(s.slug) + '</a><span class="sub">' + esc(s.list) + '</span></span><span class="when">' + ago(s.created_at) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">Nothing saved.</p>') + '</div>';
      html += '<div class="card"><h3>Account activity</h3>' + (d.events.length ? '<ul class="timeline">' + d.events.map(function (e) { return '<li>' + esc({ signin: 'Signed in', registered: 'Registered', refused: 'Refused (suspended)', suspended: 'Suspended', reactivated: 'Reactivated', revoked: 'Signed out everywhere', profile: 'Profile changed', bespoke: 'Bespoke order', reset: 'Password reset' }[e.kind] || e.kind) + (e.detail ? ': ' + esc(e.detail) : '') + '<small>' + when(e.at) + '</small></li>'; }).join('') + '</ul>' : '<p class="muted">No activity yet.</p>') + '</div>';
      html += '</div></div>';
      view.innerHTML = html;
      var reload = function (msg) { return function () { toast(msg, 'ok'); accountPage(id); }; };
      if (M) bind($('#apf'), function (v) { return api('/accounts/' + id, { method: 'PUT', body: v }); }, reload('Saved.'));
      var on = function (sel, fn) { var b = $(sel); if (b) b.onclick = fn; };
      on('#susp', function () { act('Suspend ' + esc(a.name), '<p>The customer is signed out now and cannot use their ENZO account until you reactivate it. Orders and measurements are kept.</p>' + field('Reason (kept in the audit log)', 'reason', '', 'required maxlength="200"'), 'Suspend', function (v) { return api('/accounts/' + id + '/suspend', { method: 'POST', body: v }).then(reload('Account suspended.')); }, 'danger'); });
      on('#react', function () { act('Reactivate ' + esc(a.name), field('Note (optional)', 'reason', '', 'maxlength="200"'), 'Reactivate', function (v) { return api('/accounts/' + id + '/reactivate', { method: 'POST', body: v }).then(reload('Account reactivated.')); }); });
      on('#revoke', function () { act('Sign out everywhere', '<p>Every current sign-in of this customer stops working. They can sign in again with their password or Google.</p>', 'Sign out everywhere', function () { return api('/accounts/' + id + '/revoke', { method: 'POST', body: {} }).then(reload('Signed out on every device.')); }); });
      on('#reset', function () { act('Send password reset email', '<p>Firebase emails <b>' + esc(a.email) + '</b> a link to choose a new password. No one at ENZO sees or sets the password.</p>', 'Send email', function () { return api('/accounts/' + id + '/reset', { method: 'POST', body: {} }).then(reload('Reset email sent.')); }); });
      on('#msg', function () { act('Message in the customer\'s account', field('Title', 'title', '', 'required maxlength="100"') + area('Message', 'body', '', 'maxlength="600" rows="3"'), 'Send', function (v) { return api('/accounts/' + id + '/notify', { method: 'POST', body: v }).then(reload('Message sent.')); }); });
      on('#pts', function () { act('Add or take away points', field('Points (use a minus to take away)', 'points', '', 'type="number" required') + field('Reason (the customer sees this in their points history)', 'reason', '', 'required maxlength="160"'), 'Save', function (v) { return api('/accounts/' + id + '/points', { method: 'POST', body: { points: v.points, reason: v.reason } }).then(reload('Points saved.')); }); });
      on('#tier', function () {
        if (!(d.tiers || []).length) { toast('Add membership tiers first, under Membership.', 'err'); return; }
        act('Change membership tier', select('Tier', 'tier', [['', 'No tier']].concat(d.tiers.map(function (t) { return [t.key, t.name]; })), a.tier) + field('Reason', 'reason', '', 'required maxlength="160"'), 'Save', function (v) { return api('/accounts/' + id + '/points', { method: 'POST', body: { tier: v.tier, reason: v.reason } }).then(reload('Tier changed.')); });
      });
      $$('[data-vcancel]').forEach(function (b) { b.onclick = function () { act('Cancel voucher', '<p>The customer can no longer use this voucher.</p><label class="check"><input type="checkbox" name="refund" checked> Give the points back</label>', 'Cancel voucher', function (v) { return api('/vouchers/' + b.getAttribute('data-vcancel') + '/cancel', { method: 'POST', body: { refund_points: !!v.refund } }).then(reload('Voucher cancelled.')); }, 'danger'); }; });
    });
  }

  /* ================= BESPOKE ORDERS ================= */
  pages.bespoke = function (arg, q) {
    if (arg) return bespokePage(arg);
    var st = q.get('status') || 'open', s = q.get('q') || '';
    return api('/bespoke?' + qs({ status: st === 'all' ? '' : st, q: s })).then(function (d) {
      var c = d.counts, n = function (k) { return c[k] || 0; }, open = FLOW.slice(0, -1).reduce(function (t, k) { return t + n(k); }, 0);
      view.innerHTML = head('Bespoke orders', 'Fabric stitched to the customer\'s measurements. Fabric leaves stock when an order reaches "Fabric allocated".') +
        '<nav class="tabs">' + [['open', 'Open', open], ['received', TS.received, n('received')], ['verifying', 'Verification', n('verifying')], ['allocated', 'Allocated', n('allocated')], ['cutting', 'Cutting', n('cutting')], ['stitching', 'Stitching', n('stitching')], ['qc', 'Inspection', n('qc')], ['ready', 'Ready', n('ready')], ['dispatched', 'Dispatched', n('dispatched')], ['delivered', 'Delivered', n('delivered')], ['cancelled', 'Cancelled', n('cancelled')], ['all', 'All', null]].map(function (t) { return '<a href="#/bespoke?status=' + t[0] + '"' + (t[0] === st ? ' class="on"' : '') + '>' + t[1] + (t[2] ? ' <span class="pill">' + t[2] + '</span>' : '') + '</a>'; }).join('') + '</nav>' +
        '<form class="tools" id="bsf"><input class="search" name="q" value="' + esc(s) + '" placeholder="Order number, customer, fabric or tailor" aria-label="Search"><button class="ghost">Search</button></form>' +
        '<div class="card flush">' + (d.rows.length ? '<div class="tbl"><table><thead><tr><th>Order</th><th>Customer</th><th>Fabric</th><th>Package</th><th>Stage</th><th>Tailor</th><th class="num">Total</th><th class="num">Paid</th></tr></thead><tbody>' + d.rows.map(function (o) {
          return '<tr class="click" data-go="#/bespoke/' + esc(o.ref) + '"><td><b>' + esc(o.ref) + '</b><span class="sub">' + when(o.created_at) + '</span></td><td>' + esc(o.customer.name) + '<span class="sub">' + esc(o.customer.customer_no) + ' · ' + esc(o.customer.phone) + '</span></td><td>' + o.suits + ' × ' + esc(o.fabric.title) + '<span class="sub">' + esc(o.fabric.code) + '</span></td><td>' + pkg(o.package) + '</td><td>' + bTag(o.status) + '<span class="sub">' + ago(o.updated_at) + '</span></td><td>' + esc(o.tailor || '—') + '</td><td class="num">' + money(o.total) + '</td><td class="num">' + (o.paid_amount >= o.total ? '<span class="tag blue">Paid</span>' : money(o.paid_amount)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty('No bespoke orders here', 'Orders appear as customers submit them from their ENZO account.', 'scissors')) + '</div>';
      $('#bsf').onsubmit = function (e) { e.preventDefault(); location.hash = '#/bespoke?status=' + st + '&q=' + encodeURIComponent(e.target.q.value); };
    });
  };

  function bespokePage(ref) {
    return api('/bespoke/' + encodeURIComponent(ref)).then(function (d) {
      var o = d.order, C = d.can, f = o.fabric, me = o.measurements, cu = o.customer, closed = o.status === 'cancelled' || o.status === 'delivered';
      var at = FLOW.indexOf(o.status), due = Math.max(0, o.total - o.paid_amount);
      var html = head(esc(o.ref) + ' ' + bTag(o.status), 'Placed ' + when(o.created_at) + ' · ' + pkg(o.package) + ' custom tailoring · ' + o.suits + (o.suits === 1 ? ' suit' : ' suits'),
        '<div class="actions">' + (C.measurements ? '<a class="btn ghost small" href="/secure-admin-portal/print/measure/' + esc(o.ref) + '" target="_blank" rel="noopener">' + icon('print') + 'Measurement sheet</a>' : '') + '<a class="btn ghost small" href="' + wa(cu.phone) + '" target="_blank" rel="noopener">WhatsApp</a></div>');
      // production stage stepper
      html += '<div class="card"><h3>Production</h3><ol class="steps">' + FLOW.map(function (s, i) { return '<li class="' + (o.status === 'cancelled' ? '' : i < at ? 'done' : i === at ? 'now' : '') + '">' + esc(TS[s]) + '</li>'; }).join('') + '</ol>' +
        (o.status === 'cancelled' ? '<p class="note">Cancelled: ' + esc(o.cancel_reason) + '</p>' : '') +
        (C.manage && !closed ? '<div class="actions" style="margin-top:14px">' + FLOW.slice(at + 1).slice(0, 3).map(function (s, i) { return '<button type="button" class="' + (i ? 'ghost small' : 'blue') + '" data-to="' + s + '">' + (i ? 'Skip to ' : 'Move to ') + esc(TS[s]) + '</button>'; }).join('') + (o.status !== 'dispatched' ? '<button type="button" class="danger small" id="bcancel">Cancel order</button>' : '') + '</div>' +
          (o.fabric_allocated ? '<p class="muted small" style="margin-top:10px">' + o.fabric_allocated + ' ' + (o.fabric_allocated === 1 ? 'piece' : 'pieces') + ' taken from stock for this order.</p>' : '<p class="muted small" style="margin-top:10px">Moving to "Fabric allocated" or later takes ' + o.suits + ' ' + (o.suits === 1 ? 'piece' : 'pieces') + ' of ' + esc(f.title) + ' from stock' + (d.stock != null ? ' (' + d.stock + ' in stock now)' : '') + '.</p>') : '') + '</div>';
      html += '<div class="split"><div>';
      // measurements
      html += '<div class="card"><h3>Measurements</h3>' + (me.hidden ? '<p class="muted">Your role cannot see measurements. Profile: ' + esc(me.profile) + '</p>' :
        '<p class="muted small">Profile "' + esc(me.profile) + '" · ' + (me.method === 'garment' ? 'measured from a well-fitting garment' : 'body measurements') + ' · fit: <b>' + esc(me.fit) + '</b> · copied when the order was placed, so later edits to the profile do not change it.</p>' +
        ['kameez', 'shalwar'].map(function (g) { return '<h4 class="mh">' + (g === 'kameez' ? 'Kameez' : 'Shalwar') + '</h4><dl class="kv mkv">' + d.fields.filter(function (x) { return x.piece === g; }).map(function (x) { var v = me.vals[x.id]; return '<dt>' + esc(x.label) + '</dt><dd>' + (v == null ? '—' : esc(v) + ' ' + (me.unit === 'cm' ? 'cm' : 'in')) + '</dd>'; }).join('') + '</dl>'; }).join('') +
        (me.prefs && Object.keys(me.prefs).length ? '<h4 class="mh">Fitting preferences</h4><p class="small">' + Object.keys(me.prefs).map(function (k) { return '<b>' + esc(k) + ':</b> ' + esc(me.prefs[k]); }).join('<br>') + '</p>' : '')) +
        (o.note ? '<p class="note grey"><b>Customer\'s instructions:</b> ' + esc(o.note) + '</p>' : '') + '</div>';
      html += '<div class="grid2"><div class="card"><h3>Collar</h3>' + (o.collar ? '<p><b>' + esc(o.collar.name) + '</b></p><p class="muted small">' + esc(o.collar.description) + '</p>' : '<p>Standard collar</p>') + '</div><div class="card"><h3>Sleeve / cuff</h3>' + (o.sleeve ? '<p><b>' + esc(o.sleeve.name) + '</b></p><p class="muted small">' + esc(o.sleeve.description) + '</p>' : '<p>Standard sleeves</p>') + '</div></div>';
      html += '<div class="card"><h3>History</h3><ul class="timeline">' + d.events.map(function (e) { return '<li>' + (e.public ? '' : '<span class="tag plain">staff only</span> ') + esc(e.text) + '<small>' + when(e.at) + (e.user ? ' · ' + esc(e.user) : '') + '</small></li>'; }).join('') + '</ul>' +
        (C.manage ? '<form id="bnf" style="margin-top:12px">' + area('Add a note', 'text', '', 'maxlength="600" rows="2" required') + '<label class="check"><input type="checkbox" name="public"> Show to the customer (they get a message in their account)</label><p class="err" role="alert"></p><button class="ghost small">Add note</button></form>' : '') + '</div>';
      html += '</div><div>';
      html += '<div class="card"><h3>Customer</h3><p><b>' + esc(cu.name) + '</b><br>' + esc(cu.customer_no) + '<br>' + esc(cu.phone) + (cu.email ? '<br>' + esc(cu.email) : '') + '</p>' + (cu.address ? '<p class="small">Deliver to: ' + esc([cu.delivery_name, cu.address, cu.city, cu.delivery_phone].filter(Boolean).join(', ')) + '</p>' : '<p class="muted small">No delivery address chosen: agree delivery on WhatsApp.</p>') + (d.account && can('accounts') ? '<p class="small"><a href="#/accounts/' + d.account.id + '">Open account' + (d.account.status === 'suspended' ? ' (suspended)' : '') + '</a></p>' : '') + '</div>';
      html += '<div class="card"><h3>Fabric</h3><p><b>' + esc(f.title) + '</b><br>' + esc(f.code) + ' · ' + esc(f.colour) + (f.grade ? ' · Grade ' + esc(f.grade) : '') + '</p><p class="muted small">One piece per suit: ' + o.suits + ' ' + (o.suits === 1 ? 'piece' : 'pieces') + '.' + (d.stock != null ? ' In stock now: ' + d.stock + '.' : ' This fabric is no longer in the admin.') + '</p></div>';
      html += '<div class="card"><h3>Price</h3><dl class="kv"><dt>Fabric ' + o.suits + ' × ' + money(f.price) + '</dt><dd>' + money(o.fabric_total) + '</dd><dt>' + pkg(o.package) + ' tailoring ' + o.suits + ' × ' + money(o.package_price) + '</dt><dd>' + money(o.tailoring_total) + '</dd><dt>Other charges</dt><dd>' + money(o.other_charges) + '</dd><dt class="total">Total</dt><dd class="total">' + money(o.total) + '</dd><dt>Paid</dt><dd>' + money(o.paid_amount) + '</dd><dt class="total">Balance due</dt><dd class="total">' + money(due) + '</dd></dl>' +
        '<div class="actions" style="margin-top:12px">' + (C.pay && !closed && due > 0 ? '<button type="button" class="blue small" id="bpay">Record payment</button>' : '') + (C.manage && !closed ? '<button type="button" class="ghost small" id="bchg">Delivery / other charges</button>' : '') + '</div><p class="muted small" style="margin-top:10px">Prices were fixed when the order was placed. Changing the package prices in Tailoring settings never changes this order.</p></div>';
      html += '<form class="card" id="buf"><h3>Workshop</h3>' + field('Assigned tailor', 'tailor', o.tailor, 'maxlength="80"' + (C.manage ? '' : ' disabled')) + area('Production notes (staff only, printed on the sheet)', 'internal_notes', o.internal_notes, 'maxlength="3000" rows="3"' + (C.manage ? '' : ' disabled')) + '<p class="err" role="alert"></p>' + (C.manage ? '<button>Save</button>' : '') + '</form>';
      html += '</div></div>';
      view.innerHTML = html;
      var reload = function (msg) { return function () { toast(msg, 'ok'); bespokePage(ref); }; };
      var R = '/bespoke/' + encodeURIComponent(ref);
      $$('[data-to]').forEach(function (b) { b.onclick = function () { var to = b.getAttribute('data-to'); act('Move to ' + esc(TS[to]), (FLOW.indexOf(to) >= 2 && !o.fabric_allocated ? '<p class="note">This takes ' + o.suits + ' ' + (o.suits === 1 ? 'piece' : 'pieces') + ' of ' + esc(f.title) + ' out of stock.</p>' : '') + field('Message to the customer (optional)', 'note', '', 'maxlength="300"'), 'Move', function (v) { v.status = to; return api(R + '/status', { method: 'POST', body: v }).then(reload('Stage updated. The customer can see it.')); }); }; });
      var on = function (sel, fn) { var b = $(sel); if (b) b.onclick = fn; };
      on('#bcancel', function () { act('Cancel ' + esc(o.ref), '<p>' + (o.fabric_allocated && at < 3 ? 'The allocated fabric goes back into stock.' : o.fabric_allocated ? 'The fabric has been cut, so it does not go back into stock.' : 'No fabric has been taken from stock.') + '</p>' + field('Reason (the customer sees it)', 'reason', '', 'required maxlength="200"'), 'Cancel order', function (v) { return api(R + '/cancel', { method: 'POST', body: v }).then(reload('Order cancelled.')); }, 'danger'); });
      on('#bpay', function () { act('Record payment', '<p class="muted">Balance due: ' + money(due) + '</p>' + field('Amount, PKR', 'amount', due, 'type="number" min="1" max="' + due + '" required') + field('Bank or Raast reference', 'reference', '', 'maxlength="80"') + '<label class="check"><input type="checkbox" required> I have seen this money arrive</label>', 'Record payment', function (v) { return api(R + '/pay', { method: 'POST', body: v }).then(reload('Payment recorded.')); }); });
      on('#bchg', function () { act('Delivery and other charges', field('Other charges, PKR', 'other_charges', o.other_charges, 'type="number" min="0" required') + field('What for (the customer sees it)', 'reason', '', 'required maxlength="160" placeholder="Delivery to Karachi"'), 'Save', function (v) { return api(R + '/charges', { method: 'POST', body: v }).then(reload('Total updated.')); }); });
      if (C.manage) { bind($('#buf'), function (v) { return api(R + '/update', { method: 'POST', body: v }); }, reload('Saved.')); bind($('#bnf'), function (v) { return api(R + '/note', { method: 'POST', body: v }); }, reload('Note added.')); }
    });
  }

  /* ================= TAILORING SETTINGS ================= */
  pages.tailoring = function () {
    return api('/bespoke-config').then(function (d) {
      var S = d.settings, E = d.can, dis = E ? '' : ' disabled';
      var art = function (x) { return x.image ? '<img src="' + esc(x.image) + '" alt="" width="64" height="64" class="thumb">' : '<span class="tag plain">' + (x.art ? 'built-in drawing' : 'no picture') + '</span>'; };
      view.innerHTML = head('Tailoring settings', 'Package prices and the collar and sleeve designs customers can choose. Prices apply per suit, to new orders only.') +
        '<form class="card" id="tcf"><h3>Packages</h3><label class="check"><input type="checkbox" name="enabled"' + (S.enabled ? ' checked' : '') + dis + '> Taking bespoke orders</label>' +
        '<div class="row3">' + field('Standard custom tailoring, PKR per suit', 'standard_price', S.standard_price, 'type="number" min="0" required' + dis) + field('Designer custom tailoring, PKR per suit', 'designer_price', S.designer_price, 'type="number" min="0" required' + dis) + field('Most suits in one order', 'max_suits', S.max_suits, 'type="number" min="1" max="10"' + dis) + '</div>' +
        '<div class="row2">' + area('Standard includes (one per line)', 'standard_includes', S.standard_includes.join('\n'), 'rows="5"' + dis) + area('Designer includes (one per line)', 'designer_includes', S.designer_includes.join('\n'), 'rows="6"' + dis) + '</div><p class="err" role="alert"></p>' + (E ? '<button>Save packages</button>' : '<p class="muted small">Your role can view these settings but not change them.</p>') + '</form>' +
        ['collar', 'sleeve'].map(function (k) {
          var list = d.designs.filter(function (x) { return x.kind === k; });
          return '<div class="card flush"><h3>' + (k === 'collar' ? 'Collar designs' : 'Sleeve and cuff designs') + '</h3><div class="tbl"><table><thead><tr><th>Picture</th><th>Name</th><th>Order</th><th>Shown to customers</th><th></th></tr></thead><tbody>' + list.map(function (x) {
            return '<tr><td>' + art(x) + '</td><td><b>' + esc(x.name) + '</b><span class="sub">' + esc(x.description) + '</span></td><td class="num">' + x.sort + '</td><td>' + (x.active ? '<span class="tag blue">Shown</span>' : '<span class="tag plain">Hidden</span>') + '</td><td class="nowrap">' + (E ? '<button type="button" class="ghost small" data-edit="' + x.id + '">Edit</button> <label class="btn ghost small">Picture<input type="file" accept="image/*" data-pic="' + x.id + '" hidden></label>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div>' + (E ? '<p style="padding:0 20px 16px"><button type="button" class="ghost small" data-add="' + k + '">' + icon('plus') + 'Add ' + k + ' design</button></p>' : '') + '</div>';
        }).join('') + '<p class="muted small">Orders keep the name and description of the design chosen at the time, so editing or hiding a design never changes past orders.</p>';
      bind($('#tcf'), function (v) { v.enabled = !!v.enabled; return api('/bespoke-config', { method: 'PUT', body: v }); }, function () { toast('Tailoring prices saved. New orders use them.', 'ok'); pages.tailoring(); });
      $$('[data-add]').forEach(function (b) { b.onclick = function () { act('Add ' + b.getAttribute('data-add') + ' design', field('Name', 'name', '', 'required maxlength="60"') + field('Short description', 'description', '', 'maxlength="200"') + field('Position in the list', 'sort', 50, 'type="number" min="0" max="999"') + '<p class="muted small">It stays hidden until you upload a picture and show it.</p>', 'Add', function (v) { v.kind = b.getAttribute('data-add'); return api('/designs', { method: 'POST', body: v }).then(function () { toast('Design added. Upload its picture next.', 'ok'); pages.tailoring(); }); }); }; });
      $$('[data-edit]').forEach(function (b) { b.onclick = function () { var x = d.designs.filter(function (y) { return y.id === Number(b.getAttribute('data-edit')); })[0]; act('Edit ' + esc(x.name), field('Name', 'name', x.name, 'required maxlength="60"') + field('Short description', 'description', x.description, 'maxlength="200"') + field('Position in the list', 'sort', x.sort, 'type="number" min="0" max="999"') + '<label class="check"><input type="checkbox" name="active"' + (x.active ? ' checked' : '') + '> Show to customers</label>', 'Save', function (v) { v.active = !!v.active; return api('/designs/' + x.id, { method: 'PUT', body: v }).then(function () { toast('Design saved.', 'ok'); pages.tailoring(); }); }); }; });
      $$('[data-pic]').forEach(function (inp) { inp.onchange = function () { var file = inp.files[0]; if (!file) return; toWebp(file).then(function (fd) { return api('/designs/' + inp.getAttribute('data-pic') + '/image', { method: 'POST', form: fd }); }).then(function () { toast('Design picture saved.', 'ok'); pages.tailoring(); }).catch(fail); }; });
    });
  };
  // the server takes WebP only (1600 px and 800 px), the same as product photos
  function toWebp(file) {
    var size = function (img, max) { var c = document.createElement('canvas'), s = Math.min(1, max / Math.max(img.width, img.height)); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return new Promise(function (ok) { c.toBlob(ok, 'image/webp', 0.86); }); };
    return createImageBitmap(file).then(function (img) { return Promise.all([size(img, 1600), size(img, 800)]); }).then(function (b) { var fd = new FormData(); fd.append('big', b[0], 'big.webp'); fd.append('small', b[1], 'small.webp'); return fd; });
  }

  /* ================= MEMBERSHIP (foundation) ================= */
  pages.membership = function () {
    return Promise.all([api('/membership'), api('/rewards').catch(function () { return { rewards: [], vouchers: [], unavailable: true }; })]).then(function (r) {
      var d = r[0], R = r[1], S = d.settings, E = d.can, t = (S.tiers || []).concat([{}, {}, {}]).slice(0, Math.max(3, (S.tiers || []).length + 1));
      var dis = E ? '' : ' disabled';
      var rate = Number(S.points_per_100_pkr) || 0;
      var html = head('Membership', 'Customers earn points on delivered orders and spend them on vouchers: money off ENZO fabric, or a partner brand\'s voucher. Points never take money off by themselves.') +
        '<form class="card" id="msf"><h3>Programme</h3><label class="check"><input type="checkbox" name="enabled"' + (S.enabled ? ' checked' : '') + dis + '> Membership is open: customers see their points and rewards</label>' +
        field('Points earned for every Rs 100 spent on fabric', 'rate', rate || '', 'type="number" min="0" max="100" step="0.5" placeholder="0 = no points earned"' + dis) +
        '<p class="muted small">Points are added when an order is marked Delivered, on the fabric total after any voucher. Delivery charges do not earn points.' + (rate ? ' Example: a Rs 3,569 piece earns ' + n0(Math.floor(3569 / 100 * rate)) + ' points.' : '') + '</p>' +
        '<h3 style="margin-top:18px">Tiers (optional)</h3><p class="muted small">You set a customer\'s tier on their account page. Leave blank if you only use points.</p>' +
        t.map(function (x, i) { return '<div class="row2">' + field('Tier ' + (i + 1) + ' name', 'n' + i, x.name || '', 'maxlength="30"' + dis) + field('What this tier gets', 'b' + i, x.benefits || '', 'maxlength="200"' + dis) + '</div>'; }).join('') +
        '<p class="err" role="alert"></p>' + (E ? '<button>Save</button>' : '<p class="muted small">Your role can view this but not change it.</p>') + '</form>';
      if (R.unavailable) html += '<div class="card"><h3>Rewards</h3><p class="small">Rewards need the v5 database update (migrate-v5-rewards.sql).</p></div>';
      else {
        html += '<div class="card"><h3>Rewards customers can buy with points</h3>' + (R.rewards.length ? '<div class="tbl"><table><thead><tr><th>Reward</th><th>Points</th><th>Gives</th><th>Valid</th><th>Partner codes left</th><th></th></tr></thead><tbody>' + R.rewards.map(function (w) {
          return '<tr><td><b>' + esc(w.name) + '</b>' + (w.terms ? '<span class="sub">' + esc(w.terms) + '</span>' : '') + '</td><td class="num">' + n0(w.cost_points) + '</td><td>' + (w.kind === 'enzo' ? money(w.value_pkr) + ' off ENZO' + (w.min_total ? ' (bag ' + money(w.min_total) + '+)' : '') : esc(w.partner) + ' voucher') + '</td><td>' + w.valid_days + ' days</td><td class="num">' + (w.kind === 'partner' ? n0(w.left) : '—') + '</td><td class="nowrap">' + (E ? (w.kind === 'partner' ? '<button type="button" class="ghost small" data-codes="' + w.id + '">Add codes</button> ' : '') + '<button type="button" class="ghost small" data-edit="' + w.id + '">Edit</button> <button type="button" class="ghost small" data-onoff="' + w.id + '" data-on="' + (w.active ? 0 : 1) + '">' + (w.active ? 'Switch off' : 'Switch on') + '</button>' : (w.active ? 'On' : 'Off')) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">No rewards yet. Add one so customers have something to spend points on.</p>') +
          (E ? '<div class="actions" style="margin-top:12px"><button type="button" id="addEnzo">Add ENZO voucher</button><button type="button" class="ghost" id="addPartner">Add partner voucher</button></div>' : '') + '</div>';
        html += '<div class="card"><h3>Vouchers given out</h3>' + (R.vouchers.length ? '<div class="tbl"><table><thead><tr><th>Customer</th><th>Voucher</th><th>Code</th><th>Status</th><th>Until</th></tr></thead><tbody>' + R.vouchers.map(function (v) {
          return '<tr class="click" data-go="#/accounts/' + v.account_id + '"><td>' + esc(v.account_name || '') + '<span class="sub">' + esc(v.customer_no) + '</span></td><td>' + esc(v.name) + '</td><td class="nowrap">' + esc(v.code) + (v.partner_code ? '<span class="sub">' + esc(v.partner_code) + '</span>' : '') + '</td><td>' + esc(v.status) + (v.order_ref ? '<span class="sub">' + esc(v.order_ref) + '</span>' : '') + '</td><td class="nowrap">' + date(v.expires_at) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">None yet.</p>') + '</div>';
      }
      view.innerHTML = html;
      bind($('#msf'), function (v) { var tiers = []; t.forEach(function (x, i) { if (v['n' + i]) tiers.push({ name: v['n' + i], benefits: v['b' + i] }); }); return api('/membership', { method: 'PUT', body: { enabled: !!v.enabled, tiers: tiers, points_per_100_pkr: v.rate } }); }, function () { toast('Membership settings saved.', 'ok'); pages.membership(); });
      if (R.unavailable || !E) return;
      var form = function (k, w) {
        w = w || {};
        return (k === 'partner' ? field('Partner brand', 'partner', w.partner || '', 'required maxlength="60" placeholder="e.g. Baskin Robbins"') + field('Name customers see', 'name', w.name || '', 'required maxlength="80" placeholder="e.g. Baskin Robbins single scoop"')
          : field('Name customers see', 'name', w.name || '', 'required maxlength="80" placeholder="e.g. Rs 100 off ENZO fabric"') + '<div class="row2">' + field('Rupees off', 'value_pkr', w.value_pkr || '', 'type="number" min="1" required') + field('Smallest bag total (optional)', 'min_total', w.min_total || '', 'type="number" min="0"') + '</div>') +
          '<div class="row2">' + field('Points it costs', 'cost_points', w.cost_points || '', 'type="number" min="1" required') + field('Valid for (days)', 'valid_days', w.valid_days || 90, 'type="number" min="1" max="730" required') + '</div>' + area('Terms customers see (optional)', 'terms', w.terms || '', 'maxlength="400" rows="2"');
      };
      var done = function (m) { return function () { toast(m, 'ok'); pages.membership(); }; };
      $('#addEnzo').onclick = function () { act('Add ENZO voucher', form('enzo'), 'Add', function (v) { v.kind = 'enzo'; return api('/rewards', { method: 'POST', body: v }).then(done('Reward added.')); }); };
      $('#addPartner').onclick = function () { act('Add partner voucher', '<p class="small">Customers get one code from the list you upload. Agree the voucher with the partner first and paste the codes they send you after saving.</p>' + form('partner'), 'Add', function (v) { v.kind = 'partner'; return api('/rewards', { method: 'POST', body: v }).then(done('Reward added. Now add the partner\'s codes.')); }); };
      $$('[data-edit]').forEach(function (b) { b.onclick = function () { var w = R.rewards.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0]; act('Edit reward', form(w.kind, w), 'Save', function (v) { return api('/rewards/' + w.id, { method: 'PUT', body: v }).then(done('Saved.')); }); }; });
      $$('[data-onoff]').forEach(function (b) { b.onclick = function () { api('/rewards/' + b.getAttribute('data-onoff'), { method: 'PUT', body: { active: b.getAttribute('data-on') === '1' } }).then(done('Saved.'), fail); }; });
      $$('[data-codes]').forEach(function (b) { b.onclick = function () { act('Add partner codes', area('Codes from the partner, one per line', 'codes', '', 'required rows="8"'), 'Add codes', function (v) { return api('/rewards/' + b.getAttribute('data-codes') + '/codes', { method: 'POST', body: v }).then(function (x) { toast(x.added + (x.added === 1 ? ' code added.' : ' codes added.'), 'ok'); pages.membership(); }); }); }; });
    });
  };

  /* ================= SECURITY CENTRE ================= */
  pages.security = function (arg, q) {
    var days = q.get('days') || '7';
    return api('/security?days=' + days).then(function (d) {
      var tbl = function (rows, cols, none) { return rows.length ? '<div class="tbl"><table><thead><tr>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + cols.map(function (c) { return '<td>' + c[1](r) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted" style="padding:0 20px 16px">' + none + '</p>'; };
      view.innerHTML = head('Security', 'Sign-in failures, refused requests, account and privilege changes, and who looked at or exported customer data.', '<nav class="tabs">' + [['1', '24 hours'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']].map(function (x) { return '<a href="#/security?days=' + x[0] + '"' + (x[0] === String(d.days) ? ' class="on"' : '') + '>' + x[1] + '</a>'; }).join('') + '</nav>') +
        (d.alerts.length ? '<div class="card"><h3>Needs a look</h3><ul class="list">' + d.alerts.map(function (a) { return '<li><span>' + icon('alert') + ' ' + esc(a) + '</span></li>'; }).join('') + '</ul></div>' : '<p class="note">No alerts for this period.</p>') +
        '<div class="kpis">' + kpi('Failed admin sign-ins', n0(d.failed_admin.length), { alert: d.failed_admin.length >= 10 }) + kpi('Requests from suspended accounts', n0(d.refused.length)) + kpi('Customer sign-ins', n0(d.signins)) + kpi('Privilege changes', n0(d.privilege.length)) + '</div>' +
        '<div class="card flush"><h3>Failed admin sign-ins</h3>' + tbl(d.failed_admin, [['When', function (r) { return when(r.at); }], ['Username tried', function (r) { return esc(r.user); }]], 'None.') + '<p class="muted small" style="padding:0 20px 16px">Five failures in 15 minutes lock sign-in from that connection.</p></div>' +
        '<div class="card flush"><h3>Requests from suspended accounts</h3>' + tbl(d.refused, [['When', function (r) { return when(r.at); }], ['Account', function (r) { return r.id ? '<a href="#/accounts/' + r.id + '">' + esc(r.customer_no + ' ' + r.name) + '</a>' : '—'; }], ['Request', function (r) { return esc(r.detail); }]], 'None.') + '</div>' +
        '<div class="card flush"><h3>Suspensions and sign-outs</h3>' + tbl(d.suspensions, [['When', function (r) { return when(r.at); }], ['Staff', function (r) { return esc(r.user); }], ['Action', function (r) { return esc(r.action); }], ['Detail', function (r) { return '<a href="#/accounts/' + esc(r.entity_id) + '">' + esc(r.detail) + '</a>'; }]], 'None.') + '</div>' +
        '<div class="card flush"><h3>Staff account and role changes</h3>' + tbl(d.privilege, [['When', function (r) { return when(r.at); }], ['By', function (r) { return esc(r.user); }], ['Action', function (r) { return esc(r.action); }], ['Detail', function (r) { return esc(r.entity_id + ': ' + r.detail); }]], 'None.') + '</div>' +
        '<div class="card flush"><h3>Customer data viewed, printed or exported</h3>' + tbl(d.data_access, [['When', function (r) { return when(r.at); }], ['Staff', function (r) { return esc(r.user); }], ['Action', function (r) { return esc(r.action); }], ['Detail', function (r) { return esc(r.detail); }]], 'None.') + '</div>' +
        (d.shared_connections.length ? '<div class="card flush"><h3>One connection, many accounts</h3>' + tbl(d.shared_connections, [['Connection (hashed)', function (r) { return '<code>' + esc(r.ip_hash) + '</code>'; }], ['Accounts', function (r) { return r.accounts; }], ['Sign-ins', function (r) { return r.n; }]], '') + '<p class="muted small" style="padding:0 20px 16px">Can be normal (a shop or office Wi-Fi). Addresses are stored only as a salted hash.</p></div>' : '') +
        '<p class="muted small">To respond: open the account and suspend it or sign it out everywhere; deactivate a staff member under Staff & roles. Every action is in the audit log.</p>';
    });
  };

  /* ================= FIREBASE & INTEGRATIONS ================= */
  pages.system = function () {
    var show = function (d) {
      view.innerHTML = head('Firebase & integrations', esc(d.environment) + ' · ' + esc(d.host), '<button type="button" class="blue small" id="run">Run connection check</button>') +
        '<div class="kpis">' + kpi('Environment', esc(d.environment), { hero: 1 }) + kpi('Firebase project', d.project ? '<code>' + esc(d.project) + '</code>' : 'Not set', { alert: !d.project }) + kpi('Customer accounts', n0(d.accounts)) + kpi('Last registration', d.last_signup ? ago(d.last_signup) : '—') + kpi('Last customer sign-in', d.last_signin ? ago(d.last_signin) : '—') + '</div>' +
        '<div class="card flush"><h3>Checks</h3><div class="tbl"><table><tbody>' + d.checks.map(function (c) { return '<tr><td>' + (c.ok ? '<span class="tag blue">OK</span>' : '<span class="tag dark">Problem</span>') + '</td><td><b>' + esc(c.name) + '</b><span class="sub">' + esc(c.detail) + '</span></td></tr>'; }).join('') + '</tbody></table></div>' + (d.checks.length < 3 ? '<p class="muted small" style="padding:0 20px 16px">Press "Run connection check" to test Google\'s sign-in keys and the Firebase Authentication service from the live server.</p>' : '') + '</div>' +
        (d.history.length ? '<div class="card"><h3>Earlier checks</h3><ul class="timeline">' + d.history.map(function (h) { return '<li>' + esc(h.detail) + '<small>' + when(h.at) + '</small></li>'; }).join('') + '</ul></div>' : '') +
        '<div class="card"><h3>How it is connected</h3><ul class="list"><li><span>Sign-in: Firebase Authentication (email and password, Google)<span class="sub">Firebase gives each customer a permanent UID. The ENZO server checks every sign-in token against Google\'s published keys.</span></span></li><li><span>Customer data: Cloudflare D1, the same database as orders and stock<span class="sub">Profiles, measurements, bespoke orders and this admin all read one source. No customer data is stored in Firebase except the sign-in itself.</span></span></li><li><span>Secrets<span class="sub">' + esc(d.note) + '</span></span></li></ul></div>';
      $('#run').onclick = function () { var btn = this; btn.disabled = true; api('/system/check', { method: 'POST', body: {} }).then(function (r) { toast('Check finished.', 'ok'); show(r); }).catch(function (e) { btn.disabled = false; fail(e); }); };
    };
    return api('/system').then(show);
  };
});
