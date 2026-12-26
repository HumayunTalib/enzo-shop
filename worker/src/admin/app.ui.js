/* ENZO retail administration. Plain JavaScript, no outside code. Every permission is enforced by the server;
   the menu only hides what a role cannot open. */
(function () {
  'use strict';
  var BASE = '/secure-admin-portal/api';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var view = $('#view');
  var ME = null, PERMS = [];
  var can = function (p) { return PERMS.indexOf('*') >= 0 || String(p).split('|').some(function (x) { return PERMS.indexOf(x) >= 0; }); };

  /* ---------- formatting ---------- */
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var n0 = function (n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); };
  var money = function (n) { return 'PKR ' + n0(n); };
  var short = function (n) { n = Number(n) || 0; var a = Math.abs(n); return a >= 1e7 ? (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M' : a >= 1e4 ? (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'k' : n0(n); };
  var metres = function (m) { m = Math.round((Number(m) || 0) * 100) / 100; return m.toLocaleString('en-US') + ' m'; };
  var qty = function (q, unit) { return unit === 'metre' ? metres(q) : n0(q) + (Number(q) === 1 ? ' piece' : ' pieces'); };
  var when = function (s) { if (!s) return '—'; var d = new Date(s.replace(' ', 'T') + 'Z'); return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' }); };
  var date = function (s) { if (!s) return '—'; var d = new Date(s.length === 10 ? s + 'T00:00:00Z' : s.replace(' ', 'T') + 'Z'); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: s.length === 10 ? 'UTC' : 'Asia/Karachi' }); };
  var dshort = function (s) { return new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  var ago = function (s) { if (!s) return ''; var m = Math.round((Date.now() - new Date(s.replace(' ', 'T') + 'Z')) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  var pkToday = function () { return new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10); };
  var addDays = function (d, n) { var x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var wa = function (p) { return 'https://wa.me/' + String(p || '').replace(/\D/g, '').replace(/^0/, '92'); };

  /* ---------- icons (drawn for this panel, 24px grid, 1.6 stroke) ---------- */
  var IC = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    bell: 'M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0',
    bag: 'M5 7h14l-1 13H6zM9 7V5a3 3 0 0 1 6 0v2',
    users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7.5M18 15c2.5.5 4 2.5 4 6',
    chat: 'M4 5h16v11H8l-4 4z',
    wallet: 'M3 7h17a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3zM3 7l13-3v3M16 13.5h2',
    tag: 'M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01',
    layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 17.5l10 5 10-5',
    percent: 'M19 5 5 19M7 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    layout: 'M3 3h18v18H3zM3 9h18M9 9v12',
    truck: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    menu: 'M3 6h18M3 12h18M3 18h18',
    box: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
    alert: 'M12 9v4M12 17h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
    card: 'M2 6h20v12H2zM2 10h20',
    x: 'M18 6 6 18M6 6l12 12',
    down: 'M12 4v12M6 10l6 6 6-6M4 20h16',
    print: 'M6 9V3h12v6M6 18H3v-8h18v8h-3M6 14h12v7H6z',
    plus: 'M12 5v14M5 12h14',
    inbox: 'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',
    check: 'M20 6 9 17l-5-5',
    arrow: 'M5 12h14M13 6l6 6-6 6'
  };
  var icon = function (k) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="' + IC[k] + '"/></svg>'; };
  $('#menu-btn').innerHTML = icon('menu'); $('#bell').insertAdjacentHTML('afterbegin', icon('bell'));

  /* ---------- server ---------- */
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: { 'x-enzo-admin': '1' }, credentials: 'same-origin' };
    if (opts.form) init.body = opts.form;
    else if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    return fetch(BASE + path, init).catch(function () { var x = new Error('No connection.'); x.offline = true; throw x; }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401 && d.signin) { showLogin(d.configured === false ? 'No owner password is set yet.' : ME ? 'Your session has ended. Sign in again to continue.' : ''); throw new Error('Sign in again.'); }
        if (!r.ok) { var er = new Error(d.error || 'Something went wrong.'); if (r.status === 429) er.busy = true; throw er; }
        return d;
      });
    });
  }
  // kind: 'ok' for a finished action, 'err' for a problem. Problems stay on screen longer.
  function toast(msg, kind) {
    var t = $('#toast'); t.className = 'toast' + (kind ? ' ' + kind : ''); t.innerHTML = (kind ? icon(kind === 'err' ? 'alert' : 'check') : '') + '<span>' + esc(msg) + '</span>'; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, kind === 'err' ? 7000 : 3800);
  }
  function fail(e) { if (e && e.message !== 'Sign in again.') toast(e.message || 'Something went wrong. Try again.', 'err'); }
  // a button that is working: disabled, with a label that says what is happening
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.setAttribute('data-label', btn.innerHTML); btn.disabled = true; btn.classList.add('busy'); btn.textContent = label || btn.getAttribute('data-busy') || 'Saving…'; }
    else { btn.disabled = false; btn.classList.remove('busy'); if (btn.hasAttribute('data-label')) btn.innerHTML = btn.getAttribute('data-label'); }
  }
  function formData(f) {
    var o = {};
    $$('input, select, textarea', f).forEach(function (el) { if (el.name && el.type !== 'file') o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    return o;
  }
  // submit a form to the server, show its error in place, then run done()
  function bind(f, fn, done) {
    if (!f) return;
    f.onsubmit = function (e) {
      e.preventDefault();
      var btn = $('button[type=submit], button:not([type])', f), err = $('.err', f);
      if (err) err.textContent = '';
      busy(btn, true);
      Promise.resolve().then(function () { return fn(formData(f), f); }).then(function (r) { busy(btn, false); if (r !== false && done) done(r); })
        .catch(function (x) { busy(btn, false); if (x.message === 'Sign in again.') return; if (err) { err.textContent = x.message; err.scrollIntoView({ block: 'nearest' }); } else fail(x); });
    };
  }
  // Field label, with a star when the field is required and a line of help under it when there is one.
  var lab = function (label, attrs) { return label + (/\brequired\b/.test(attrs || '') ? '<span class="req" aria-hidden="true">*</span>' : ''); };
  var hint = function (h) { return h ? '<small class="hint">' + h + '</small>' : ''; };
  var field = function (label, name, value, attrs, help) { return '<label>' + lab(label, attrs) + '<input name="' + name + '" value="' + esc(value == null ? '' : value) + '" ' + (attrs || '') + '>' + hint(help) + '</label>'; };
  var area = function (label, name, value, attrs, help) { return '<label>' + lab(label, attrs) + '<textarea name="' + name + '" ' + (attrs || '') + '>' + esc(value || '') + '</textarea>' + hint(help) + '</label>'; };
  var select = function (label, name, opts, value, attrs, help) { return '<label>' + lab(label, attrs) + '<select name="' + name + '" ' + (attrs || '') + '>' + opts.map(function (o) { o = Array.isArray(o) ? o : [o, o]; return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value == null ? '' : value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' + hint(help) + '</label>'; };
  // an empty state says what is missing and, where it helps, what to do next
  var empty = function (title, text, ic, action) { return '<div class="empty">' + icon(ic || 'inbox') + '<b>' + esc(title) + '</b>' + (text ? '<span>' + esc(text) + '</span>' : '') + (action ? '<p class="empty-a">' + action + '</p>' : '') + '</div>'; };
  // a column heading that sorts the table; type 'n' sorts by number (from the cell's data-v), 't' by text
  var sth = function (label, type, cls) { return '<th' + (cls ? ' class="' + cls + '"' : '') + ' data-sort="' + (type || 't') + '"><button type="button" class="sort">' + label + '</button></th>'; };
  var dv = function (v) { return ' data-v="' + esc(v == null ? '' : v) + '"'; };
  function sortTable(th) {
    var table = th.closest('table'), body = table.tBodies[0], i = th.cellIndex, num = th.getAttribute('data-sort') === 'n';
    var was = th.getAttribute('aria-sort'), dir = was ? (was === 'descending' ? 1 : -1) : (num ? -1 : 1);
    $$('th[aria-sort]', table).forEach(function (x) { x.removeAttribute('aria-sort'); });
    th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
    var val = function (tr) { var td = tr.cells[i], v = td && td.hasAttribute('data-v') ? td.getAttribute('data-v') : td ? td.textContent.trim() : ''; return num ? Number(v) || 0 : v.toLowerCase(); };
    Array.prototype.slice.call(body.rows).sort(function (a, b) { var x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; }).forEach(function (r) { body.appendChild(r); });
  }
  var tip = function (t) { return '<span class="tip" title="' + esc(t) + '">?</span>'; };
  var head = function (title, sub, right) { return '<div class="head"><div><h1>' + title + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' + (right || '') + '</div>'; };
  var section = function (t, right) { return '<div class="section-h"><h2>' + t + '</h2><span class="rule"></span>' + (right || '') + '</div>'; };
  var dl = function (href, label) { return '<a class="btn ghost small" href="' + href + '" download>' + icon('down') + (label || 'CSV') + '</a>'; };

  /* Modal. With run, the action runs while the modal stays open: the button shows it is working,
     a problem is shown inside the modal, and the modal closes only once the action has worked.
     Resolves with the form values, or null when cancelled. */
  function modal(title, body, okLabel, okClass, run, backLabel) {
    var m = $('#modal'), box = $('.modal-box', m), back = document.activeElement;
    box.setAttribute('aria-labelledby', 'modal-t');
    box.innerHTML = '<form><h2 id="modal-t">' + title + '</h2>' + body + '<p class="err" role="alert"></p><div class="modal-actions"><button type="button" class="ghost" data-x>' + (backLabel || 'Cancel') + '</button><button type="submit" class="' + (okClass || 'blue') + '">' + (okLabel || 'Save') + '</button></div></form>';
    m.hidden = false;
    var first = $('input:not([type=hidden]):not([type=checkbox]), select, textarea', box) || $('button[type=submit]', box); if (first) first.focus();
    return new Promise(function (ok) {
      var working = false;
      var close = function (v) { m.hidden = true; document.removeEventListener('keydown', key); if (back && back.focus && document.contains(back)) back.focus(); ok(v); };
      var key = function (e) { if (e.key === 'Escape' && !working) close(null); };
      document.addEventListener('keydown', key);
      $('[data-x]', box).onclick = function () { if (!working) close(null); };
      m.onclick = function (e) { if (e.target === m && !working) close(null); };
      $('form', box).onsubmit = function (e) {
        e.preventDefault();
        var v = formData(e.target); if (!run) return close(v);
        var btn = $('button[type=submit]', box), err = $('.err', box);
        err.textContent = ''; working = true; busy(btn, true, 'Working…');
        Promise.resolve().then(function () { return run(v); }).then(function () { working = false; close(v); })
          .catch(function (x) { working = false; busy(btn, false); if (x.message !== 'Sign in again.') err.textContent = x.message; else close(null); });
      };
    });
  }
  function act(title, body, okLabel, run, okClass, backLabel) { return modal(title, body, okLabel, okClass, run, backLabel); }
  // Ask before something that cannot be undone. The action runs inside the dialog.
  function ask(title, text, okLabel, run, danger, backLabel) { return modal(title, '<p class="muted">' + text + '</p>', okLabel, danger === false ? 'blue' : 'danger', run, backLabel || 'Go back'); }

  /* ---------- statuses ---------- */
  var ST = { pending: 'Pending', confirmed: 'Confirmed', processing: 'Processing', ready: 'Ready for dispatch', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded' };
  var stTag = function (s) { return '<span class="tag' + (s === 'pending' ? ' dark' : s === 'delivered' ? ' blue' : '') + '">' + (ST[s] || s) + '</span>'; };
  var payTag = function (o) {
    if (o.status === 'cancelled') return '';
    var net = o.paid_amount - (o.refunded || 0);
    if (o.refunded && o.refunded >= o.paid_amount && o.paid_amount) return '<span class="tag">Refunded</span>';
    return net >= o.total ? '<span class="tag blue">Paid</span>' : net > 0 ? '<span class="tag">Part paid</span>' : '<span class="tag plain">Unpaid</span>';
  };
  var PSTAT = { active: 'Active', draft: 'Draft', archived: 'Archived' };

  /* ---------- date range (shared by dashboard, finance and analytics) ---------- */
  var PRESETS = [['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']];
  function getRange(qs) {
    var saved = {}; try { saved = JSON.parse(sessionStorage.getItem('enzo_range') || '{}'); } catch (e) {}
    var p = qs.get('p') || (qs.get('from') ? 'custom' : saved.p) || '30', t = pkToday(), R;
    if (p === 'custom') R = { p: p, from: qs.get('from') || saved.from || addDays(t, -29), to: qs.get('to') || saved.to || t };
    else if (p === 'today') R = { p: p, from: t, to: t };
    else R = { p: p, from: addDays(t, -(Number(p) || 30) + 1), to: t };
    if (R.from > R.to) { var x = R.from; R.from = R.to; R.to = x; }
    try { sessionStorage.setItem('enzo_range', JSON.stringify(R)); } catch (e) {}
    R.qs = 'from=' + R.from + '&to=' + R.to;
    return R;
  }
  function rangeBar(page, R, prev) {
    return '<form class="range" id="rangef">' + '<span class="seg">' + PRESETS.map(function (o) { return '<a href="#/' + page + '?p=' + o[0] + '"' + (R.p === o[0] ? ' class="on"' : '') + '>' + o[1] + '</a>'; }).join('') + '<button type="submit"' + (R.p === 'custom' ? ' class="on"' : '') + '>Custom</button></span>' +
      '<input type="date" name="from" value="' + R.from + '" max="' + pkToday() + '" aria-label="From"><input type="date" name="to" value="' + R.to + '" max="' + pkToday() + '" aria-label="To">' +
      (prev ? '<span class="cmp">' + dshort(R.from) + ' – ' + dshort(R.to) + ' compared with ' + dshort(prev.from) + ' – ' + dshort(prev.to) + '</span>' : '') + '</form>';
  }
  function bindRange(page) {
    var f = $('#rangef'); if (!f) return;
    var go = function () { location.hash = '#/' + page + '?p=custom&from=' + f.elements.from.value + '&to=' + f.elements.to.value; };
    f.onsubmit = function (e) { e.preventDefault(); go(); };
    f.elements.from.onchange = go; f.elements.to.onchange = go;
  }

  /* ---------- KPI tiles and charts ---------- */
  function delta(g) { if (g == null) return '<span class="delta">New</span>'; var s = g > 0 ? '+' : ''; return '<span class="delta ' + (g > 0 ? 'up' : g < 0 ? 'down' : '') + '">' + s + g + '%</span>'; }
  function kpi(label, value, o) {
    o = o || {};
    var inner = '<span class="k-l">' + label + (o.tip ? tip(o.tip) : '') + '</span><div class="k-v">' + value + '</div><div class="k-s">' + (o.g !== undefined ? delta(o.g) + '<span>vs previous</span>' : '') + (o.sub ? '<span>' + o.sub + '</span>' : '') + '</div>';
    var cls = 'kpi' + (o.hero ? ' hero' : '') + (o.alert ? ' alert' : '');
    return o.href ? '<a class="' + cls + '" href="' + o.href + '">' + inner + '</a>' : '<div class="' + cls + '">' + inner + '</div>';
  }
  var W = 720, H = 220, PL = 46, PR = 8, PT = 10, PB = 26;
  function axis(max, fmt) {
    var out = '';
    for (var i = 0; i <= 4; i++) { var y = PT + (H - PT - PB) * (1 - i / 4); out += '<line class="gl" x1="' + PL + '" x2="' + (W - PR) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (PL - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt(max * i / 4) + '</text>'; }
    return out;
  }
  function xLabels(rows) {
    var n = rows.length, idx = n <= 1 ? [0] : n <= 8 ? rows.map(function (_, i) { return i; }) : [0, Math.floor(n / 3), Math.floor(2 * n / 3), n - 1];
    return idx.map(function (i) { var x = PL + (n <= 1 ? (W - PL - PR) / 2 : (W - PL - PR) * i / (n - 1)); return '<text x="' + x + '" y="' + (H - 6) + '" text-anchor="' + (i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle') + '">' + dshort(rows[i].day) + '</text>'; }).join('');
  }
  function lineChart(rows, key, pkey, fmt) {
    var max = Math.max.apply(null, rows.map(function (r) { return Math.max(r[key] || 0, pkey ? r[pkey] || 0 : 0); })) || 1;
    max = nice(max);
    var n = rows.length, X = function (i) { return PL + (n <= 1 ? (W - PL - PR) / 2 : (W - PL - PR) * i / (n - 1)); }, Y = function (v) { return PT + (H - PT - PB) * (1 - v / max); };
    var path = function (k) { return rows.map(function (r, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(r[k] || 0).toFixed(1); }).join(''); };
    var bw = (W - PL - PR) / Math.max(1, n);
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Trend chart">' + axis(max, fmt) +
      (pkey ? '<path class="prev" d="' + path(pkey) + '"/>' : '') +
      '<path class="area" d="' + path(key) + 'L' + X(n - 1) + ' ' + Y(0) + 'L' + X(0) + ' ' + Y(0) + 'Z"/><path class="cur" d="' + path(key) + '"/>' +
      rows.map(function (r, i) { return '<rect class="hit" x="' + (X(i) - bw / 2) + '" y="' + PT + '" width="' + bw + '" height="' + (H - PT - PB) + '"><title>' + dshort(r.day) + ': ' + fmt(r[key] || 0, true) + (pkey ? ' (previous period: ' + fmt(r[pkey] || 0, true) + ')' : '') + '</title></rect>'; }).join('') +
      xLabels(rows) + '</svg>';
  }
  function barChart(rows, key, pkey, fmt) {
    var max = nice(Math.max.apply(null, rows.map(function (r) { return Math.max(r[key] || 0, pkey ? r[pkey] || 0 : 0); })) || 1);
    var n = rows.length, slot = (W - PL - PR) / Math.max(1, n), bw = Math.max(2, Math.min(22, slot * (pkey ? .38 : .6)));
    var Y = function (v) { return PT + (H - PT - PB) * (1 - v / max); };
    var lab = rows.map(function (r, i) { return { day: r.day, i: i }; });
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bar chart">' + axis(max, fmt) +
      rows.map(function (r, i) {
        var cx = PL + slot * (i + .5), out = '';
        if (pkey) out += '<rect class="bar p" x="' + (cx - bw - 1) + '" y="' + Y(r[pkey] || 0) + '" width="' + bw + '" height="' + (Y(0) - Y(r[pkey] || 0)) + '" rx="2"/>';
        out += '<rect class="bar" x="' + (pkey ? cx + 1 : cx - bw / 2) + '" y="' + Y(r[key] || 0) + '" width="' + bw + '" height="' + (Y(0) - Y(r[key] || 0)) + '" rx="2"/>';
        return out + '<rect class="hit" x="' + (cx - slot / 2) + '" y="' + PT + '" width="' + slot + '" height="' + (H - PT - PB) + '"><title>' + dshort(r.day) + ': ' + fmt(r[key] || 0, true) + (pkey ? ' (previous period: ' + fmt(r[pkey] || 0, true) + ')' : '') + '</title></rect>';
      }).join('') +
      lab.filter(function (l, _, a) { var n = a.length; return n <= 10 || l.i === 0 || l.i === n - 1 || l.i === Math.floor(n / 2); }).map(function (l) { return '<text x="' + (PL + slot * (l.i + .5)) + '" y="' + (H - 6) + '" text-anchor="middle">' + dshort(l.day) + '</text>'; }).join('') + '</svg>';
  }
  function nice(v) { var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }
  var fmtMoney = function (v, full) { return full ? money(v) : short(v); };
  var fmtCount = function (v) { return n0(v); };
  function hbars(rows, label, value, fmt) {
    var max = Math.max.apply(null, rows.map(value)) || 1;
    return rows.map(function (r) { return '<div class="hbar"><span title="' + esc(label(r)) + '">' + esc(label(r)) + '</span><span class="meter"><i style="width:' + (value(r) / max * 100).toFixed(1) + '%"></i></span><span class="num">' + fmt(r) + '</span></div>'; }).join('');
  }

  /* ---------- sign in and frame ---------- */
  function showLogin(msg) {
    clearInterval(start.t);   // stop the minute check, so it cannot interrupt typing here
    $('#app').hidden = true; $('#login').hidden = false;
    $('.err', $('#login')).textContent = msg || '';
    var f = $('#login-form'); if (TICKET) codeStep(false); (f.username.value ? f.password : f.username).focus();
  }
  // two-step sign-in: when the password is right and the account has it on, the same form asks for the app's code
  var TICKET = null;
  function codeStep(on) {
    var f = $('#login-form'); TICKET = on ? TICKET : null;
    $('#code-row').hidden = !on; f.code.required = !!on; f.code.value = '';
    f.username.closest('label').hidden = !!on; f.password.closest('label').hidden = !!on; f.password.required = !on;
    $('button', f).textContent = on ? 'Confirm' : 'Sign in';
    (on ? f.code : f.password).focus();
  }
  bind($('#login-form'), function (d) {
    if (TICKET) return api('/login/code', { method: 'POST', body: { ticket: TICKET, code: d.code } }).catch(function (x) { if (/password again/.test(x.message)) { codeStep(false); } throw x; });
    return api('/login', { method: 'POST', body: { username: d.username, password: d.password } }).then(function (r) {
      if (r && r.two_step) { TICKET = r.ticket; codeStep(true); return false; }
      return r;
    });
  }, function () { var f = $('#login-form'); f.password.value = ''; if (TICKET) codeStep(false); start(); });
  $('#logout').onclick = function () { api('/logout', { method: 'POST' }).then(function () { ME = null; showLogin('Signed out.'); }).catch(fail); };
  $('#publish').onclick = function () { var b = this; busy(b, true, 'Publishing…'); api('/publish', { method: 'POST' }).then(function (d) { toast(d.message, 'ok'); }).catch(fail).then(function () { busy(b, false); }); };
  $('#menu-btn').onclick = function () { $('#side').classList.toggle('open'); };
  document.addEventListener('click', function (e) {
    var s = e.target.closest('th[data-sort] .sort'); if (s) { sortTable(s.parentNode); return; }
    var side = $('#side'); if (side.classList.contains('open') && !side.contains(e.target) && !e.target.closest('#menu-btn')) side.classList.remove('open');
    var row = e.target.closest('[data-go]'); if (row && !e.target.closest('a, button, input, select, label')) location.hash = row.getAttribute('data-go');
  });

  /* The admin menu: seven sections. Each item is [address, label, icon, permission, badge id].
     The permission hides the item from roles that cannot use it; route() checks the same permission before a
     page opens, and the server checks it again on every request. Addresses (#/pos, #/orders…) never change,
     so old links, bookmarks and notification links keep working. */
  var NAV = [
    ['Overview', [['', 'Today', 'home', 'dashboard'], ['notifications', 'Notifications', 'bell', 'dashboard', 'n-notes']]],
    ['Sales & Till', [['pos', 'New sale', 'wallet', 'pos'], ['pos-day', 'Today’s sales & refunds', 'list', 'pos'], ['shifts', 'Shifts', 'box', 'pos'], ['pos-admin', 'Till dashboard', 'chart', 'pos.report'],
      ['bespoke', 'Bespoke orders', 'scissors', 'bespoke'], ['orders', 'Online orders', 'bag', 'orders', 'n-orders'], ['enquiries', 'Enquiries', 'chat', 'enquiries', 'n-enq'], ['finance', 'Finance', 'card', 'finance']]],
    ['Inventory', [['stock', 'Stock count', 'box', 'inventory'], ['cuts', 'Metre stock & cuts', 'layers', 'inventory'], ['products', 'Fabrics', 'tag', 'products'], ['inventory', 'Stock adjustments', 'box', 'inventory']]],
    ['Customers', [['customers', 'Customers', 'users', 'customers'], ['accounts', 'Customer accounts', 'id', 'accounts'], ['membership', 'Membership', 'star', 'accounts']]],
    ['Storefront / CMS', [['content', 'Homepage, slides & sections', 'layout', 'content'], ['discounts', 'Discount codes', 'percent', 'discounts'], ['delivery', 'Delivery & payment', 'truck', 'settings'],
      ['tailoring', 'Tailoring settings', 'ruler', 'bespoke.config'], ['website', 'enzolhr.com content', 'layout', 'site.content|site.publish']]],
    ['Analytics', [['visitors', 'Visitors', 'users', 'visitors|site.analytics'], ['analytics', 'Sales analytics', 'chart', 'reports']]],
    ['Settings', [['till-settings', 'Till PIN', 'shield', '*'], ['users', 'Staff & roles', 'users', 'users'], ['signin', 'Sign-in security', 'shield', null], ['security', 'Security', 'shield', 'security'],
      ['system', 'Firebase & integrations', 'plug', 'system'], ['audit', 'Audit log', 'list', 'audit']]]
  ];
  // address → its menu item and section, for the guard and the highlighted section
  var ITEM = {}; NAV.forEach(function (g) { g[1].forEach(function (i) { ITEM[i[0]] = { perm: i[3], group: g[0] }; }); });
  ITEM['site-preview'] = { perm: ITEM.website.perm, group: ITEM.website.group };
  var allowed = function (name) { var it = ITEM[name]; return !it || !it.perm || (it.perm === '*' ? PERMS.indexOf('*') >= 0 : can(it.perm)); };
  // where a role lands: the overview when it may see it, else its first page (a Cashier lands on the till)
  var home = function () { for (var g = 0; g < NAV.length; g++) for (var i = 0; i < NAV[g][1].length; i++) if (allowed(NAV[g][1][i][0])) return NAV[g][1][i][0]; return 'signin'; };
  // which website a page belongs to, for the Shop / enzolhr.com switch
  var suiteOf = function (name, qs) { return name === 'website' || name === 'site-preview' || (name === 'visitors' && qs && qs.get('site') === 'main') ? 'main' : 'shop'; };
  function buildNav() {
    var suite = allowed('website') ? '<div class="suite" role="group" aria-label="Website">' +
      '<a href="#/' + home() + '" data-suite="shop">Shop</a><a href="#/website" data-suite="main">enzolhr.com</a></div>' +
      '<p class="suite-live small"><a href="https://shop.enzolhr.com/" target="_blank" rel="noopener" data-live="shop">Open shop.enzolhr.com ↗</a><a href="https://enzolhr.com/" target="_blank" rel="noopener" data-live="main" hidden>Open enzolhr.com ↗</a></p>' : '';
    $('#nav').innerHTML = suite + NAV.map(function (g) {
      var items = g[1].filter(function (i) { return allowed(i[0]); });
      return items.length ? '<p class="nav-h" data-group="' + esc(g[0]) + '">' + esc(g[0]) + '</p>' + items.map(function (i) { return '<a href="#/' + i[0] + '" data-nav="' + i[0] + '">' + icon(i[2]) + '<span>' + esc(i[1]) + '</span>' + (i[4] ? '<span class="pill" id="' + i[4] + '" hidden></span>' : '') + '</a>'; }).join('') : '';
    }).join('');
    $('#me-n').textContent = ME.user.name; $('#me-r').textContent = ME.role; $('#me-a').textContent = (ME.user.name || '?').charAt(0).toUpperCase();
    $('#publish').hidden = !(can('products') || can('content'));
  }

  var lastNote = null;
  function pulse() {
    api('/pulse').then(function (d) {
      var set = function (id, n) { var e = $('#' + id); if (e) { e.hidden = !n; e.textContent = n; } };
      set('n-orders', d.new_orders); set('n-enq', d.new_enquiries); set('n-notes', d.unread);
      var b = $('#bell-n'); b.hidden = !d.unread; b.textContent = d.unread > 99 ? '99+' : d.unread;
      if (lastNote !== null && d.last > lastNote) {
        api('/notifications').then(function (list) {
          var fresh = list.filter(function (x) { return x.id > lastNote; });
          if (fresh[0]) { toast(fresh[0].title); if (window.Notification && Notification.permission === 'granted') new Notification('ENZO: ' + fresh[0].title, { body: fresh[0].body }); }
          lastNote = d.last;
        }).catch(function () {});
      } else lastNote = d.last;
      document.title = (d.unread ? '(' + d.unread + ') ' : '') + 'ENZO Admin';
    }).catch(function () {});
  }

  var pages = {};

  /* ================= DASHBOARD ================= */
  pages[''] = function (arg, qs) {
    var R = getRange(qs);
    return Promise.all([api('/dashboard?' + R.qs), api('/pulse').catch(function () { return {}; })]).then(function (res) {
      var d = res[0], pz = res[1], c = d.current, g = d.growth, inv = d.inventory, cu = d.customers, money_ok = c.collected !== undefined;
      var hr = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Karachi' }));
      var stockAt = function (f) { return can('inventory') ? '#/inventory?filter=' + f : can('products') ? '#/products' : ''; };
      var plural = function (n, one, many) { return n0(n) + ' ' + (n === 1 ? one : many); };
      var html = head((hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening') + ', ' + esc(ME.user.name.split(' ')[0]), 'Every figure comes from recorded orders, payments and stock movements.', rangeBar('', R, { from: d.range.prev_from, to: d.range.prev_to }));

      // 1. what needs doing now, whatever dates are chosen
      var todo = [];
      if (pz.new_orders && can('orders')) todo.push(['bag', plural(pz.new_orders, 'new order is', 'new orders are') + ' waiting to be confirmed', '#/orders?status=pending', 'Review']);
      if (d.outstanding && d.outstanding.amount > 0) todo.push(['wallet', money(d.outstanding.amount) + ' still to collect on ' + plural(d.outstanding.orders, 'open order', 'open orders'), can('finance') ? '#/finance' : '#/orders?pay=unpaid', 'See balances']);
      if (inv.out && stockAt('out')) todo.push(['alert', plural(inv.out, 'shade is', 'shades are') + ' out of stock', stockAt('out'), 'Restock']);
      if (inv.low && stockAt('low')) todo.push(['box', plural(inv.low, 'shade is', 'shades are') + ' running low', stockAt('low'), 'Check stock']);
      if (pz.new_enquiries && can('enquiries')) todo.push(['chat', plural(pz.new_enquiries, 'customer enquiry needs', 'customer enquiries need') + ' a reply', '#/enquiries', 'Reply']);
      html += '<div class="card attn"><h3>Needs attention</h3>' + (todo.length ? '<ul class="todo">' + todo.map(function (t) { return '<li><a href="' + t[2] + '">' + icon(t[0]) + '<span class="grow">' + t[1] + '</span><span class="go">' + t[3] + icon('arrow') + '</span></a></li>'; }).join('') + '</ul>' : '<p class="all-ok">' + icon('check') + 'Nothing needs your attention right now.</p>') + '</div>';

      // 2. how the period went
      html += section('Sales performance') + '<div class="kpis">' +
        kpi('Revenue', money(c.revenue), { hero: 1, g: g.revenue, tip: 'Order totals, including delivery charges, of orders placed in the period. Cancelled orders are left out.' }) +
        kpi('Orders', n0(c.orders), { g: g.orders, href: can('orders') ? '#/orders' : '' }) +
        kpi('Average order value', money(c.aov), { g: g.aov, tip: 'Revenue divided by orders. ' + (c.lines_per_order ? 'An order has ' + c.lines_per_order + ' fabrics on average' + (c.pieces_per_order ? ', ' + c.pieces_per_order + ' pieces' : '') + (c.metres_per_order ? ', ' + c.metres_per_order + ' m' : '') + '.' : '') }) +
        kpi('Conversion', c.conversion == null ? '—' : c.conversion + '%', { sub: n0(c.views) + ' shop page views', tip: 'Orders per 100 shop page views in the period.' }) + '</div>';

      html += '<div class="grid2" style="margin-top:16px"><div class="card"><div class="card-h"><h3>Revenue</h3><span class="legend"><span><i></i>This period</span><span><i class="p"></i>Previous</span></span></div>' + (c.revenue || d.previous.revenue ? lineChart(d.trend, 'revenue', 'prev_revenue', fmtMoney) : empty('No sales in these dates', 'Choose a longer period above to compare.', 'chart')) + '</div>' +
        '<div class="card"><div class="card-h"><h3>Orders</h3><span class="legend"><span><i class="cb"></i>This period</span><span><i class="pb"></i>Previous</span></span></div>' + (c.orders || d.previous.orders ? barChart(d.trend, 'orders', 'prev_orders', fmtCount) : empty('No orders in these dates', 'Choose a longer period above to compare.', 'bag')) + '</div></div>';

      var stages = [['pending', 'Pending', c.pending, 'Waiting for you to confirm'], ['open', 'In progress', c.processing, 'Confirmed, processing, ready or dispatched'], ['delivered', 'Delivered', c.completed, ''], ['cancelled', 'Cancelled', c.cancelled, '']];
      html += '<div class="card"><div class="card-h"><h3>Where this period’s orders are now</h3>' + (can('orders') ? '<a class="small" href="#/orders">All orders</a>' : '') + '</div><div class="pipe">' + stages.map(function (s) { var inner = '<b>' + n0(s[2]) + '</b><span>' + s[1] + '</span>' + (s[3] ? '<small>' + s[3] + '</small>' : ''); return can('orders') ? '<a href="#/orders?status=' + s[0] + '"' + (s[0] === 'pending' && s[2] ? ' class="hot"' : '') + '>' + inner + '</a>' : '<div>' + inner + '</div>'; }).join('') + '</div></div>';

      // 3. money: what came in, what is owed, what went out
      html += section('Money', can('finance') ? '<a class="btn ghost small" href="#/finance">Open finance</a>' : '') + '<div class="kpis">' +
        kpi('Net sales', money(c.net), { g: g.net, tip: 'Fabric value minus discounts minus refunds paid in the period. Delivery charges are not included.' }) +
        (money_ok ? kpi('Collected', money(c.collected), { g: g.collected, tip: 'Payments you confirmed in the period.' }) : '') +
        (d.outstanding ? kpi('Still to collect', money(d.outstanding.amount), { sub: plural(d.outstanding.orders, 'open order', 'open orders'), href: can('finance') ? '#/finance' : '#/orders?pay=unpaid', alert: d.outstanding.amount > 0, tip: 'Balance still due on all open orders, whenever they were placed.' }) : '') +
        (money_ok ? kpi('Refunds & expenses', money(c.refunds + c.expenses), { sub: 'Refunds ' + money(c.refunds) + ' · expenses ' + money(c.expenses), href: can('finance') ? '#/finance' : '' }) : '') +
        (c.gross_profit !== undefined ? kpi('Gross profit', c.gross_profit == null ? '—' : money(c.gross_profit), { sub: c.gross_profit == null ? 'Add cost prices to fabrics to see profit' : c.profit_coverage + '% of sales have a cost price', tip: 'Selling price minus cost price, only for fabric whose cost was recorded when it was sold.' }) : '') + '</div>';

      // 4. stock on hand
      html += section('Stock', can('inventory') ? '<a class="btn ghost small" href="#/inventory">Open inventory</a>' : '') + '<div class="kpis">' +
        kpi('Metres available', metres(inv.metres), { sub: n0(inv.pieces) + ' cut pieces' + (inv.b_metres ? ' · ' + metres(inv.b_metres) + ' B grade' : ''), tip: 'Metres on thaans plus untracked metres, for active fabrics. B grade counts grade B thaans and fabrics marked grade B.' }) +
        kpi('Stock value at selling price', money(inv.retail_value), { sub: plural(inv.articles, 'article', 'articles') + ' · ' + plural(inv.shades, 'shade', 'shades') }) +
        (inv.cost_value !== undefined ? kpi('Stock value at cost', inv.cost_value == null ? '—' : money(inv.cost_value), { sub: inv.cost_value == null ? 'No cost prices recorded yet' : inv.cost_coverage + '% of stock has a cost price' }) : '') +
        kpi('Low stock', n0(inv.low), { alert: inv.low > 0, href: stockAt('low'), sub: inv.thresholds.pieces || inv.thresholds.metres ? 'At or below ' + [inv.thresholds.pieces ? inv.thresholds.pieces + ' pieces' : '', inv.thresholds.metres ? inv.thresholds.metres + ' m' : ''].filter(Boolean).join(' or ') : 'Alerts are off. Set a level in Delivery & payment.' }) +
        kpi('Out of stock', n0(inv.out), { alert: inv.out > 0, href: stockAt('out') }) + '</div>';

      var best = function (rows, shade) {
        if (!rows.length) return empty('No sales in these dates', '', 'chart');
        var max = rows[0].revenue || 1;
        return '<ul class="list">' + rows.map(function (r, i) { return '<li><span class="rank">' + (i + 1) + '</span><span class="grow">' + (shade && r.hex ? '<i class="swatch" style="background:' + esc(r.hex) + '"></i>' : '') + esc(r.name) + (shade && r.colour ? ' <span class="muted">' + esc(r.colour) + '</span>' : '') + '<span class="meter"><i style="width:' + (r.revenue / max * 100).toFixed(1) + '%"></i></span></span><span class="num">' + money(r.revenue) + '<span class="sub">' + [r.pieces ? n0(r.pieces) + ' pcs' : '', r.metres ? metres(r.metres) : ''].filter(Boolean).join(' · ') + '</span></span></li>'; }).join('') + '</ul>';
      };
      html += '<div class="grid3" style="margin-top:16px"><div class="card"><h3>Best-selling fabric articles</h3>' + best(d.best_articles) + '</div><div class="card"><h3>Best-selling shades</h3>' + best(d.best_shades, true) + '</div>' +
        '<div class="card"><h3>Stock by fabric quality</h3>' + (inv.distribution.length ? hbars(inv.distribution, function (r) { return r.category; }, function (r) { return r.value; }, function (r) { return [r.metres ? metres(r.metres) : '', r.pieces ? n0(r.pieces) + ' pcs' : ''].filter(Boolean).join(' · ') || '0'; }) + '<p class="muted small" style="margin-top:8px">Bar length shows value at selling price.</p>' : empty('No active stock', 'Add fabric under Fabrics, then receive stock in Inventory.', 'layers')) + '</div></div>';

      html += '<div class="grid2"><div class="card flush"><div class="card-h"><h3>Recent orders</h3><a href="#/orders" class="small">View all</a></div>' + (d.recent_orders.length ? '<div class="tbl"><table><tbody>' + d.recent_orders.map(function (o) { return '<tr class="click" data-go="#/orders/' + o.id + '"><td><b>' + esc(o.ref) + '</b><span class="sub">' + esc(o.name) + (o.city ? ', ' + esc(o.city) : '') + ' · ' + ago(o.created_at) + '</span></td><td>' + stTag(o.status) + ' ' + payTag(o) + '</td><td class="num">' + money(o.total) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('No orders yet', 'Orders appear here as soon as a customer reserves fabric.', 'bag')) + '</div>' +
        '<div class="card flush"><div class="card-h"><h3>Low-stock alerts</h3>' + (can('inventory') ? '<a href="#/inventory" class="small">Inventory</a>' : '') + '</div>' + (inv.alerts.length ? '<div class="tbl"><table><tbody>' + inv.alerts.map(function (p) { return '<tr' + (can('inventory') || can('products') ? ' class="click" data-go="#/' + (can('inventory') ? 'inventory' : 'products') + '/' + p.id + '"' : '') + '><td><i class="swatch" style="background:' + esc(p.colour_hex) + '"></i>' + esc(p.title) + '<span class="sub">' + esc(p.code) + '</span></td><td>' + (p.level === 'out' ? '<span class="tag dark">Out of stock</span>' : '<span class="tag blue">Low</span>') + '</td><td class="num">' + n0(p.stock) + ' pcs' + (p.price_per_m ? '<span class="sub">' + metres(p.stock_m) + '</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('Nothing is running low', inv.thresholds.pieces || inv.thresholds.metres ? '' : 'Low-stock alerts are off. Set a level in Delivery & payment.', 'check')) + '</div></div>';

      html += '<div class="grid2">' + (money_ok ? '<div class="card flush"><div class="card-h"><h3>Recent transactions</h3>' + (can('finance') ? '<a href="#/finance" class="small">Finance</a>' : '') + '</div>' + (d.transactions.length ? '<div class="tbl"><table><tbody>' + d.transactions.map(function (t) { return '<tr class="click" data-go="#/orders/' + t.order_id + '"><td><b>' + (t.kind === 'payment' ? 'Payment' : t.kind === 'refund' ? 'Refund' : 'Failed payment') + '</b><span class="sub">' + esc(t.ref) + ' · ' + esc(t.method || 'Method not recorded') + '</span></td><td class="muted small">' + when(t.at) + '</td><td class="num">' + (t.kind === 'refund' ? '−' : '') + money(t.amount) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('No payments recorded yet', 'Payments appear here when you confirm them on an order.', 'card')) + '</div>' : '') +
        '<div class="card"><div class="card-h"><h3>Customers</h3>' + (can('customers') ? '<a href="#/customers" class="small">All customers</a>' : '') + '</div><div class="stats">' +
        [[n0(cu.total), 'In total'], [n0(cu.buyers), 'Bought in period'], [n0(cu.new), 'New', 'Placed their first order in this period.'], [n0(cu.returning), 'Returning'], [cu.retention == null ? '—' : cu.retention + '%', 'Came back', cu.retention_base ? 'Share of the ' + cu.retention_base + ' customers of the previous period who ordered again in this one.' : 'Nobody bought in the previous period, so there is nothing to compare.']].map(function (s) { return '<div><b>' + s[0] + '</b><span>' + s[1] + (s[2] ? ' ' + tip(s[2]) : '') + '</span></div>'; }).join('') + '</div>' +
        '<p class="eyebrow" style="margin-top:16px">Top customers in this period</p>' + (cu.top.length ? '<ul class="list">' + cu.top.map(function (t, i) { return '<li><span class="rank">' + (i + 1) + '</span><span class="grow">' + esc(t.name) + '<span class="sub">' + plural(t.orders, 'order', 'orders') + '</span></span><span class="num">' + money(t.spent) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted small">Nobody ordered in these dates.</p>') + '</div></div>';
      view.innerHTML = html;
      bindRange('');
    });
  };

  /* ================= ORDERS ================= */
  pages.orders = function (arg, qs) {
    if (/^\d+$/.test(arg)) return orderPage(arg);
    var st = qs.get('status') || '', q = qs.get('q') || '', pay = qs.get('pay') || '', from = qs.get('from') || '', to = qs.get('to') || '';
    var params = 'status=' + encodeURIComponent(st) + '&q=' + encodeURIComponent(q) + '&pay=' + pay + '&from=' + from + '&to=' + to;
    return api('/orders?' + params).then(function (list) {
      var tabs = [['', 'All'], ['open', 'Open']].concat(Object.keys(ST).map(function (k) { return [k, ST[k]]; }));
      var filtered = q || pay || from || to;
      view.innerHTML = head('Orders', 'Newest first. Open an order to confirm it, record payment, dispatch it or print the invoice.', dl(BASE + '/orders.csv?' + params, 'Export CSV')) +
        '<nav class="tabs">' + tabs.map(function (t) { return '<a href="#/orders?status=' + t[0] + '"' + (t[0] === st ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<form class="tools" id="of"><input type="hidden" name="status" value="' + esc(st) + '"><input class="search" name="q" value="' + esc(q) + '" placeholder="Order number, name, phone or city" aria-label="Search orders">' +
        '<select name="pay" aria-label="Payment status">' + [['', 'Any payment status'], ['unpaid', 'Unpaid'], ['partial', 'Part paid'], ['paid', 'Paid']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === pay ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<span class="dates"><input type="date" name="from" value="' + esc(from) + '" aria-label="Placed on or after" title="Placed on or after"><span class="muted">to</span><input type="date" name="to" value="' + esc(to) + '" aria-label="Placed on or before" title="Placed on or before"></span><button class="ghost" data-busy="Filtering…">Apply filters</button>' + (filtered ? '<a href="#/orders?status=' + st + '" class="small">Clear filters</a>' : '') + '</form>' +
        '<div class="card flush">' + (list.length ? '<div class="tbl"><table><thead><tr><th>Order</th>' + sth('Customer') + '<th>Status</th><th>Payment</th>' + sth('Fabrics', 'n', 'num') + sth('Total', 'n', 'num') + sth('Placed', 't') + '</tr></thead><tbody>' + list.map(function (o) {
          return '<tr class="click" data-go="#/orders/' + o.id + '"><td><b>' + esc(o.ref) + '</b><span class="sub">' + (o.method === 'pickup' ? 'Pickup' : 'Delivery') + '</span></td><td>' + esc(o.name) + '<span class="sub">' + esc(o.phone) + (o.city ? ' · ' + esc(o.city) : '') + '</span></td><td>' + stTag(o.status) + '</td><td>' + payTag(o) + '</td><td class="num"' + dv(o.items) + '>' + o.items + '</td><td class="num"' + dv(o.total) + '>' + money(o.total) + '</td><td class="nowrap"' + dv(o.created_at) + '>' + when(o.created_at) + '</td></tr>';
        }).join('') + '</tbody></table></div>' + (list.length >= 500 ? '<p class="muted small" style="padding:10px 20px">Showing the latest 500. Narrow the dates to see older orders.</p>' : '') : (filtered || st ? empty('No orders match', filtered ? 'No order fits these filters.' : 'No order is at this stage right now.', 'bag', '<a class="btn ghost small" href="#/orders">Show all orders</a>') : empty('No orders yet', 'Orders appear here as soon as a customer reserves fabric on the shop.', 'bag'))) + '</div>';
      $('#of').onsubmit = function (e) { e.preventDefault(); var f = formData(e.target); location.hash = '#/orders?status=' + f.status + '&q=' + encodeURIComponent(f.q) + '&pay=' + f.pay + '&from=' + f.from + '&to=' + f.to; };
    });
  };

  function orderPage(id) {
    return api('/orders/' + id).then(function (o) {
      var paid = o.paid_amount - o.refunded, due = Math.max(0, o.total - paid), closed = o.status === 'cancelled' || o.status === 'refunded';
      var pickup = o.method === 'pickup';
      var nextLabel = { confirmed: 'Confirm order', processing: 'Start processing', ready: pickup ? 'Mark ready for pickup' : 'Mark ready for dispatch', dispatched: 'Mark dispatched', delivered: pickup ? 'Mark collected' : 'Mark delivered' };
      var nextHelp = { pending: 'Check the fabric is set aside and the customer has messaged you, then confirm.', confirmed: 'Start processing when you begin cutting or packing the fabric.', processing: 'Mark it ready once it is cut and packed.', ready: pickup ? 'Mark it collected when the customer picks it up in Lahore.' : 'Hand it to the courier, then mark it dispatched.', dispatched: 'Mark it delivered once the customer has the fabric.' };
      var html = head(esc(o.ref) + ' ' + stTag(o.status) + ' ' + payTag(o), 'Placed ' + when(o.created_at) + ' · ' + (o.method === 'pickup' ? 'Pickup in Lahore' : 'Delivery') + (o.hold_until && !o.paid_amount && !closed ? ' · held until ' + when(o.hold_until) : ''),
        '<div class="actions"><a class="btn ghost small" href="/secure-admin-portal/print/invoice/' + o.id + '" target="_blank" rel="noopener">' + icon('print') + 'Invoice</a><a class="btn ghost small" href="/secure-admin-portal/print/slip/' + o.id + '" target="_blank" rel="noopener">' + icon('print') + 'Packing slip</a><a class="btn ghost small" href="' + wa(o.phone) + '" target="_blank" rel="noopener">WhatsApp</a></div>');
      html += '<div class="split"><div>';
      html += '<div class="card flush"><h3>Items</h3><div class="tbl"><table><thead><tr><th>Item</th><th>Shade</th><th>Grade</th><th class="num">Quantity</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>' + o.items.map(function (i) {
        return '<tr' + (i.product_id && can('products') ? ' class="click" data-go="#/products/' + i.product_id + '"' : '') + '><td>' + esc(i.title) + '<span class="sub">' + esc(i.code) + (i.category ? ' · ' + esc(i.category) : '') + '</span></td><td>' + esc(i.colour || '—') + '</td><td>' + esc(i.grade || '—') + '</td><td class="num">' + qty(i.qty, i.unit) + '</td><td class="num">' + money(i.price) + (i.unit === 'metre' ? '/m' : '') + '</td><td class="num">' + money(i.line_total) + '</td></tr>';
      }).join('') + '</tbody></table></div><div style="padding:14px 20px 18px"><dl class="kv"><dt>Subtotal</dt><dd>' + money(o.subtotal) + '</dd>' + (o.discount ? '<dt>Discount ' + esc(o.discount_code || '') + '</dt><dd>−' + money(o.discount) + '</dd>' : '') + '<dt>' + esc(o.shipping_note || 'Delivery') + '</dt><dd>' + money(o.shipping) + '</dd><dt class="total">Total</dt><dd class="total">' + money(o.total) + '</dd><dt>Paid</dt><dd>' + money(o.paid_amount) + '</dd>' + (o.refunded ? '<dt>Refunded</dt><dd>−' + money(o.refunded) + '</dd>' : '') + '<dt class="total">Balance due</dt><dd class="total">' + money(due) + '</dd></dl></div></div>';
      html += '<form class="card" id="cf"><h3>Customer and delivery</h3><div class="row2">' + field('Name', 'name', o.name, 'required maxlength="80"') + field('Phone', 'phone', o.phone, 'required maxlength="20" type="tel" placeholder="0300 1234567"') + field('Email', 'email', o.email, 'type="email" maxlength="120" placeholder="Optional"') + field('City', 'city', o.city, 'maxlength="60" placeholder="e.g. Lahore"') + '</div>' + area('Address', 'address', o.address, 'maxlength="400" rows="2" placeholder="House, street, area"') +
        '<div class="row3">' + field('Delivery charge, PKR', 'shipping', o.shipping, 'type="number" min="0"', 'Changing it updates the order total.') + field('Courier', 'courier', o.courier, 'maxlength="60" placeholder="e.g. TCS"') + field('Tracking number', 'tracking', o.tracking, 'maxlength="80" placeholder="From the courier receipt"') + '</div>' + area('Staff notes', 'admin_notes', o.admin_notes, 'maxlength="2000" rows="2" placeholder="e.g. Wants it before Friday"', 'Only staff see these. The customer never does.') +
        (o.note ? '<p class="note grey"><b>Customer note:</b> ' + esc(o.note) + '</p>' : '') + (o.customer ? '<p class="small"><a href="#/customers/' + esc(o.customer.phone) + '">Customer profile: ' + o.customer.orders + ' orders</a></p>' : '') + '<p class="err" role="alert"></p><button>Save changes</button></form>';
      html += '<div class="grid2"><div class="card"><h3>History</h3><ul class="timeline">' + o.events.map(function (e) { return '<li>' + esc(e.text) + '<small>' + when(e.at) + (e.user ? ' · ' + esc(e.user) : '') + '</small></li>'; }).join('') + '</ul></div>' +
        '<div class="card"><h3>Stock movements</h3>' + (o.moves.length ? '<ul class="list">' + o.moves.map(function (m) { return '<li><span>' + (m.kind === 'sale' ? 'Taken' : m.kind === 'release' ? 'Returned' : esc(m.kind)) + (m.thaan_code ? ' · thaan ' + esc(m.thaan_code) : '') + '<span class="sub">' + when(m.at) + '</span></span><span class="num">' + (m.qty > 0 ? '+' : '') + (m.unit === 'metre' ? metres(m.qty) : n0(m.qty) + ' pcs') + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">No stock recorded.</p>') + '</div></div>';
      html += '</div><div>';
      html += '<div class="card"><h3>Fulfilment</h3><p>' + stTag(o.status) + '</p>' + (o.next.length && nextHelp[o.status] ? '<p class="muted small">' + nextHelp[o.status] + '</p>' : '') + (o.next.length ? '<div class="actions">' + o.next.map(function (s, i) { return '<button type="button" class="' + (i ? 'ghost small' : 'blue') + '" data-st="' + s + '">' + (nextLabel[s] || ST[s]) + '</button>'; }).join('') + '</div>' : '<p class="muted small">' + (closed ? 'This order is closed. Nothing more can change.' : 'This order is complete.') + '</p>') +
        (!closed && o.status !== 'delivered' ? '<p style="margin:14px 0 0"><button type="button" class="danger small" id="cancel">Cancel order</button></p>' : '') + (o.cancel_reason ? '<p class="muted small" style="margin-top:10px">Reason: ' + esc(o.cancel_reason) + '</p>' : '') + '</div>';
      html += '<div class="card"><h3>Payment</h3><dl class="kv"><dt>Total</dt><dd>' + money(o.total) + '</dd><dt>Received</dt><dd>' + money(paid) + '</dd><dt class="total">Balance due</dt><dd class="total">' + money(due) + '</dd></dl>' +
        (o.payments.length ? '<ul class="list" style="margin-top:12px">' + o.payments.map(function (p) { return '<li><span>' + (p.kind === 'payment' ? 'Received' : p.kind === 'refund' ? 'Refunded' : 'Failed') + ' · ' + esc(p.method || 'method not recorded') + '<span class="sub">' + when(p.at) + (p.reference ? ' · ref ' + esc(p.reference) : '') + (p.user ? ' · ' + esc(p.user) : '') + (p.note ? ' · ' + esc(p.note) : '') + '</span></span><span class="num">' + (p.kind === 'refund' ? '−' : '') + money(p.amount) + '</span></li>'; }).join('') + '</ul>' : '') +
        '<div class="actions" style="margin-top:14px">' + (o.can_pay && !closed && due > 0 ? '<button type="button" class="blue small" id="pay">Record payment</button><button type="button" class="ghost small" id="failed">Record failed payment</button>' : '') + (o.can_refund && paid > 0 ? '<button type="button" class="ghost small" id="refund">Record refund</button>' : '') + '</div>' +
        (o.can_pay ? '<p class="muted small" style="margin-top:12px">Only record a payment after you have seen it arrive in the bank or Raast app. Each one is logged with your name.</p>' : '') + '</div>';
      html += '</div></div>';
      view.innerHTML = html;
      var reload = function (msg) { return function () { toast(msg, 'ok'); orderPage(id); pulse(); }; };
      bind($('#cf'), function (d) { return api('/orders/' + id, { method: 'PUT', body: d }); }, reload('Customer and delivery details saved.'));
      var setStatus = function (s) { return api('/orders/' + id + '/status', { method: 'POST', body: { status: s } }).then(reload(o.ref + ' is now ' + (s === 'delivered' && pickup ? 'collected' : ST[s].toLowerCase()) + '.')); };
      var forward = 'Orders only move forward, so this step cannot be undone.';
      $$('[data-st]').forEach(function (b) {
        b.onclick = function () {
          var s = b.getAttribute('data-st');
          if (s === 'dispatched') return act('Dispatch ' + esc(o.ref), '<p class="muted">The courier and tracking number print on the packing slip, so you can answer “where is my order?” quickly.</p><div class="row2">' + field('Courier', 'courier', o.courier, 'maxlength="60" list="couriers" placeholder="e.g. TCS"') + field('Tracking number', 'tracking', o.tracking, 'maxlength="80" placeholder="From the courier receipt"') + '</div><datalist id="couriers">' + ['TCS', 'Leopards', 'M&P', 'Trax', 'PostEx', 'Pakistan Post', 'Own rider'].map(function (c) { return '<option value="' + c + '">'; }).join('') + '</datalist><p class="muted small">' + forward + '</p>', 'Mark dispatched', function (v) {
            return (v.courier !== (o.courier || '') || v.tracking !== (o.tracking || '') ? api('/orders/' + id, { method: 'PUT', body: { courier: v.courier, tracking: v.tracking } }) : Promise.resolve()).then(function () { return setStatus(s); });
          });
          if (s === 'delivered') return ask(pickup ? 'Has the customer collected ' + esc(o.ref) + '?' : 'Mark ' + esc(o.ref) + ' as delivered?', (pickup ? 'Do this once the customer has the fabric in hand. ' : 'Do this once the customer has received the fabric. ') + forward, nextLabel.delivered, function () { return setStatus(s); }, false);
          busy(b, true, 'Updating…'); setStatus(s).catch(function (e) { busy(b, false); fail(e); });
        };
      });
      var methods = ['Raast', 'Bank transfer', 'Cash on delivery', 'Cash', 'Card', 'Other'];
      var c;
      if ((c = $('#pay'))) c.onclick = function () { act('Record a payment for ' + esc(o.ref), '<p class="muted">Balance due: <b>' + money(due) + '</b>. Record only money you can see in the bank or Raast app.</p><div class="row2">' + field('Amount received, PKR', 'amount', due, 'type="number" min="1" max="' + due + '" required') + select('How it was paid', 'method', methods, o.payment_method || 'Raast') + '</div>' + field('Transaction reference', 'reference', '', 'maxlength="80" placeholder="e.g. TID 1234567890"', 'The ID in the bank or Raast app. It lets you match this payment later.') + field('Note', 'note', '', 'maxlength="300" placeholder="Optional, e.g. first of two payments"') + '<label class="check"><input type="checkbox" name="seen" required> I have seen this money arrive in the account</label>', 'Record payment', function (v) { return api('/orders/' + id + '/pay', { method: 'POST', body: v }).then(reload(money(v.amount) + ' recorded against ' + o.ref + '.')); }); };
      if ((c = $('#failed'))) c.onclick = function () { act('Record a failed payment', '<p class="muted">Keeps a note of a payment that did not arrive. The balance due does not change.</p><div class="row2">' + field('Amount tried, PKR', 'amount', '', 'type="number" min="0" placeholder="If known"') + select('How they tried to pay', 'method', methods, 'Raast') + '</div>' + field('Reference', 'reference', '', 'maxlength="80" placeholder="Optional"') + field('What happened', 'note', '', 'required maxlength="300" placeholder="e.g. Transfer was reversed by the bank"'), 'Record failed payment', function (v) { return api('/orders/' + id + '/failed', { method: 'POST', body: v }).then(reload('Failed payment noted on ' + o.ref + '.')); }); };
      if ((c = $('#refund'))) c.onclick = function () { act('Record a refund for ' + esc(o.ref), '<p class="muted">Record a refund after you have sent the money back. Up to <b>' + money(paid) + '</b> can be refunded.</p><div class="row2">' + field('Amount refunded, PKR', 'amount', paid, 'type="number" min="1" max="' + paid + '" required') + select('How it was sent', 'method', methods, 'Bank transfer') + '</div>' + field('Transaction reference', 'reference', '', 'maxlength="80" placeholder="e.g. TID 1234567890"') + field('Reason', 'note', '', 'required minlength="3" maxlength="300" placeholder="e.g. Shade did not match the photos"') + '<label class="check"><input type="checkbox" name="restock"> Put the fabric back on sale (full refunds only)</label>', 'Record refund', function (v) { return api('/orders/' + id + '/refund', { method: 'POST', body: v }).then(reload('Refund of ' + money(v.amount) + ' recorded.')); }, 'danger'); };
      if ((c = $('#cancel'))) c.onclick = function () { act('Cancel ' + esc(o.ref) + '?', area('Reason', 'reason', '', 'maxlength="300" rows="2" placeholder="e.g. Customer changed their mind"', 'Optional. Shown in the cancellation report.') + (o.status === 'dispatched' ? '<p class="note grey">This order was dispatched, so the fabric is not put back on sale automatically. Record a customer return in Inventory when it comes back.</p>' : '<label class="check"><input type="checkbox" name="restock" checked> Put the fabric back on sale</label>') + (paid > 0 ? '<p class="note">' + money(paid) + ' was paid. Record a refund after cancelling if money goes back.</p>' : ''), 'Cancel order', function (v) { return api('/orders/' + id + '/cancel', { method: 'POST', body: v }).then(reload(o.ref + ' is cancelled.')); }, 'danger', 'Keep order'); };
    });
  }

  /* ================= PRODUCTS ================= */
  var productCache = [];
  pages.products = function (arg, qs) {
    if (arg) return productForm(arg, qs);
    var st = qs.get('status') || '', q = (qs.get('q') || '').toLowerCase(), cat = qs.get('cat') || '';
    return api('/products').then(function (list) {
      productCache = list;
      var counts = { '': list.length }; list.forEach(function (p) { counts[p.status] = (counts[p.status] || 0) + 1; });
      var cats = list.map(function (p) { return p.quality; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort();
      var rows = list.filter(function (p) { return (!st || p.status === st) && (!cat || p.quality === cat) && (!q || (p.title + ' ' + p.code + ' ' + (p.article || '') + ' ' + p.colour).toLowerCase().indexOf(q) >= 0); });
      var link = function (s) { return '#/products?status=' + s + (cat ? '&cat=' + encodeURIComponent(cat) : '') + (q ? '&q=' + encodeURIComponent(q) : ''); };
      var filtered = q || cat;
      view.innerHTML = head('Fabrics', 'One row per shade. Shades that share an article name appear together on the shop.', '<a class="btn blue" href="#/products/new">' + icon('plus') + 'Add fabric</a>') +
        '<nav class="tabs">' + [['', 'All'], ['active', 'Active'], ['draft', 'Draft'], ['archived', 'Archived']].map(function (t) { return '<a href="' + link(t[0]) + '"' + (t[0] === st ? ' class="on"' : '') + '>' + t[1] + '<span>' + (counts[t[0]] || 0) + '</span></a>'; }).join('') + '</nav>' +
        '<form class="tools" id="pf"><input class="search" name="q" value="' + esc(q) + '" placeholder="Fabric name, SKU, article or shade" aria-label="Search fabrics"><select name="cat" aria-label="Fabric quality"><option value="">All qualities</option>' + cats.map(function (c) { return '<option' + (c === cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select><button class="ghost">Apply filters</button>' + (filtered ? '<a class="small" href="#/products?status=' + st + '">Clear filters</a>' : '') + '</form>' +
        '<form class="bulk" id="bulk" hidden><b id="bulk-n"></b><select name="action" aria-label="Bulk action"><option value="status:active">Set active</option><option value="status:draft">Set draft</option><option value="status:archived">Archive</option><option value="visible:1">Show in shop</option><option value="visible:0">Hide from shop</option><option value="category">Change fabric quality to…</option><option value="grade">Set grade to…</option><option value="price_pct">Raise or lower prices by %…</option><option value="price_set">Set piece price to…</option></select><input name="value" placeholder="Value" aria-label="New value" hidden><button class="blue small" data-busy="Applying…">Apply to selected</button><button type="button" class="ghost small" id="bulk-x">Clear selection</button></form>' +
        '<div class="card flush">' + (rows.length ? '<div class="tbl"><table><thead><tr><th><input type="checkbox" id="all" aria-label="Select all"></th><th></th>' + sth('Fabric') + sth('Quality') + '<th>Status</th>' + sth('Piece price', 'n', 'num') + sth('In stock', 'n', 'num') + '<th>On the shop</th></tr></thead><tbody>' + rows.map(function (p) {
          var im = p.images[0];
          return '<tr class="click" data-go="#/products/' + p.id + '"><td><input type="checkbox" class="sel" value="' + p.id + '" aria-label="Select"></td><td>' + (im ? '<img class="thumb" src="' + esc(im.small || im.src) + '" alt="" loading="lazy">' : '<span class="thumb" style="background:' + esc(p.colour_hex) + '"></span>') + '</td><td><b>' + esc(p.title) + '</b><span class="sub"><i class="swatch" style="background:' + esc(p.colour_hex) + '"></i>' + esc(p.code) + (p.grade ? ' · Grade ' + p.grade : '') + '</span></td><td>' + esc(p.quality) + (p.fabric_type ? '<span class="sub">' + esc(p.fabric_type) + '</span>' : '') + '</td><td>' + '<span class="tag' + (p.status === 'active' ? ' blue' : '') + '">' + PSTAT[p.status] + '</span></td><td class="num"' + dv(p.price_pkr) + '>' + money(p.price_pkr) + (p.price_per_m ? '<span class="sub">' + money(p.price_per_m) + '/m</span>' : '') + '</td><td class="num"' + dv(p.stock + (p.stock_m || 0)) + '>' + n0(p.stock) + ' pcs' + (p.price_per_m || p.stock_m ? '<span class="sub">' + metres(p.stock_m) + '</span>' : '') + '</td><td>' + (p.status === 'active' && p.visible ? (p.status_sale === 'available' ? '<span class="tag blue">On sale</span>' : p.status_sale === 'reserved' ? '<span class="tag">Reserved</span>' : '<span class="tag dark">Sold out</span>') : '<span class="tag plain">Hidden</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : list.length ? empty('No fabrics match', filtered ? 'Nothing fits this search.' : 'No fabric has this status.', 'tag', '<a class="btn ghost small" href="#/products">Show all fabrics</a>') : empty('No fabrics yet', 'Add your first fabric, then receive its stock in Inventory.', 'tag', '<a class="btn blue small" href="#/products/new">Add fabric</a>')) + '</div>';
      $('#pf').onsubmit = function (e) { e.preventDefault(); var f = formData(e.target); location.hash = '#/products?status=' + st + '&cat=' + encodeURIComponent(f.cat) + '&q=' + encodeURIComponent(f.q); };
      var bulk = $('#bulk'), sel = function () { return $$('.sel:checked').map(function (c) { return Number(c.value); }); };
      var sync = function () { var n = sel().length; bulk.hidden = !n; $('#bulk-n').textContent = n + ' selected'; };
      $$('.sel').forEach(function (c) { c.onchange = sync; });
      var all = $('#all'); if (all) all.onchange = function () { $$('.sel').forEach(function (c) { c.checked = all.checked; }); sync(); };
      bulk.action.onchange = function () { var v = bulk.action.value; bulk.value.hidden = v.indexOf(':') > 0; bulk.value.placeholder = v === 'price_pct' ? 'e.g. 10 or -5' : v === 'price_set' ? 'Price in PKR' : v === 'grade' ? 'A or B, empty to clear' : 'e.g. PV Blend'; bulk.value.value = ''; };
      $('#bulk-x').onclick = function () { $$('.sel').forEach(function (c) { c.checked = false; }); if (all) all.checked = false; sync(); };
      bulk.onsubmit = function (e) {
        e.preventDefault();
        var a = bulk.action.value.split(':'), ids = sel(), value = a.length > 1 ? (a[0] === 'visible' ? a[1] === '1' : a[1]) : bulk.value.value.trim().toUpperCase && a[0] === 'grade' ? bulk.value.value.trim().toUpperCase() : bulk.value.value.trim();
        if (!bulk.value.hidden && value === '' && a[0] !== 'grade') { toast('Enter the new value first.', 'err'); bulk.value.focus(); return; }
        var what = bulk.action.options[bulk.action.selectedIndex].text.replace('…', '') + (bulk.value.hidden ? '' : ' ' + (value === '' ? 'no grade' : a[0] === 'price_pct' ? value + '%' : a[0] === 'price_set' ? money(value) : value));
        ask('Change ' + ids.length + (ids.length === 1 ? ' fabric?' : ' fabrics?'), esc(what) + '. Each change is logged with your name.', 'Apply to ' + ids.length, function () { return api('/products/bulk', { method: 'POST', body: { ids: ids, action: a[0], value: value } }).then(function (r) { toast(r.count + (r.count === 1 ? ' fabric' : ' fabrics') + ' updated.', 'ok'); route(); }); }, false);
      };
    });
  };

  function productForm(arg, qs) {
    var isNew = arg === 'new';
    return (productCache.length ? Promise.resolve(productCache) : api('/products')).then(function (list) {
      productCache = list;
      return isNew ? null : api('/products/' + arg);
    }).then(function (p) {
      var copy = isNew && qs.get('copy') ? productCache.filter(function (x) { return x.id === Number(qs.get('copy')); })[0] : null;
      var b = p || (copy ? Object.assign({}, copy, { title: '', code: '', slug: '', colour: '', id: null }) : { status: 'active', visible: 1, colour_hex: '#1E3585' });
      var cats = productCache.map(function (x) { return x.quality; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      var arts = productCache.map(function (x) { return x.article; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      var fabs = productCache.map(function (x) { return x.fabric_type; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      var costs = can('products.cost');
      var html = head(isNew ? (copy ? 'New shade of ' + esc(copy.article || copy.title) : 'New fabric') : esc(p.title), isNew ? (copy ? 'Copied from ' + esc(copy.title) + '. Enter the new shade name, SKU and swatch.' : 'Add one shade. Once saved, use “Add another shade” for more colours of the same article.') : esc(p.code) + ' · ' + (p.status_sale === 'available' ? 'On sale' : p.status_sale === 'reserved' ? 'Reserved' : 'Sold out'),
        isNew ? '' : '<div class="actions"><a class="btn ghost small" href="#/products/new?copy=' + p.id + '">' + icon('plus') + 'Add another shade</a>' + (can('inventory') ? '<a class="btn ghost small" href="#/inventory/' + p.id + '">Stock &amp; thaans</a>' : '') + '<a class="btn ghost small" href="https://shop.enzolhr.com/products/' + esc(p.slug) + '/" target="_blank" rel="noopener">View in shop</a></div>');
      html += '<form id="prf"><div class="split"><div>' +
        '<div class="card"><h3>Fabric article</h3><div class="row2">' + field('Fabric name', 'title', b.title, 'required maxlength="80" placeholder="e.g. Moses Navy"', 'Shown on the shop. Usually the article and the shade.') + field('SKU', 'code', b.code, 'required maxlength="30" placeholder="e.g. MOSES-002"', 'Your own code. Printed on invoices and packing slips.') + field('Article name', 'article', b.article, 'maxlength="60" list="arts" placeholder="e.g. Moses"', 'Shades with the same article name are shown together.') + field('Fabric quality', 'quality', b.quality, 'required maxlength="60" list="cats" placeholder="e.g. PV Blend"', 'Becomes the category page on the shop.') + field('Fabric type', 'fabric_type', b.fabric_type, 'maxlength="60" list="fabs" placeholder="e.g. Wash & wear"') + field('Finish', 'finish', b.finish, 'maxlength="60" placeholder="e.g. Matte"') + '</div>' +
        '<datalist id="cats">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist><datalist id="arts">' + arts.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist><datalist id="fabs">' + fabs.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
        area('Description', 'description', b.description, 'maxlength="1000" rows="3" placeholder="How the fabric feels, its weight and what it suits, in two or three sentences"') + field('Highlighted note', 'note', b.note, 'maxlength="500" placeholder="e.g. Last pieces in this shade"', 'Optional. Shown in a box under the description.') + '</div>' +
        '<div class="card"><h3>Shade</h3><div class="row3">' + field('Shade name', 'colour', b.colour, 'required maxlength="40" placeholder="e.g. Navy"') + '<label>Swatch colour<input type="color" name="colour_hex" value="' + esc(b.colour_hex || '#1E3585') + '"><small class="hint">Pick the closest match. Shown until a photo is added.</small></label>' + select('Grade', 'grade', [['', 'Not set'], ['A', 'A grade'], ['B', 'B grade']], b.grade, '', 'Used in stock and sales reports.') + '</div></div>' +
        '<div class="card"><h3>Pricing</h3><div class="row2">' + field('Piece price, PKR', 'price_pkr', b.price_pkr, 'type="number" min="1" required placeholder="e.g. 4500"', 'For one whole piece.') + field('Piece length, metres', 'length_m', b.length_m, 'type="number" step="0.25" min="0.25" placeholder="e.g. 4.5"', 'Shown on the shop.') + field('Price per metre, PKR', 'price_per_m', b.price_per_m, 'type="number" min="1" placeholder="Empty: whole pieces only"', 'When set, customers can also buy this shade by the metre.') + '</div>' +
        (costs ? '<div class="row2">' + field('Cost per piece, PKR', 'cost_price', b.cost_price, 'type="number" min="0" placeholder="Optional"') + field('Cost per metre, PKR', 'cost_per_m', b.cost_per_m, 'type="number" min="0" placeholder="Optional"') + '</div><p class="muted small">Cost prices are private and never shown on the shop. They are saved on each order line when sold, so profit stays accurate if costs change later.</p>' : '') + '</div>' +
        '<div class="card"><h3>Search engine listing</h3>' + '<p class="muted small">How this fabric appears in Google. Leave empty to use the fabric name and description.</p>' + field('Page title', 'seo_title', b.seo_title, 'maxlength="70" placeholder="e.g. Moses Navy Men\'s Unstitched Fabric"', 'Up to 70 characters.') + area('Page description', 'seo_desc', b.seo_desc, 'maxlength="170" rows="2" placeholder="One or two sentences for search results"', 'Up to 170 characters.') + field('Web address', 'slug', b.slug, 'maxlength="80" pattern="[a-z0-9-]*" title="Lower-case letters, numbers and dashes" placeholder="Made from the fabric name"', 'Lower-case letters, numbers and dashes. Changing it later breaks links already shared.') + '</div>' +
        '</div><div>' +
        '<div class="card"><h3>Status</h3>' + select('Status', 'status', [['active', 'Active, for sale'], ['draft', 'Draft, not on the shop'], ['archived', 'Archived, kept for records']], b.status) + '<label class="check"><input type="checkbox" name="visible"' + (b.visible ? ' checked' : '') + '> Show on the shop when active</label><label class="check"><input type="checkbox" name="show_stock"' + (b.show_stock ? ' checked' : '') + '> Show customers how many pieces are left</label>' + field('Position on the shop', 'sort', b.sort || 0, 'type="number"', 'Lower numbers are listed first.') + '</div>' +
        '<div class="card"><h3>Stock</h3>' + (isNew ? '<div class="row2">' + field('Pieces in hand', 'stock', 0, 'type="number" min="0" step="1" inputmode="numeric"') + field('Loose metres in hand', 'stock_m', 0, 'type="text" inputmode="decimal" autocomplete="off"') + '</div><p class="muted small">Recorded as the opening stock. To track metres by thaan, leave metres at 0 and receive each thaan in Inventory after saving.</p>' : '<dl class="kv"><dt>Pieces</dt><dd>' + n0(p.stock) + '</dd><dt>Metres</dt><dd>' + metres(p.stock_m) + '</dd><dt>Reserved</dt><dd>' + n0(p.figures.piece.reserved) + ' pcs · ' + metres(p.figures.metre.reserved) + '</dd><dt>Sold</dt><dd>' + n0(p.figures.piece.sold) + ' pcs · ' + metres(p.figures.metre.sold) + '</dd></dl><p class="muted small" style="margin-top:10px">Stock changes only through Inventory, so every change is logged.</p>') + '</div>' +
        '<div class="card"><p class="err" role="alert"></p><div class="actions"><button class="blue">' + (isNew ? 'Create fabric' : 'Save changes') + '</button>' + (isNew ? '<a class="btn ghost" href="#/products">Cancel</a>' : '<button type="button" class="danger" id="pdel">Delete fabric</button>') + '</div><p class="muted small" style="margin-top:10px">Price and stock reach the shop at once. Names, photos and text appear within the hour, or straight away with Publish now.</p></div>' +
        '</div></div></form>';
      if (!isNew) html += '<div class="card"><div class="card-h"><h3>Photos</h3><label class="btn ghost small upload">' + icon('plus') + 'Add photos<input type="file" accept="image/*" multiple id="up"></label></div><p class="muted small">The first photo is the main one on the shop. Use ← to move a photo forward. Photos are cropped to portrait (4:5) and made smaller before upload.</p>' + (p.images.length ? '<div class="photos" id="ph">' + p.images.map(function (im, i) { return '<figure data-id="' + im.id + '"><img src="' + esc(im.small || im.src) + '" alt=""><figcaption>' + (i ? '<button type="button" class="ghost small" data-left aria-label="Move photo forward" title="Move forward">←</button>' : '') + '<button type="button" class="danger small" data-del>Remove</button></figcaption></figure>'; }).join('') + '</div>' : empty('No photos yet', 'The shop shows the shade swatch until a photo is added.', 'layout')) + '</div>';
      view.innerHTML = html;
      bind($('#prf'), function (d) { d.visible = !!d.visible; d.show_stock = !!d.show_stock; return api(isNew ? '/products' : '/products/' + p.id, { method: isNew ? 'POST' : 'PUT', body: d }); }, function (r) { toast(isNew ? 'Fabric created. Add photos below.' : 'Fabric saved.', 'ok'); productCache = []; if (isNew) location.hash = '#/products/' + r.id; else route(); });
      if (isNew) return;
      $('#pdel').onclick = function () { ask('Delete ' + esc(p.title) + '?', 'This removes the fabric from the admin and the shop for good. It cannot be undone. A fabric that has orders cannot be deleted: set its status to Archived instead.', 'Delete fabric', function () { return api('/products/' + p.id, { method: 'DELETE' }).then(function () { toast(p.title + ' deleted.', 'ok'); productCache = []; location.hash = '#/products'; }); }); };
      $('#up').onchange = function (e) {
        var files = Array.prototype.slice.call(e.target.files); if (!files.length) return;
        var lbl = $('#up').parentNode; lbl.classList.add('busy'); toast('Uploading ' + files.length + (files.length === 1 ? ' photo…' : ' photos…'));
        files.reduce(function (chain, file) {
          return chain.then(function () { return shrink(file, 1600, 2000, 4 / 5).then(function (big) { return shrink(file, 800, 1000, 4 / 5).then(function (small) { var fd = new FormData(); fd.append('big', big, 'big.webp'); fd.append('small', small, 'small.webp'); return api('/products/' + p.id + '/images', { method: 'POST', form: fd }); }); }); });
        }, Promise.resolve()).then(function () { toast(files.length === 1 ? 'Photo added.' : files.length + ' photos added.', 'ok'); route(); }).catch(function (err) { fail(err); route(); });
      };
      $$('#ph figure').forEach(function (fig) {
        var id = fig.getAttribute('data-id');
        $('[data-del]', fig).onclick = function () { ask('Remove this photo?', 'It is taken off the shop at the next publish.', 'Remove photo', function () { return api('/images/' + id, { method: 'DELETE' }).then(function () { toast('Photo removed.', 'ok'); route(); }); }); };
        var l = $('[data-left]', fig); if (l) l.onclick = function () { var ids = $$('#ph figure').map(function (x) { return x.getAttribute('data-id'); }), i = ids.indexOf(id); ids.splice(i, 1); ids.splice(i - 1, 0, id); api('/products/' + p.id + '/images', { method: 'PUT', body: { order: ids } }).then(route).catch(fail); };
      });
    });
  }

  // Resize and crop a photo in the browser, so uploads are small and the same shape as the shop's photos.
  function shrink(file, w, h, ratio) {
    // imageOrientation 'from-image' turns phone photos upright (their camera rotation tag); older code drew them sideways
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (bmp) {
      var sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
      if (ratio) { if (sw / sh > ratio) { sx = (sw - sh * ratio) / 2; sw = sh * ratio; } else { sy = (sh - sw / ratio) / 2; sh = sw / ratio; } }
      var scale = Math.min(1, w / sw), c = document.createElement('canvas');
      c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
      c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return new Promise(function (ok, no) { c.toBlob(function (b) { b && b.type === 'image/webp' ? ok(b) : no(new Error('This browser cannot make WebP photos. Use Chrome or Edge.')); }, 'image/webp', 0.82); });
    });
  }

  /* ================= STOCK COUNT: the simple stock screen =================
     One card per colour: A quality, B quality and defective, each as 4 m pieces and loose metres. Type what is on the
     shelf and press Save. A quality is what the shop and the till sell. */
  pages.stock = function (arg, qs) {
    return api('/stock-sheet').then(function (d) {
      var q = (qs.get('q') || '').toLowerCase();
      var GR = [['A', 'A quality', 'Sold in the shop and at the till'], ['B', 'B quality', 'Kept separate, not sold online'], ['D', 'Defective', 'Damaged or faulty']];
      var MO = d.metre_mode;   // metres only (Dec 25): one box per quality, in metres
      var row = function (c, g) {
        var v = c[g[0]], unset = !c.updated && c.status === 'draft' && !v.loose;   // a new colour: empty until its first count
        if (MO) return '<tr data-g="' + g[0] + '"><th scope="row"><b>' + g[1] + '</b><span class="sub">' + g[2] + '</span></th><td><input data-f="cuts" type="hidden" value="0"><input data-f="loose" inputmode="decimal" value="' + (unset ? '' : v.loose) + '"' + (unset ? ' placeholder="Not set"' : '') + ' aria-label="' + g[1] + ' in metres"></td></tr>';
        return '<tr data-g="' + g[0] + '"><th scope="row"><b>' + g[1] + '</b><span class="sub">' + g[2] + '</span></th>' +
          '<td><div class="step"><button type="button" class="ghost" data-step="-1" aria-label="One piece less">−</button>' +
          '<input data-f="cuts" inputmode="numeric" value="' + v.cuts + '" aria-label="' + g[1] + ', ' + c.piece_m + ' m pieces">' +
          '<button type="button" class="ghost" data-step="1" aria-label="One piece more">+</button></div></td>' +
          '<td><input data-f="loose" inputmode="decimal" value="' + v.loose + '" aria-label="' + g[1] + ', loose fabric in metres"></td></tr>';
      };
      var card = function (c) {
        return '<form class="card stock-card" data-id="' + c.id + '" data-name="' + esc((c.title + ' ' + c.code).toLowerCase()) + '">' +
          '<div class="stock-h">' + (c.photo ? '<img src="' + esc(c.photo) + '" alt="" width="44" height="44">' : '<i class="swatch big" style="background:' + esc(c.hex) + '"></i>') +
          '<div><h3>' + esc(c.colour || c.title) + '</h3><span class="sub">' + esc(c.code) + (c.status === 'draft' ? ' · draft, hidden from the shop' : '') + (c.updated ? ' · counted ' + ago(c.updated) : c.status === 'draft' ? ' · stock not set' : '') + '</span></div></div>' +
          '<table class="stock-t"><thead><tr><th></th>' + (MO ? '<th>Metres</th>' : '<th>' + c.piece_m + ' m pieces</th><th>Loose fabric (metres)</th>') + '</tr></thead><tbody>' + GR.map(function (g) { return row(c, g); }).join('') + '</tbody></table>' +
          '<p class="err" role="alert"></p><button class="blue big-btn">Save ' + esc(c.colour || c.title) + '</button></form>';
      };
      var arts = d.articles.map(function (a) {
        var cols = a.colours.filter(function (c) { return !q || (c.title + ' ' + c.code).toLowerCase().indexOf(q) >= 0; });
        return cols.length || !q ? section(esc(a.article) + ' <span class="muted small">' + a.colours.length + (a.colours.length === 1 ? ' colour' : ' colours') + '</span>', d.can_add ? '<button type="button" class="ghost small" data-addc="' + a.colours[0].id + '" data-art="' + esc(a.article) + '">' + icon('plus') + 'Add a colour</button>' : '') +
          '<div class="stock-grid">' + cols.map(card).join('') + '</div>' : '';
      }).join('');
      view.innerHTML = head('Stock count', MO ? 'Type the metres on the shelf for each colour, then press Save. A quality is what the shop and the till sell. Decimals work, like 2.5 or .78.' : 'Type what is on the shelf for each colour, then press Save. A quality is what the shop and the till sell. Loose fabric takes decimals, like 2.5 or .78.') +
        '<form class="tools" id="stock-q"><input class="search" name="q" value="' + esc(q) + '" placeholder="Find a colour or code" aria-label="Find a colour"><button class="ghost">Find</button>' + (q ? '<a class="btn ghost" href="#/stock">Show all</a>' : '') + '</form>' +
        (arts || '<div class="card">' + empty('No fabrics yet', 'Add a fabric under Fabrics first.', 'box') + '</div>');
      $('#stock-q').onsubmit = function (e) { e.preventDefault(); location.hash = '#/stock' + (e.target.q.value.trim() ? '?q=' + encodeURIComponent(e.target.q.value.trim()) : ''); };
      $$('.stock-card').forEach(function (f) {
        $$('[data-step]', f).forEach(function (b) { b.onclick = function () { var i = $('[data-f=cuts]', b.parentNode), n = (parseInt(i.value, 10) || 0) + Number(b.getAttribute('data-step')); i.value = Math.max(0, n); f.classList.add('dirty'); }; });
        $$('input', f).forEach(function (i) { i.oninput = function () { f.classList.add('dirty'); }; i.onfocus = function () { if (i.value === '0') i.select(); }; });
        bind(f, function () {
          var body = {}; $$('tr[data-g]', f).forEach(function (r) { body[r.getAttribute('data-g')] = { cuts: $('[data-f=cuts]', r).value, loose: $('[data-f=loose]', r).value }; });
          return api('/stock-sheet/' + f.getAttribute('data-id'), { method: 'PUT', body: body });
        }, function (r) {
          ['A', 'B', 'D'].forEach(function (g) { var tr = $('tr[data-g=' + g + ']', f); $('[data-f=cuts]', tr).value = r[g].cuts; $('[data-f=loose]', tr).value = r[g].loose; });
          f.classList.remove('dirty'); var b = $('.big-btn', f), t = b.textContent; b.textContent = 'Saved ✓'; setTimeout(function () { b.textContent = t; }, 2500); toast('Saved.', 'ok');
        });
      });
      $$('[data-addc]').forEach(function (b) { b.onclick = function () {
        act('Add a colour to ' + esc(b.getAttribute('data-art')), field('Colour name', 'colour', '', 'required maxlength="40" placeholder="e.g. Bottle green"') + '<label>Colour<input type="color" name="hex" value="#1E3585"></label>' +
          '<p class="muted small">It copies this fabric’s price and details. It stays hidden from the shop until you add its photo under Fabrics.</p>', 'Add colour', function (v) {
          return api('/stock-sheet/colour', { method: 'POST', body: { base_id: b.getAttribute('data-addc'), colour: v.colour, hex: v.hex } }).then(function (r) { toast(r.title + ' added. Count its stock below.', 'ok'); route(); });
        });
      }; });
    });
  };

  /* ================= INVENTORY ================= */
  var KIND = { opening: 'Opening balance', receive: 'Received', sale: 'Sold', release: 'Returned from order', damage: 'Damaged', wastage: 'Wastage', adjust: 'Adjustment', return: 'Customer return', transfer: 'Moved' };
  function movesTable(rows, showProduct) {
    return rows.length ? '<div class="tbl"><table><thead><tr><th>When</th>' + (showProduct ? '<th>Product</th>' : '') + '<th>Movement</th><th>Thaan</th><th class="num">Quantity</th><th>By</th><th>Note</th></tr></thead><tbody>' + rows.map(function (m) {
      return '<tr' + (m.order_id ? ' class="click" data-go="#/orders/' + m.order_id + '"' : '') + '><td class="nowrap">' + when(m.at) + '</td>' + (showProduct ? '<td>' + esc(m.title || '—') + '<span class="sub">' + esc(m.code || '') + '</span></td>' : '') + '<td>' + (KIND[m.kind] || esc(m.kind)) + (m.ref ? '<span class="sub">' + esc(m.ref) + '</span>' : '') + '</td><td>' + esc(m.thaan_code || '—') + '</td><td class="num">' + (m.kind === 'transfer' ? '—' : (m.qty > 0 ? '+' : '') + (m.unit === 'metre' ? metres(m.qty) : n0(m.qty) + ' pcs')) + '</td><td>' + esc(m.user) + '</td><td class="muted small">' + esc(m.note) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : empty('No movements yet', '', 'list');
  }
  pages.inventory = function (arg, qs) {
    if (arg === 'moves') return movesPage(qs);
    if (/^\d+$/.test(arg)) return inventoryItem(arg);
    var flt = qs.get('filter') || '', q = (qs.get('q') || '').toLowerCase();
    return api('/inventory').then(function (rows) {
      var costs = can('products.cost');
      var isOut = function (r) { return r.stock <= 0 && (!r.price_per_m || r.stock_m < 1); };
      var active = rows.filter(function (r) { return r.status === 'active'; });
      var sum = function (k) { return active.reduce(function (s, r) { return s + (r[k] || 0); }, 0); };
      var show = rows.filter(function (r) { return (flt === 'out' ? r.status === 'active' && isOut(r) : flt === 'low' ? r.status === 'active' && !isOut(r) : flt === 'b' ? r.b_metres > 0 || r.grade === 'B' : flt === 'all' ? true : r.status === 'active') && (!q || (r.title + ' ' + r.code + ' ' + (r.article || '')).toLowerCase().indexOf(q) >= 0); });
      if (flt === 'low') show.sort(function (a, b) { return (a.stock + a.stock_m) - (b.stock + b.stock_m); });
      var costVal = active.some(function (r) { return r.cost_value != null; }) ? sum('cost_value') : null;
      view.innerHTML = head('Inventory', 'Stock of every shade in pieces and metres. Open a shade to receive a thaan or record a stock change.', '<div class="actions"><a class="btn ghost small" href="#/inventory/moves">Stock movement log</a></div>') +
        '<div class="kpis">' + kpi('Metres available', metres(sum('stock_m')), { hero: 1, sub: n0(sum('stock')) + ' cut pieces' }) + kpi('Value at selling price', money(sum('retail_value'))) + (costs ? kpi('Cost value', costVal == null ? '—' : money(costVal), { sub: costVal == null ? 'No cost prices yet' : 'Where a cost is recorded' }) : '') +
        kpi('Reserved, unpaid', active.reduce(function (s, r) { return s + r.figures.piece.reserved; }, 0) + ' pcs · ' + metres(active.reduce(function (s, r) { return s + r.figures.metre.reserved; }, 0))) +
        kpi('Damaged & wastage', active.reduce(function (s, r) { return s + r.figures.piece.damaged; }, 0) + ' pcs · ' + metres(active.reduce(function (s, r) { return s + r.figures.metre.damaged; }, 0))) +
        kpi('Out of stock', n0(active.filter(isOut).length), { href: '#/inventory?filter=out', alert: active.some(isOut) }) + kpi('B grade', metres(sum('b_metres')), { href: '#/inventory?filter=b' }) + '</div>' +
        '<nav class="tabs" style="margin-top:20px">' + [['', 'Active'], ['low', 'Lowest stock first'], ['out', 'Out of stock'], ['b', 'B grade'], ['all', 'All, including draft and archived']].map(function (t) { return '<a href="#/inventory?filter=' + t[0] + '"' + (t[0] === flt ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<form class="tools" id="if"><input class="search" name="q" value="' + esc(q) + '" placeholder="Fabric name, SKU or article" aria-label="Search stock"><button class="ghost">Search</button>' + (q ? '<a class="small" href="#/inventory?filter=' + flt + '">Clear search</a>' : '') + '</form>' +
        '<div class="card flush">' + (show.length ? '<div class="tbl"><table><thead><tr>' + sth('Fabric') + sth('Grade') + sth('Pieces', 'n', 'num') + sth('Metres', 'n', 'num') + '<th class="num">On thaans</th><th class="num">Reserved</th><th class="num">Sold</th><th class="num">Damaged</th>' + sth('Value', 'n', 'num') + '</tr></thead><tbody>' + show.map(function (r) {
          var f = r.figures, both = function (k) { return [f.piece[k] ? n0(f.piece[k]) + ' pcs' : '', f.metre[k] ? metres(f.metre[k]) : ''].filter(Boolean).join('<br>') || '—'; };
          return '<tr class="click" data-go="#/inventory/' + r.id + '"><td><i class="swatch" style="background:' + esc(r.colour_hex) + '"></i><b>' + esc(r.title) + '</b><span class="sub">' + esc(r.code) + (r.status !== 'active' ? ' · ' + PSTAT[r.status] : '') + '</span></td><td>' + esc(r.grade || '—') + '</td><td class="num"' + dv(r.stock) + '>' + (r.stock <= 0 ? '<span class="tag dark">0</span>' : n0(r.stock)) + '</td><td class="num"' + dv(r.stock_m) + '>' + metres(r.stock_m) + '</td><td class="num">' + (r.thaans ? r.thaans + ' · ' + metres(r.stock_m - r.untracked_m) : '—') + '</td><td class="num">' + both('reserved') + '</td><td class="num">' + both('sold') + '</td><td class="num">' + both('damaged') + '</td><td class="num"' + dv(r.retail_value) + '>' + money(r.retail_value) + (costs && r.cost_value != null ? '<span class="sub">cost ' + money(r.cost_value) + '</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : (q ? empty('No stock matches', 'Nothing fits this search.', 'layers', '<a class="btn ghost small" href="#/inventory">Show all stock</a>') : flt === 'out' ? empty('Nothing is out of stock', 'Every active shade has stock.', 'check') : flt === 'b' ? empty('No B grade stock', '', 'layers') : empty('No stock yet', 'Add a fabric, then open it here to receive its first thaan.', 'layers', can('products') ? '<a class="btn blue small" href="#/products/new">Add fabric</a>' : ''))) + '</div>';
      $('#if').onsubmit = function (e) { e.preventDefault(); location.hash = '#/inventory?filter=' + flt + '&q=' + encodeURIComponent(e.target.q.value); };
    });
  };
  function inventoryItem(id) {
    return Promise.all([api('/inventory/' + id), api('/inventory/moves?product=' + id)]).then(function (res) {
      var d = res[0], moves = res[1], p = d.product, f = d.figures, costs = can('products.cost');
      var live = d.thaans.filter(function (t) { return t.metres_left > 0; }), onTh = live.reduce(function (s, t) { return s + t.metres_left; }, 0);
      var html = head('<i class="swatch" style="background:' + esc(p.colour_hex) + ';width:18px;height:18px"></i>' + esc(p.title), esc(p.code) + (p.article ? ' · ' + esc(p.article) : '') + ' · ' + esc(p.quality), '<div class="actions">' + (can('products') ? '<a class="btn ghost small" href="#/products/' + p.id + '">Edit fabric</a>' : '') + '<a class="btn ghost small" href="#/inventory">All stock</a></div>');
      html += '<div class="kpis">' + kpi('Pieces available', n0(p.stock), { hero: 1 }) + kpi('Metres available', metres(p.stock_m), { sub: live.length ? live.length + ' thaans · ' + metres(Math.max(0, p.stock_m - onTh)) + ' untracked' : 'No thaans recorded' }) +
        kpi('Reserved, unpaid', n0(f.piece.reserved) + ' pcs · ' + metres(f.metre.reserved)) + kpi('Sold', n0(f.piece.sold) + ' pcs · ' + metres(f.metre.sold)) + kpi('Damaged & wastage', n0(f.piece.damaged) + ' pcs · ' + metres(f.metre.damaged)) + '</div>';
      html += '<div class="grid2" style="margin-top:16px"><form class="card" id="mvf"><h3>Record a stock change</h3><div class="row2">' + select('What happened', 'kind', [['receive', 'Received stock'], ['return', 'Customer return'], ['damage', 'Damaged'], ['wastage', 'Cutting wastage (metres)'], ['adjust', 'Correction after a stock count']], 'receive') + select('Counted in', 'unit', [['piece', 'Pieces'], ['metre', 'Metres']], p.price_per_m ? 'metre' : 'piece') + field('Quantity', 'qty', '', 'type="text" inputmode="decimal" autocomplete="off" required placeholder="e.g. 2, 2.5 or .78"', '<span id="qty-h">How much came in.</span>') + select('Thaan', 'thaan_id', [['', 'No thaan (untracked metres)']].concat(d.thaans.filter(function (t) { return t.metres_left > 0; }).map(function (t) { return [t.id, t.code + ' · ' + metres(t.metres_left) + ' left']; })), '', '', 'Only for metres.') + '</div>' + field('Note', 'note', '', 'maxlength="300" placeholder="e.g. Recount on 12 Dec found 2 pieces fewer"', '<span id="note-h">Optional.</span>') + '<p class="err" role="alert"></p><button>Record stock change</button><p class="muted small" style="margin-top:10px">Stock can never go below zero. Large or unusual changes notify the owner.</p></form>' +
        '<form class="card" id="thf"><h3>Receive a thaan</h3><div class="row2">' + field('Thaan number', 'code', '', 'required maxlength="40" placeholder="e.g. T-1043"', 'The number on the thaan label.') + field('Metres on the thaan', 'metres', '', 'type="text" inputmode="decimal" autocomplete="off" required placeholder="e.g. 52.5"') + select('Grade', 'grade', [['A', 'A grade'], ['B', 'B grade']], p.grade === 'B' ? 'B' : 'A') + field('Kept at', 'location', '', 'maxlength="60" placeholder="e.g. Shop, Godown"') + (costs ? field('Cost per metre, PKR', 'cost_per_m', p.cost_per_m, 'type="number" min="0" placeholder="Optional"') : '') + '</div>' + field('Note', 'note', '', 'maxlength="300" placeholder="Optional, e.g. supplier or lot"') + '<p class="err" role="alert"></p><button>Receive thaan</button><p class="muted small" style="margin-top:10px">Adds the metres to this shade and logs the receipt. Metre sales take from the oldest thaan first.</p></form></div>';
      html += '<div class="card flush"><div class="card-h"><h3>Thaans</h3></div>' + (d.thaans.length ? '<div class="tbl"><table><thead><tr><th>Thaan</th><th>Grade</th><th class="num">Received</th><th class="num">Remaining</th><th>Used</th><th>Location</th>' + (costs ? '<th class="num">Cost/m</th>' : '') + '<th>Received on</th><th></th></tr></thead><tbody>' + d.thaans.map(function (t) {
        var used = t.metres_in ? Math.round((1 - t.metres_left / t.metres_in) * 100) : 0;
        return '<tr><td><b>' + esc(t.code) + '</b>' + (t.note ? '<span class="sub">' + esc(t.note) + '</span>' : '') + '</td><td>' + t.grade + '</td><td class="num">' + metres(t.metres_in) + '</td><td class="num">' + (t.metres_left > 0 ? metres(t.metres_left) : '<span class="tag plain">Finished</span>') + '</td><td style="min-width:90px"><span class="meter"><i style="width:' + used + '%"></i></span></td><td>' + esc(t.location || '—') + '</td>' + (costs ? '<td class="num">' + (t.cost_per_m == null ? '—' : money(t.cost_per_m)) + '</td>' : '') + '<td class="nowrap">' + date(t.received_at) + '</td><td>' + (t.metres_left > 0 ? '<button type="button" class="ghost small" data-tr="' + t.id + '" data-code="' + esc(t.code) + '">Move</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : empty('No thaans recorded', 'Receive a thaan above to track metres roll by roll. Metres without a thaan are counted as untracked stock.', 'layers')) + '</div>';
      html += '<div class="card flush"><div class="card-h"><h3>Movement log</h3>' + dl(BASE + '/inventory/moves?product=' + p.id + '&format=csv') + '</div>' + movesTable(moves, false) + '</div>';
      view.innerHTML = html;
      var done = function (m) { return function () { toast(m, 'ok'); inventoryItem(id); }; };
      var mv = $('#mvf'), QH = { receive: ['How much came in.', 'Optional.'], return: ['How much the customer brought back.', 'Optional, e.g. the order number.'], damage: ['How much is damaged and can no longer be sold.', 'Optional, e.g. what happened.'], wastage: ['Metres lost in cutting.', 'Optional.'], adjust: ['Use a minus sign to reduce, e.g. -2.', 'Required: say why the count changed.'] };
      mv.kind.onchange = function () { var k = mv.kind.value; $('#qty-h').textContent = QH[k][0]; $('#note-h').textContent = QH[k][1]; mv.note.required = k === 'adjust'; if (k === 'wastage') { mv.unit.value = 'metre'; mv.unit.onchange(); } };
      mv.unit.onchange = function () { mv.qty.inputMode = mv.unit.value === 'metre' ? 'decimal' : 'numeric'; mv.qty.placeholder = mv.unit.value === 'metre' ? 'e.g. 2, 2.5 or .78' : 'e.g. 2'; mv.thaan_id.disabled = mv.unit.value !== 'metre'; if (mv.thaan_id.disabled) mv.thaan_id.value = ''; };
      mv.unit.onchange();
      bind(mv, function (v) { return api('/inventory/' + id + '/move', { method: 'POST', body: v }); }, function () { done('Stock change recorded for ' + p.title + '.')(); });
      bind($('#thf'), function (v) { v.product_id = id; return api('/thaans', { method: 'POST', body: v }); }, function () { done('Thaan received and added to stock.')(); });
      $$('[data-tr]').forEach(function (b) { b.onclick = function () { act('Move thaan ' + esc(b.getAttribute('data-code')), field('New location', 'location', '', 'required maxlength="60" placeholder="e.g. Godown"'), 'Move thaan', function (v) { return api('/thaans/' + b.getAttribute('data-tr') + '/transfer', { method: 'POST', body: v }).then(done('Thaan ' + b.getAttribute('data-code') + ' moved to ' + v.location + '.')); }); }; });
    });
  }
  function movesPage(qs) {
    var kind = qs.get('kind') || '';
    return api('/inventory/moves?kind=' + kind).then(function (rows) {
      view.innerHTML = head('Stock movement log', 'Every change to stock, newest first. Entries cannot be edited or removed.', dl(BASE + '/inventory/moves?kind=' + kind + '&format=csv', 'Export CSV')) +
        '<nav class="tabs">' + [['', 'All']].concat(Object.keys(KIND).map(function (k) { return [k, KIND[k]]; })).map(function (t) { return '<a href="#/inventory/moves?kind=' + t[0] + '"' + (t[0] === kind ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<div class="card flush">' + movesTable(rows, true) + '</div>' + (rows.length >= 1000 ? '<p class="muted small">Showing the latest 1,000. The CSV has the same rows.</p>' : '');
    });
  }

  /* ================= CUSTOMERS ================= */
  var SEG = { new: 'New', returning: 'Returning', vip: 'Top 10%', lapsed: 'Lapsed' };
  pages.customers = function (arg, qs) {
    if (arg) return customerPage(arg);
    var q = qs.get('q') || '', seg = qs.get('segment') || '';
    var p = 'q=' + encodeURIComponent(q) + '&segment=' + seg;
    return api('/customers?' + p).then(function (list) {
      view.innerHTML = head('Customers', 'Everyone who has placed an order, matched by phone number.', dl(BASE + '/customers?' + p + '&format=csv', 'Export CSV')) +
        '<nav class="tabs">' + [['', 'All']].concat(Object.keys(SEG).map(function (k) { return [k, SEG[k]]; })).map(function (t) { return '<a href="#/customers?segment=' + t[0] + '"' + (t[0] === seg ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<form class="tools" id="sf"><input class="search" name="q" value="' + esc(q) + '" placeholder="Name, phone, city or email" aria-label="Search customers"><button class="ghost">Search</button>' + (q ? '<a class="small" href="#/customers?segment=' + seg + '">Clear search</a>' : '') + '</form>' +
        '<p class="muted small">Returning: more than one order. Top 10%: the customers who have paid the most. Lapsed: no order for 90 days.</p>' +
        '<div class="card flush">' + (list.length ? '<div class="tbl"><table><thead><tr>' + sth('Customer') + sth('City') + '<th>Group</th>' + sth('Orders', 'n', 'num') + sth('Paid', 'n', 'num') + sth('Average order', 'n', 'num') + sth('Last order') + sth('Customer since') + '</tr></thead><tbody>' + list.map(function (c) {
          return '<tr class="click" data-go="#/customers/' + esc(c.phone) + '"><td><b>' + esc(c.name) + '</b><span class="sub">+' + esc(c.phone) + (c.email ? ' · ' + esc(c.email) : '') + '</span></td><td>' + esc(c.city || '—') + '</td><td><span class="tag' + (c.segment === 'vip' ? ' blue' : c.segment === 'lapsed' ? ' plain' : '') + '">' + SEG[c.segment] + '</span></td><td class="num"' + dv(c.orders) + '>' + c.orders + '</td><td class="num"' + dv(c.spent) + '>' + money(c.spent) + '</td><td class="num"' + dv(c.aov) + '>' + money(c.aov) + '</td><td class="nowrap"' + dv(c.last_order) + '>' + date(c.last_order) + '</td><td class="nowrap"' + dv(c.first_order) + '>' + date(c.first_order) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : (q || seg ? empty('No customers match', q ? 'Nothing fits this search.' : 'Nobody is in this group yet.', 'users', '<a class="btn ghost small" href="#/customers">Show all customers</a>') : empty('No customers yet', 'Customers appear here after their first order.', 'users'))) + '</div>';
      $('#sf').onsubmit = function (e) { e.preventDefault(); location.hash = '#/customers?segment=' + seg + '&q=' + encodeURIComponent(e.target.q.value); };
    });
  };
  function customerPage(phone) {
    return api('/customers/' + encodeURIComponent(phone)).then(function (c) {
      view.innerHTML = head(esc(c.name) + ' <span class="tag' + (c.segment === 'vip' ? ' blue' : '') + '">' + SEG[c.segment] + '</span>', '+' + esc(c.phone) + (c.city ? ' · ' + esc(c.city) : ''), '<div class="actions"><a class="btn ghost small" href="' + wa(c.phone) + '" target="_blank" rel="noopener">WhatsApp</a>' + (c.email ? '<a class="btn ghost small" href="mailto:' + esc(c.email) + '">Email</a>' : '') + '</div>') +
        '<div class="kpis">' + kpi('Orders', n0(c.orders), { hero: 1 }) + kpi('Paid', money(c.spent)) + kpi('Ordered value', money(c.ordered)) + kpi('Average order', money(c.aov)) + kpi('Last order', date(c.last_order), { sub: c.days_since === 0 ? 'Today' : c.days_since === 1 ? 'Yesterday' : c.days_since + ' days ago' }) + kpi('Customer since', date(c.first_order)) + '</div>' +
        '<div class="split" style="margin-top:16px"><div class="card flush"><h3>Order history</h3>' + (c.history.length ? '<div class="tbl"><table><tbody>' + c.history.map(function (o) { return '<tr class="click" data-go="#/orders/' + o.id + '"><td><b>' + esc(o.ref) + '</b><span class="sub">' + when(o.created_at) + '</span></td><td>' + stTag(o.status) + ' ' + payTag(o) + '</td><td class="num">' + money(o.total) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('No orders')) + '</div>' +
        '<form class="card" id="cuf"><h3>Details and notes</h3>' + field('Name', 'name', c.name, 'required maxlength="80"') + field('Email', 'email', c.email, 'type="email" maxlength="120" placeholder="Optional"') + field('City', 'city', c.city, 'maxlength="60" placeholder="e.g. Lahore"') + area('Address', 'address', c.address, 'maxlength="400" rows="2" placeholder="House, street, area"') + area('Staff notes', 'notes', c.notes, 'maxlength="2000" rows="3" placeholder="e.g. Prefers dark shades, wants a call before dispatch"', 'Only staff see these.') + '<p class="err" role="alert"></p><button>Save customer</button></form></div>';
      bind($('#cuf'), function (v) { return api('/customers/' + encodeURIComponent(phone), { method: 'PUT', body: v }); }, function () { toast('Customer details saved.', 'ok'); });
    });
  }

  /* ================= FINANCE ================= */
  pages.finance = function (arg, qs) {
    var R = getRange(qs);
    return api('/finance?' + R.qs).then(function (d) {
      var s = d.summary;
      var html = head('Finance', 'Money in, money owed and money out. You record each payment once you see it arrive; nothing is marked paid automatically.', rangeBar('finance', R));
      html += '<div class="kpis">' + kpi('Collected', money(s.collected), { hero: 1, tip: 'Payments recorded in the period.' }) + kpi('Net sales', money(s.net), { tip: 'Gross sales minus discounts minus refunds.' }) + kpi('Still to collect', money(s.receivable), { sub: s.receivable_orders + ' orders · ' + s.unpaid + ' unpaid, ' + s.partial + ' part paid', alert: s.receivable > 0, tip: 'Balance due on every open order, whenever placed.' }) + kpi('Refunds', money(s.refunds)) + kpi('Expenses', money(s.expenses)) + kpi('Kept after refunds & expenses', money(s.net_after_expenses), { tip: 'Collected minus refunds minus expenses in the period.' }) + '</div>';
      html += '<div class="grid2" style="margin-top:16px"><div class="card"><h3>Sales breakdown</h3><dl class="kv"><dt>Gross sales (items)</dt><dd>' + money(s.gross) + '</dd><dt>Discounts</dt><dd>−' + money(s.discounts) + '</dd><dt>Refunds</dt><dd>−' + money(s.refunds) + '</dd><dt class="total">Net sales</dt><dd class="total">' + money(s.net) + '</dd><dt>Delivery charges</dt><dd>' + money(s.shipping) + '</dd><dt class="total">Total order value</dt><dd class="total">' + money(s.revenue) + '</dd><dt>Collected in period</dt><dd>' + money(s.collected) + '</dd><dt>Still receivable (all open orders)</dt><dd>' + money(s.receivable) + '</dd></dl></div>' +
        '<div class="card"><h3>By payment method</h3>' + (d.methods.length ? hbars(d.methods, function (m) { return m.method; }, function (m) { return m.amount; }, function (m) { return money(m.amount) + ' · ' + m.n; }) : empty('No payments in this period', '', 'card')) + '</div></div>';
      html += '<div class="card flush"><div class="card-h"><h3>Still to collect</h3><span class="muted small">Oldest first</span></div>' + (d.receivables.length ? '<div class="tbl"><table><thead><tr><th>Order</th><th>Status</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Due</th><th>Placed</th></tr></thead><tbody>' + d.receivables.map(function (o) { return '<tr class="click" data-go="#/orders/' + o.id + '"><td><b>' + esc(o.ref) + '</b><span class="sub">' + esc(o.name) + ' · ' + esc(o.phone) + '</span></td><td>' + stTag(o.status) + '</td><td class="num">' + money(o.total) + '</td><td class="num">' + money(o.paid_amount - o.refunded) + '</td><td class="num"><b>' + money(o.due) + '</b></td><td class="nowrap">' + when(o.created_at) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('Nothing is owed', 'Every open order is paid in full.', 'check')) + '</div>';
      html += '<div class="card flush"><div class="card-h"><h3>Transactions in period</h3>' + dl(BASE + '/payments.csv?' + R.qs) + '</div>' + (d.payments.length ? '<div class="tbl"><table><thead><tr><th>When</th><th>Order</th><th>Type</th><th>Method</th><th>Reference</th><th>Recorded by</th><th class="num">Amount</th></tr></thead><tbody>' + d.payments.map(function (p) { return '<tr class="click" data-go="#/orders/' + p.order_id + '"><td class="nowrap">' + when(p.at) + '</td><td>' + esc(p.ref) + '<span class="sub">' + esc(p.name) + '</span></td><td>' + (p.kind === 'payment' ? '<span class="tag blue">Payment</span>' : p.kind === 'refund' ? '<span class="tag">Refund</span>' : '<span class="tag dark">Failed</span>') + '</td><td>' + esc(p.method || '—') + '</td><td>' + esc(p.reference || '—') + '</td><td>' + esc(p.user) + '</td><td class="num">' + (p.kind === 'refund' ? '−' : '') + money(p.amount) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('No payments in these dates', 'Record a payment on its order once you see the money arrive.', 'card')) + '</div>';
      html += '<div class="grid2"><div class="card"><h3>Reconciliation</h3>' + (d.reconcile.length ? '<ul class="list">' + d.reconcile.map(function (r) { return '<li><span class="grow"><a href="#/orders/' + r.id + '">' + esc(r.ref) + '</a> · ' + esc(r.name) + '<span class="sub">' + esc(r.issue) + '</span></span><span class="num small">' + money(r.paid_amount) + ' / ' + money(r.ledger_paid) + '</span></li>'; }).join('') + '</ul><p class="muted small" style="margin-top:8px">Order paid amount / payment records. Add the missing reference or payment so they match.</p>' : '<p class="muted">Every order’s paid amount matches its payment records, and every payment has a reference.</p>') + '</div>' +
        '<div class="card"><h3>Failed payments</h3>' + (d.failed.length ? '<ul class="list">' + d.failed.map(function (p) { return '<li><span class="grow"><a href="#/orders/' + p.order_id + '">' + esc(p.ref) + '</a> · ' + esc(p.method || '') + '<span class="sub">' + when(p.at) + (p.note ? ' · ' + esc(p.note) : '') + '</span></span><span class="num">' + money(p.amount) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">None in these dates.</p>') + '</div></div>';
      html += '<div class="split"><div class="card flush"><div class="card-h"><h3>Expenses in period</h3></div>' + (d.expenses.length ? '<div class="tbl"><table><thead><tr><th>Date</th><th>Category</th><th>Note</th><th>By</th><th class="num">Amount</th><th></th></tr></thead><tbody>' + d.expenses.map(function (e) { return '<tr><td class="nowrap">' + date(e.day) + '</td><td>' + esc(e.category) + '</td><td class="muted small">' + esc(e.note) + '</td><td>' + esc(e.user) + '</td><td class="num">' + money(e.amount) + '</td><td><button type="button" class="ghost small" data-xdel="' + e.id + '" data-what="' + esc(e.category + ', ' + money(e.amount) + ' on ' + date(e.day)) + '">Delete</button></td></tr>'; }).join('') + '</tbody></table></div>' : empty('No expenses in these dates', 'Add courier, packaging and other costs with the form here, so the figures are complete.', 'wallet')) + '</div>' +
        '<form class="card" id="exf"><h3>Add an expense</h3>' + field('Date paid', 'day', pkToday(), 'type="date" required max="' + pkToday() + '"') + field('Category', 'category', '', 'required maxlength="40" list="excats" placeholder="e.g. Courier"', 'Pick from the list or type a new one.') + '<datalist id="excats">' + ['Courier', 'Packaging', 'Advertising', 'Photography', 'Rent', 'Salaries', 'Utilities', 'Other'].concat(d.expense_categories.map(function (c) { return c.category; })).filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' + field('Amount, PKR', 'amount', '', 'type="number" min="1" required placeholder="e.g. 1500"') + field('Note', 'note', '', 'maxlength="300" placeholder="Optional, e.g. TCS bill for November"') + '<p class="err" role="alert"></p><button>Add expense</button></form></div>';
      view.innerHTML = html;
      bindRange('finance');
      bind($('#exf'), function (v) { return api('/expenses', { method: 'POST', body: v }); }, function () { toast('Expense added.', 'ok'); route(); });
      $$('[data-xdel]').forEach(function (b) { b.onclick = function () { ask('Delete this expense?', esc(b.getAttribute('data-what')) + '. The deletion is logged with your name.', 'Delete expense', function () { return api('/expenses/' + b.getAttribute('data-xdel'), { method: 'DELETE' }).then(function () { toast('Expense deleted.', 'ok'); route(); }); }); }; });
    });
  };

  /* ================= ANALYTICS ================= */
  pages.analytics = function (arg, qs) {
    var R = getRange(qs);
    return api('/analytics?' + R.qs).then(function (d) {
      var csvL = function (k) { return dl(BASE + '/analytics.csv?report=' + k + '&' + R.qs); };
      var hasM = d.articles.some(function (r) { return r.margin != null; });
      var salesTable = function (rows, first, shade) {
        return rows.length ? '<div class="tbl"><table><thead><tr><th>' + first + '</th><th class="num">Orders</th><th class="num">Pieces</th><th class="num">Metres</th><th class="num">Revenue</th>' + (hasM ? '<th class="num">Margin</th>' : '') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr><td>' + esc(r.name) + (shade ? '<span class="sub">' + esc(r.code || '') + (r.colour ? ' · ' + esc(r.colour) : '') + (r.grade ? ' · ' + r.grade : '') + '</span>' : r.category ? '<span class="sub">' + esc(r.category) + '</span>' : '') + '</td><td class="num">' + r.orders + '</td><td class="num">' + n0(r.pieces) + '</td><td class="num">' + metres(r.metres) + '</td><td class="num">' + money(r.revenue) + '</td>' + (hasM ? '<td class="num">' + (r.margin == null ? '—' : money(r.margin) + '<span class="sub">' + r.margin_pct + '%</span>') + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table></div>' : empty('No sales in this period', '', 'chart');
      };
      var tot = d.days.reduce(function (s, x) { return { orders: s.orders + x.orders, revenue: s.revenue + x.revenue }; }, { orders: 0, revenue: 0 });
      var byDay = []; for (var dd = R.from; dd <= R.to; dd = addDays(dd, 1)) { var f = d.days.filter(function (x) { return x.day === dd; })[0] || {}; byDay.push({ day: dd, revenue: f.revenue || 0, orders: f.orders || 0 }); }
      var html = head('Analytics', 'Sales, stock and shop visits for the chosen dates. Every table downloads as a spreadsheet (CSV).', rangeBar('analytics', R));
      html += '<div class="card"><div class="card-h"><h3>Revenue by day</h3>' + csvL('days') + '</div><div class="chart-sum"><div><b>' + money(tot.revenue) + '</b><span>Revenue</span></div><div><b>' + n0(tot.orders) + '</b><span>Orders</span></div><div><b>' + (tot.orders ? money(tot.revenue / tot.orders) : '—') + '</b><span>Average order</span></div></div>' + (tot.orders ? barChart(byDay, 'revenue', null, fmtMoney) : empty('No sales in this period', '', 'chart')) + '</div>';
      html += section('Sales');
      html += '<div class="card flush"><div class="card-h"><h3>By fabric article</h3>' + csvL('articles') + '</div>' + salesTable(d.articles, 'Article') + '</div>';
      html += '<div class="grid2"><div class="card flush"><div class="card-h"><h3>By fabric quality</h3>' + csvL('categories') + '</div>' + salesTable(d.categories, 'Quality') + '</div><div class="card flush"><div class="card-h"><h3>By shade</h3>' + csvL('shades') + '</div>' + salesTable(d.shades.slice(0, 15), 'Shade', true) + '</div></div>';
      html += '<div class="grid3"><div class="card"><div class="card-h"><h3>Day of week</h3>' + csvL('weekdays') + '</div>' + hbars(d.weekdays, function (w) { return w.name; }, function (w) { return w.revenue; }, function (w) { return w.orders + ' · ' + short(w.revenue); }) + '<p class="muted small" style="margin-top:8px">Orders · revenue</p></div>' +
        '<div class="card"><div class="card-h"><h3>Top cities</h3>' + csvL('cities') + '</div>' + (d.cities.length ? hbars(d.cities, function (c) { return c.city; }, function (c) { return c.revenue; }, function (c) { return c.orders + ' · ' + short(c.revenue); }) + '<p class="muted small" style="margin-top:8px">Orders · revenue</p>' : empty('No orders in these dates', '', 'truck')) + '</div>' +
        '<div class="card"><div class="card-h"><h3>Cancellations & refunds</h3>' + csvL('cancellations') + '</div><dl class="kv"><dt>Orders placed</dt><dd>' + d.cancellations.orders + '</dd><dt>Cancelled</dt><dd>' + d.cancellations.cancelled + (d.cancellations.rate != null ? ' (' + d.cancellations.rate + '%)' : '') + '</dd><dt>Value cancelled</dt><dd>' + money(d.cancellations.cancelled_value) + '</dd><dt>Orders with refunds</dt><dd>' + d.cancellations.refunded + '</dd><dt>Refunded</dt><dd>' + money(d.cancellations.refunded_value) + '</dd></dl>' + (d.cancellations.reasons.length ? '<ul class="list" style="margin-top:10px">' + d.cancellations.reasons.map(function (r) { return '<li><span>' + esc(r.reason) + '</span><span>' + r.n + '</span></li>'; }).join('') + '</ul>' : '') + '</div></div>';
      html += section('Stock');
      html += '<div class="grid2"><div class="card flush"><div class="card-h"><h3>Running out soonest</h3></div><p class="muted small" style="padding:0 20px">Days of stock left at the pace sold in this period. A forecast, not a promise.</p>' + (d.running_low.length ? '<div class="tbl"><table><tbody>' + d.running_low.map(function (s) { return '<tr class="click" data-go="#/inventory/' + s.id + '"><td>' + esc(s.title) + '<span class="sub">' + esc(s.code) + '</span></td><td class="num">' + n0(s.stock) + ' pcs<span class="sub">' + metres(s.stock_m) + '</span></td><td class="num"><b>' + (s.days_cover === 0 ? 'Out' : s.days_cover + ' days') + '</b></td></tr>'; }).join('') + '</tbody></table></div>' : empty('Not enough sales to forecast', '', 'chart')) + '</div>' +
        '<div class="card flush"><div class="card-h"><h3>Slow movers</h3>' + csvL('slow') + '</div><p class="muted small" style="padding:0 20px">In stock, but not sold in this period.</p>' + (d.slow.length ? '<div class="tbl"><table><tbody>' + d.slow.slice(0, 15).map(function (s) { return '<tr class="click" data-go="#/inventory/' + s.id + '"><td>' + esc(s.title) + '<span class="sub">' + esc(s.code) + '</span></td><td class="num">' + n0(s.stock) + ' pcs<span class="sub">' + metres(s.stock_m) + '</span></td><td class="num">' + (s.last_sale ? 'Last sold ' + s.days_since_sale + ' d ago' : 'Never sold') + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('Everything in stock sold', '', 'box')) + '</div></div>';
      html += '<div class="card flush"><div class="card-h"><h3>Stock turnover</h3>' + csvL('stock') + '</div>' + '<div class="tbl"><table><thead><tr><th>Product</th><th class="num">In stock</th><th class="num">Sold in period</th><th class="num">Turnover ' + tip('Units sold in the period divided by average stock held. Higher means stock sells faster.') + '</th><th class="num">Days of cover</th></tr></thead><tbody>' + d.stock.slice().sort(function (a, b) { return (b.turnover || 0) - (a.turnover || 0); }).map(function (s) { return '<tr><td>' + esc(s.title) + '<span class="sub">' + esc(s.code) + '</span></td><td class="num">' + n0(s.stock) + ' pcs · ' + metres(s.stock_m) + '</td><td class="num">' + n0(s.sold_pieces) + ' pcs · ' + metres(s.sold_metres) + '</td><td class="num">' + (s.turnover == null ? '—' : s.turnover) + '</td><td class="num">' + (s.days_cover == null ? '—' : s.days_cover) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
      var t = d.traffic, views = t.days.reduce(function (s, x) { return s + x.views; }, 0);
      html += section('Shop traffic');
      html += '<div class="card"><div class="card-h"><h3>Page views</h3><span class="muted small">' + n0(views) + ' views · counted without cookies</span></div>' + (views ? barChart(t.days, 'views', null, fmtCount) : empty('No visits recorded in this period', '', 'chart')) + '</div>';
      var tl = function (title, rows) { return '<div class="card"><h3>' + title + '</h3>' + (rows.length ? hbars(rows, function (r) { return r.name; }, function (r) { return r.views; }, function (r) { return n0(r.views); }) : '<p class="muted">No visits recorded in these dates.</p>') + '</div>'; };
      html += '<div class="grid2">' + tl('Where page views came from', t.sources) + tl('Most viewed pages', t.pages) + '</div><div class="grid2">' + tl('Page views by country', t.countries) + tl('Phone or computer', t.devices) + '</div>';
      view.innerHTML = html;
      bindRange('analytics');
    });
  };

  /* ================= VISITORS (owner only: IP addresses are personal data) ================= */
  var CN = null; try { CN = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) {}
  var countryName = function (c) { if (!c) return 'Unknown'; if (c === 'XX' || c === '??') return 'Unknown'; if (c === 'T1') return 'Tor network'; try { return (CN && CN.of(c)) || c; } catch (e) { return c; } };
  var flag = function (c) { return /^[A-Z]{2}$/.test(c || '') && c !== 'XX' && c !== 'T1' ? String.fromCodePoint.apply(null, c.split('').map(function (x) { return 127397 + x.charCodeAt(0); })) + ' ' : ''; };
  var place = function (r) { return [r.city, r.region].filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', '); };
  pages.visitors = function (arg, qs) {
    // which site and whether likely robots are shown are kept while you change dates
    var keep = {}; try { keep = JSON.parse(sessionStorage.getItem('enzo_vis') || '{}'); } catch (e) {}
    var site = (qs.get('site') || keep.site) === 'main' ? 'main' : 'shop', robots = (qs.get('robots') || keep.robots) === 'show' ? 'show' : 'hide';
    try { sessionStorage.setItem('enzo_vis', JSON.stringify({ site: site, robots: robots })); } catch (e) {}
    var R = getRange(qs), country = qs.get('country') || '', ip = qs.get('ip') || '', pg = Number(qs.get('page')) || 0;
    var f = R.qs + '&site=' + site + '&robots=' + robots + (country ? '&country=' + encodeURIComponent(country) : '') + (ip ? '&ip=' + encodeURIComponent(ip) : '');
    var link = function (extra, o) { o = o || {}; return '#/visitors?p=custom&' + R.qs + '&site=' + (o.site || site) + '&robots=' + (o.robots || robots) + extra; };
    var siteName = site === 'main' ? 'enzolhr.com' : 'the shop';
    return api('/visitors?' + f + '&page=' + pg).then(function (d) {
      var t = d.totals, filt = country || ip, h = d.health;
      var html = head('Visitors', 'Each page view on ' + siteName + ' with its country, place, IP address and device. Kept for ' + d.keep_days + ' days, then deleted. Visitors whose browser asks not to be tracked are not listed.', rangeBar('visitors', R));
      html += '<div class="tools"><span class="seg"><a href="' + link('', { site: 'shop' }) + '"' + (site === 'shop' ? ' class="on"' : '') + '>Shop</a><a href="' + link('', { site: 'main' }) + '"' + (site === 'main' ? ' class="on"' : '') + '>enzolhr.com</a></span>' +
        '<span class="seg"><a href="' + link('', { robots: 'hide' }) + '"' + (robots === 'hide' ? ' class="on"' : '') + '>Hide likely robots</a><a href="' + link('', { robots: 'show' }) + '"' + (robots === 'show' ? ' class="on"' : '') + '>Show everything</a></span>' + tip('Likely robots are views from cloud and data-centre networks, such as Google Merchant Center checks and test browsers. Home, office and mobile networks are never hidden.') +
        (h.last_at ? '<span class="tag ' + (h.ok ? 'good' : 'warn') + '">Last view received ' + when(h.last_at) + (h.ok ? '' : ' · none in ' + Math.round(h.hours_since / 24) + ' days') + '</span>' : '<span class="tag warn">No views received yet</span>') + '</div>';
      if (d.ips_shown) html += '<form class="tools" id="vf"><input class="search" name="ip" value="' + esc(ip) + '" placeholder="IP address, e.g. 39.45.12.8" aria-label="Show one IP address">' +
        (country ? '<input type="hidden" name="country" value="' + esc(country) + '">' : '') + '<button class="ghost">Show</button>' +
        (filt ? '<a class="small" href="' + link('') + '">Show every visitor</a>' : '') + dl(BASE + '/visitors.csv?' + f, 'Export CSV') + '</form>';
      if (filt) html += '<p class="muted small">Showing ' + (country ? flag(country) + esc(countryName(country)) : '') + (country && ip ? ' · ' : '') + (ip ? 'IP ' + esc(ip) : '') + '</p>';
      html += '<div class="kpis">' + kpi('Page views', n0(t.visits), { tip: 'One for each page opened, so one person who opens five pages counts five.' }) +
        kpi('People (est.)', n0(t.people), { tip: 'Each IP address counted once a day. An estimate: several people can share one mobile or office address, and one phone can change address.' }) +
        kpi(d.ips_shown ? 'Different IP addresses' : 'Different networks', n0(t.ips), { tip: 'Several people can share one address, for example on the same mobile network or office Wi-Fi.' }) +
        kpi('Likely robots', n0(d.robots_total), { sub: robots === 'hide' ? 'hidden from these figures' : 'included in these figures' }) + '</div>';
      var top = function (title, rows, label, val, href) { return '<div class="card"><h3>' + title + '</h3>' + (rows.length ? rows.map(function (r) { var inner = '<span>' + label(r) + '</span><span class="num">' + val(r) + '</span>'; return href ? '<a class="hrow" href="' + href(r) + '">' + inner + '</a>' : '<div class="hrow">' + inner + '</div>'; }).join('') : '<p class="muted">No visits in these dates.</p>') + '</div>'; };
      html += '<div class="grid3">' +
        top('Countries', d.countries, function (r) { return flag(r.name) + esc(countryName(r.name)); }, function (r) { return n0(r.visits) + '<span class="sub">' + n0(r.ips) + ' IPs</span>'; }, function (r) { return link('&country=' + encodeURIComponent(r.name || 'XX')); }) +
        top('Cities', d.cities, function (r) { return flag(r.country) + esc(place(r)); }, function (r) { return n0(r.visits); }) +
        top('Devices', d.devices, function (r) { return esc(r.name); }, function (r) { return n0(r.visits); }) + '</div>';
      html += '<div class="card flush"><div class="card-h"><h3>Every page view</h3><span class="muted small">Newest first · times in Pakistan time</span></div>' +
        (d.visits.length ? '<div class="tbl"><table><thead><tr><th>When</th><th>Country and place</th>' + (d.ips_shown ? '<th>IP address</th>' : '') + '<th>Device</th><th>Page</th><th>Came from</th></tr></thead><tbody>' + d.visits.map(function (v) {
          return '<tr><td class="nowrap">' + when(v.at) + (v.likely_bot ? '<span class="sub">Likely robot</span>' : '') + '</td><td>' + flag(v.country) + esc(countryName(v.country)) + (place(v) ? '<span class="sub">' + esc(place(v)) + '</span>' : '') + '</td>' +
            (d.ips_shown ? '<td class="nowrap">' + (v.ip ? '<a href="' + link('&ip=' + encodeURIComponent(v.ip)) + '" title="Show every visit from this address">' + esc(v.ip) + '</a>' : '—') + '</td>' : '') +
            '<td>' + esc(v.device) + '<span class="sub">' + esc(v.os) + ' · ' + esc(v.browser) + '</span></td><td class="small">' + esc(v.path) + '</td><td class="small">' + esc(v.source) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty(filt ? 'No visits match' : 'No visits recorded in these dates', filt ? 'Try other dates or show every visitor.' : (site === 'main' ? 'enzolhr.com views are listed here once its counter is switched on.' : 'Visits are listed here as people open the shop.'), 'users')) +
        (pg || d.more ? '<div class="tools" style="padding:12px 20px">' + (pg ? '<a class="btn ghost small" href="' + link((country ? '&country=' + encodeURIComponent(country) : '') + (ip ? '&ip=' + encodeURIComponent(ip) : '') + '&page=' + (pg - 1)) + '">Newer</a>' : '') + (d.more ? '<a class="btn ghost small" href="' + link((country ? '&country=' + encodeURIComponent(country) : '') + (ip ? '&ip=' + encodeURIComponent(ip) : '') + '&page=' + (pg + 1)) + '">Older</a>' : '') + '</div>' : '') + '</div>';
      view.innerHTML = html;
      bindRange('visitors');
      if ($('#vf')) $('#vf').onsubmit = function (e) { e.preventDefault(); var v = e.target.ip.value.trim(); location.hash = link((country ? '&country=' + encodeURIComponent(country) : '') + (v ? '&ip=' + encodeURIComponent(v) : '')); };
    });
  };

  /* ================= WEBSITE (enzolhr.com content; see worker/src/site.js) ================= */
  pages.website = function () {
    return Promise.all([api('/site'), api('/site/page?path=/').catch(function () { return {}; }), api('/site/history'), api('/site/photos').catch(function () { return { photos: [] }; })]).then(function (r) {
      var d = r[0], home = r[1], hist = r[2].history, B = d.blocks, pub = d.can_publish, lib = r[3].photos;
      var upToDate = d.live_version >= d.version;
      var html = head('Website content', 'Change parts of enzolhr.com here. Drafts change nothing for visitors. Published changes reach enzolhr.com within about 15 minutes, and every version can be put back.') +
        '<div class="tools"><span class="tag ' + (upToDate ? 'good' : 'warn') + '">' + (upToDate ? 'enzolhr.com is up to date' : 'enzolhr.com is updating: published changes show within about 15 minutes') + '</span>' +
          '<a class="btn ghost small" href="#/site-preview?path=%2F">' + icon('eye') + 'Preview a page</a></div>';
      var state = function (key) {
        var b = B[key] || {}, out = [];
        if (b.published) out.push('Live since ' + when(b.published.at) + ' (' + esc(b.published.by) + ')');
        if (b.draft) out.push('<b>Draft not yet live</b>, saved ' + when(b.draft.at) + ' by ' + esc(b.draft.by));
        if (!out.length) out.push('Showing the page’s own text');
        return '<p class="muted small">' + out.join(' · ') + '</p>';
      };
      var val = function (key) { var b = B[key] || {}; return (b.draft || b.published || {}).body || null; };
      var buttons = function (key) {
        var b = B[key] || {};
        return '<div class="tools"><button type="submit" data-act="draft" class="ghost">Save draft</button>' + (pub ? '<button type="submit" data-act="publish">Publish</button>' : '') +
          (b.draft ? '<button type="button" class="ghost" data-discard="' + esc(key) + '">Discard draft</button>' : '') + '<p class="err" role="alert"></p></div>';
      };
      // announcement bar
      var a = val('announcement') || { text: '', link: '', link_text: '' };
      html += '<form class="card" data-key="announcement"><h3>Announcement bar</h3>' + state('announcement') +
        '<p class="muted small">A slim navy bar along the bottom of every page. Publish it empty to remove it.</p>' +
        field('Text', 'text', a.text, 'maxlength="160" placeholder="e.g. PV suiting in stock from 25 December"') +
        '<div class="row2">' + field('Link (optional)', 'link', a.link, 'maxlength="200" placeholder="/quote/ or https://…"', 'A page on enzolhr.com starting with /, or a full https:// address.') + field('Link words', 'link_text', a.link_text, 'maxlength="30" placeholder="e.g. Ask for prices"') + '</div>' +
        '<div class="pv" data-pv="announcement" style="margin:8px 0 12px"></div>' + buttons('announcement') + '</form>';
      // home banner
      var h = val('hero') || { kicker: home.hero_kicker || '', headline: home.hero_headline || '', lead: home.hero_lead || '' };
      html += '<form class="card" data-key="hero"><h3>Home page banner</h3>' + state('hero') +
        field('Small line above the headline', 'kicker', h.kicker, 'maxlength="80"') +
        area('Headline', 'headline', h.headline, 'maxlength="120" rows="3"', 'Up to 3 lines; each line starts on its own row on large screens.') +
        area('Paragraph under the headline', 'lead', h.lead, 'maxlength="400" rows="4"') + buttons('hero') + '</form>';
      // menu: the top menu and the phone menu on every page, and the header button
      var mv = val('menu'), ownMenu = !mv || !mv.items.length;
      var mItems = ownMenu ? (home.menu || []) : mv.items;
      var mCta = ownMenu ? (home.cta || { text: '', link: '', off: false }) : { text: mv.cta_text, link: mv.cta_link, off: mv.cta_off };
      html += '<form class="card" data-key="menu"><h3>Menu</h3>' + state('menu') +
        '<p class="muted small">The links at the top of every page and in the phone menu. Up to 8. Use the arrows to change the order; untick Show to keep a link without showing it.</p>' +
        '<div class="menu-rows"></div><p><button type="button" class="ghost small" id="menu-add">' + icon('plus') + 'Add a link</button></p>' +
        '<h4 style="margin-top:14px">Header button</h4><div class="row2">' + field('Button words', 'cta_text', mCta.text, 'maxlength="30"') + field('Where it goes', 'cta_link', mCta.link, 'maxlength="200" placeholder="/quote/"') + '</div>' +
        '<label class="check"><input type="checkbox" name="cta_off"' + (mCta.off ? ' checked' : '') + '> No header button</label>' +
        buttons('menu') + (pub && !ownMenu ? '<p class="small" style="margin-top:6px"><button type="button" class="ghost small" id="menu-own">Go back to the site’s own menu</button></p>' : '') + '</form>';
      // home page sections on/off
      var sw = val('switches') || { hide: [] }, secs = home.sections || [];
      html += '<form class="card" data-key="switches"><h3>Home page sections</h3>' + state('switches') +
        '<p class="muted small">Switch a section off to hide it from visitors. Its content stays on the page, so switching it back on brings it back as it was.</p>' +
        (secs.length ? secs.map(function (x) { return '<label class="check"><input type="checkbox" data-sec="' + esc(x.id) + '"' + (sw.hide.indexOf(x.id) < 0 ? ' checked' : '') + '> ' + esc(x.title) + '</label>'; }).join('') : '<p class="muted">enzolhr.com didn’t answer, so the sections can’t be listed just now.</p>') +
        buttons('switches') + '</form>';
      // price board
      var bv = val('board'), board = bv && bv.items.length ? bv.items : (home.board || []);
      html += '<form class="card" data-key="board"><h3>Price board</h3>' + state('board') +
        '<p class="muted small">The qualities, stock and rupees per metre on the home page, up to 6. Tick “Beside the banner” on up to 4 to show them in the box on the banner photo. Their names also fill the quick-enquiry list.</p>' +
        (!bv && (home.banner_rows || []).length ? '<p class="note grey small">Beside the banner photo today: ' + home.banner_rows.map(function (x) { return esc(x.name) + ' ' + esc(x.price); }).join(' · ') + '. If you tick none below, those rows stay as they are.</p>' : '') +
        '<div class="board-rows"></div><p><button type="button" class="ghost small" id="board-add">' + icon('plus') + 'Add a quality</button></p>' + buttons('board') + '</form>';
      // figures under the banner
      var fv = val('facts'), facts = fv && fv.items.length ? fv.items : (home.facts || []);
      html += '<form class="card" data-key="facts"><h3>Figures under the banner</h3>' + state('facts') +
        '<p class="muted small">Up to 4 short figures, like “25,800 m” and what it means. Leave a row empty to drop it.</p>' +
        [0, 1, 2, 3].map(function (i) { var f = facts[i] || {}; return '<div class="row2 fact-row">' + field('Figure', '', f.figure, 'maxlength="20" data-f="figure" placeholder="e.g. 25,800 m"') + field('What it means', '', f.label, 'maxlength="80" data-f="label"') + '</div>'; }).join('') +
        buttons('facts') + '</form>';
      // home photos
      var pv0 = val('photos') || {}, ownPh = home.photos || {};
      var slot = function (k, label) {
        var cur = pv0[k] || {};
        return '<div class="photo-slot" data-slot="' + k + '"><h4>' + label + '</h4>' +
          '<label>Photo<select data-f="id"><option value="">The page’s own photo' + (ownPh[k] && !pv0[k] ? ' (' + esc(ownPh[k].alt).slice(0, 50) + ')' : '') + '</option>' +
          lib.map(function (x) { return '<option value="' + x.id + '"' + (x.id === cur.id ? ' selected' : '') + '>' + esc(x.name) + ' · ' + x.w + '×' + x.h + '</option>'; }).join('') + '</select></label>' +
          '<img class="thumb slot-pic" alt="" style="width:160px;height:auto;margin:4px 0 8px;display:none">' +
          field('Describe the photo', '', cur.alt || '', 'maxlength="160" data-f="alt"', 'A few words for people who can’t see it, and for Google.') + '</div>';
      };
      html += '<form class="card" data-key="photos"><h3>Home photos</h3>' + state('photos') +
        '<p class="muted small">Choose from the photo library below. The banner photo is cropped to fill its space, so keep the subject in the middle.</p>' +
        '<div class="row2">' + slot('hero', 'Banner photo') + slot('board', 'Price board photo') + '</div>' + buttons('photos') + '</form>';
      // section headings
      var hv = val('headings') || {}, ownH = home.headings || {};
      html += '<form class="card" data-key="headings"><h3>Section headings</h3>' + state('headings') +
        '<p class="muted small">Empty a heading to go back to the page’s own.</p>' +
        (home.sections || []).map(function (x) { return field({ qualities: 'Price board', products: 'Products', orders: 'Custom orders', stock: 'Stock film', model: 'Made to your spec', story: 'Our story', contact: 'Contact' }[x.id] || esc(x.id), '', hv[x.id] || ownH[x.id] || '', 'maxlength="100" data-h="' + esc(x.id) + '"'); }).join('') +
        buttons('headings') + '</form>';
      // photo library
      html += '<div class="card flush" id="photo-lib"><div class="card-h"><h3>Photo library</h3></div>' +
        '<form id="lib-up" class="row3" style="padding:0 20px;align-items:end">' +
        '<label>Photo<input type="file" name="file" accept="image/*" required></label>' + field('Name', 'name', '', 'maxlength="60" placeholder="e.g. Navy suiting close-up"') + field('Describe it', 'alt', '', 'maxlength="160"') +
        '<p class="err" role="alert"></p><div><button>Upload</button></div></form>' +
        (lib.length ? '<div class="tbl"><table><tbody>' + lib.map(function (x) {
          return '<tr><td style="width:96px"><img src="' + esc(x.small) + '" alt="" width="88" style="height:auto;border-radius:6px"></td><td><b>' + esc(x.name) + '</b><span class="sub">' + x.w + ' × ' + x.h + ' · ' + esc(x.by) + ' · ' + when(x.at) + '</span></td><td>' +
            (x.used.indexOf('published') >= 0 ? '<span class="tag good">On the site</span>' : x.used.length ? '<span class="tag warn">In a draft</span>' : '') + '</td><td class="nowrap">' +
            (x.used.length ? '' : '<button type="button" class="ghost small" data-delph="' + x.id + '">Remove</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="padding:0 20px 16px">No photos yet. Upload one above, then choose it under Home photos.</p>') + '</div>';
      // page titles and descriptions
      var metas = Object.keys(B).filter(function (k) { return k.indexOf('meta:') === 0 && ((B[k].published && (B[k].published.body.title || B[k].published.body.description)) || B[k].draft); });
      html += '<div class="card flush"><div class="card-h"><h3>Page titles and descriptions</h3><button class="ghost small" id="meta-add">Change a page</button></div>' +
        '<p class="muted small" style="padding:0 20px">What Google shows for a page: its title (about 60 characters) and description (about 155).</p>' +
        (metas.length ? '<div class="tbl"><table><thead><tr><th>Page</th><th>Title and description</th><th></th></tr></thead><tbody>' + metas.map(function (k) {
          var v = val(k);
          return '<tr><td class="nowrap"><a href="#/site-preview?path=' + encodeURIComponent(k.slice(5)) + '" title="Preview this page">' + esc(k.slice(5)) + '</a>' + (B[k].draft ? '<span class="sub">Draft not yet live</span>' : '') + '</td><td>' + esc(v.title || '(page’s own title)') + '<span class="sub">' + esc(v.description || '(page’s own description)') + '</span></td><td class="nowrap"><button class="ghost small" data-meta="' + esc(k.slice(5)) + '">Edit</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="padding:0 20px 16px">No pages changed yet.</p>') + '</div>';
      // history
      html += '<div class="card flush"><div class="card-h"><h3>Published versions</h3></div>' + (hist.length ? '<div class="tbl"><table><thead><tr><th>When</th><th>Part</th><th>Content</th><th></th></tr></thead><tbody>' + hist.map(function (x) {
        var live = B[x.block_key] && B[x.block_key].published && JSON.stringify(B[x.block_key].published.body) === JSON.stringify(x.body);
        var label = x.block_key === 'announcement' ? 'Announcement bar' : x.block_key === 'hero' ? 'Home page banner' : x.block_key === 'menu' ? 'Menu' : x.block_key === 'switches' ? 'Home page sections' : x.block_key === 'board' ? 'Price board' : x.block_key === 'facts' ? 'Figures under the banner' : x.block_key === 'photos' ? 'Home photos' : x.block_key === 'headings' ? 'Section headings' : 'Page ' + x.block_key.slice(5);
        var summary = x.block_key === 'menu' ? (x.body.items.length ? x.body.items.filter(function (i) { return !i.hidden; }).map(function (i) { return i.label; }).join(' · ') + ' · button: ' + (x.body.cta_off ? 'off' : x.body.cta_text) : '(the site’s own menu)')
          : x.block_key === 'switches' ? (x.body.hide.length ? 'Switched off: ' + x.body.hide.join(', ') : '(all shown)')
          : x.block_key === 'board' ? (x.body.items.length ? x.body.items.map(function (i) { return i.name + ' Rs ' + i.price; }).join(' · ') : '(the page’s own board)')
          : x.block_key === 'facts' ? (x.body.items.length ? x.body.items.map(function (f) { return f.figure + ' ' + f.label; }).join(' · ') : '(the page’s own figures)')
          : x.block_key === 'photos' ? (Object.keys(x.body).map(function (k) { return (k === 'hero' ? 'Banner: ' : 'Price board: ') + x.body[k].alt; }).join(' · ') || '(the page’s own photos)')
          : x.block_key === 'headings' ? (Object.keys(x.body).map(function (k) { return x.body[k]; }).join(' · ') || '(the page’s own headings)')
          : Object.keys(x.body).map(function (k) { return x.body[k]; }).filter(Boolean).join(' · ') || '(removed)';
        return '<tr><td class="nowrap">' + when(x.at) + '<span class="sub">' + esc(x.user) + (x.rollback_of ? ' · put back' : '') + '</span></td><td>' + esc(label) + '</td><td class="small">' + esc(summary.slice(0, 160)) + '</td><td class="nowrap">' + (live ? '<span class="tag good">Live</span>' : pub ? '<button class="ghost small" data-rb="' + x.id + '">Put this back</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted" style="padding:0 20px 16px">Nothing published yet.</p>') + '</div>';
      view.innerHTML = html;

      var pv = function () {
        var f = $('form[data-key="announcement"]').elements, t = f.text.value.trim(), l = f.link.value.trim();
        $('[data-pv="announcement"]').innerHTML = t ? '<div style="background:#1E3585;color:#fff;font-size:14px;padding:12px 16px;text-align:center;border-radius:6px">' + esc(t) + (l ? ' <u><b>' + esc(f.link_text.value.trim() || 'Read more') + '</b></u>' : '') + '</div><p class="muted small">Preview</p>' : '';
      };
      $$('form[data-key="announcement"] input').forEach(function (i) { i.oninput = pv; }); pv();
      $$('form[data-key]').forEach(function (f) {
        var actBtn = 'draft';
        $$('button[data-act]', f).forEach(function (b) { b.onclick = function () { actBtn = b.getAttribute('data-act'); }; });
        bind(f, function (v) {
          var key = f.getAttribute('data-key'), body = key === 'hero' ? { kicker: v.kicker, headline: v.headline, lead: v.lead }
            : key === 'menu' ? { items: $$('.menu-row', f).map(function (r) { return { label: $('[data-f=label]', r).value, link: $('[data-f=link]', r).value, hidden: !$('[data-f=show]', r).checked }; }), cta_text: v.cta_text, cta_link: v.cta_link, cta_off: !!v.cta_off }
            : key === 'switches' ? { hide: $$('[data-sec]', f).filter(function (c) { return !c.checked; }).map(function (c) { return c.getAttribute('data-sec'); }) }
            : key === 'board' ? { items: $$('.board-row', f).map(function (r) { var g = function (n) { var el = $('[data-f=' + n + ']', r); return el.type === 'checkbox' ? el.checked : el.value; }; return { kind: g('kind'), name: g('name'), spec: g('spec'), stock: g('stock'), price: g('price'), banner: g('banner'), short: g('short') }; }) }
            : key === 'facts' ? { items: $$('.fact-row', f).map(function (r) { return { figure: $('[data-f=figure]', r).value, label: $('[data-f=label]', r).value }; }) }
            : key === 'photos' ? (function () { var o = {}; $$('.photo-slot', f).forEach(function (sl) { var id = $('[data-f=id]', sl).value; if (id) o[sl.getAttribute('data-slot')] = { id: Number(id), alt: $('[data-f=alt]', sl).value }; }); return o; })()
            : key === 'headings' ? (function () { var o = {}; $$('[data-h]', f).forEach(function (i) { var id = i.getAttribute('data-h'), t = i.value.trim(); if (t && (hv[id] || t !== (ownH[id] || ''))) o[id] = t; }); return o; })()
            : { text: v.text, link: v.link, link_text: v.link_text };
          return api(actBtn === 'publish' ? '/site/publish' : '/site/draft', { method: actBtn === 'publish' ? 'POST' : 'PUT', body: { key: key, body: body } });
        }, function () { toast(actBtn === 'publish' ? 'Published. enzolhr.com shows it within about 15 minutes.' : 'Draft saved. Visitors don’t see it yet. Preview a page to see it in place.', 'ok'); route(); });
      });
      var rowsBox = $('.menu-rows');
      var row = function (i) {
        return '<div class="menu-row row3" style="align-items:end">' + field('Link words', '', i.label, 'maxlength="30" data-f="label"') + field('Where it goes', '', i.link, 'maxlength="200" data-f="link" placeholder="/products/"') +
          '<div class="tools" style="margin-bottom:12px"><label class="check" style="margin:0"><input type="checkbox" data-f="show"' + (i.hidden ? '' : ' checked') + '> Show</label>' +
          '<button type="button" class="ghost small" data-mv="-1" aria-label="Move up">↑</button><button type="button" class="ghost small" data-mv="1" aria-label="Move down">↓</button><button type="button" class="ghost small" data-rm aria-label="Remove">✕</button></div></div>';
      };
      var wireRows = function () {
        $$('.menu-row', rowsBox).forEach(function (r) {
          $$('[data-mv]', r).forEach(function (b) { b.onclick = function () { var d = Number(b.getAttribute('data-mv')), sib = d < 0 ? r.previousElementSibling : r.nextElementSibling; if (sib) rowsBox.insertBefore(d < 0 ? r : sib, d < 0 ? sib : r); }; });
          $('[data-rm]', r).onclick = function () { r.remove(); $('#menu-add').disabled = false; };
        });
        $('#menu-add').disabled = $$('.menu-row', rowsBox).length >= 8;
      };
      rowsBox.innerHTML = mItems.map(row).join(''); wireRows();
      $('#menu-add').onclick = function () { rowsBox.insertAdjacentHTML('beforeend', row({ label: '', link: '', hidden: false })); wireRows(); };
      if ($('#menu-own')) $('#menu-own').onclick = function () {
        ask('Go back to the site’s own menu?', 'The menu and header button go back to what the site had before; enzolhr.com shows it within about 15 minutes. This version stays in the list below.', 'Go back', function () {
          return api('/site/publish', { method: 'POST', body: { key: 'menu', body: { items: [], cta_text: '', cta_link: '', cta_off: false } } });
        }).then(function (v) { if (v) { toast('Done. enzolhr.com shows its own menu within about 15 minutes.', 'ok'); route(); } });
      };
      var boardBox = $('.board-rows');
      var brow = function (i) {
        return '<div class="board-row card" style="padding:12px;margin:0 0 10px;box-shadow:none;border:1px solid var(--line)"><div class="row3">' +
          select('Kind', '', [['greige', 'Greige'], ['finished', 'Finished']], i.kind || 'greige', 'data-f="kind"') + field('Quality name', '', i.name, 'maxlength="60" data-f="name" placeholder="e.g. Cotton greige 102×84"') + field('Rs per metre', '', i.price, 'maxlength="12" data-f="price" inputmode="decimal" placeholder="290 or 425+"') + '</div>' +
          '<div class="row2">' + field('Specification', '', i.spec, 'maxlength="140" data-f="spec"') + field('Stock line', '', i.stock, 'maxlength="40" data-f="stock" placeholder="e.g. 7,800 m in stock"') + '</div>' +
          '<div class="row2" style="align-items:end"><label class="check"><input type="checkbox" data-f="banner"' + (i.banner ? ' checked' : '') + '> Beside the banner</label>' + field('Short line beside the banner', '', i.short, 'maxlength="40" data-f="short" placeholder="e.g. 60s × 60s · 64 in"') + '</div>' +
          '<div class="tools"><button type="button" class="ghost small" data-bmv="-1" aria-label="Move up">↑</button><button type="button" class="ghost small" data-bmv="1" aria-label="Move down">↓</button><button type="button" class="ghost small" data-brm>Remove</button></div></div>';
      };
      var wireBoard = function () {
        $$('.board-row', boardBox).forEach(function (r) {
          $$('[data-bmv]', r).forEach(function (b) { b.onclick = function () { var dd = Number(b.getAttribute('data-bmv')), sib = dd < 0 ? r.previousElementSibling : r.nextElementSibling; if (sib) boardBox.insertBefore(dd < 0 ? r : sib, dd < 0 ? sib : r); }; });
          $('[data-brm]', r).onclick = function () { r.remove(); wireBoard(); };
        });
        $('#board-add').disabled = $$('.board-row', boardBox).length >= 6;
      };
      boardBox.innerHTML = board.map(brow).join(''); wireBoard();
      $('#board-add').onclick = function () { boardBox.insertAdjacentHTML('beforeend', brow({})); wireBoard(); };
      $$('.photo-slot').forEach(function (sl) {
        var sel = $('[data-f=id]', sl), pic = $('.slot-pic', sl);
        var show = function () { var x = lib.filter(function (y) { return String(y.id) === sel.value; })[0]; pic.style.display = x ? 'block' : 'none'; if (x) { pic.src = x.small; var a = $('[data-f=alt]', sl); if (!a.value) a.value = x.alt || ''; } };
        sel.onchange = show; show();
      });
      bind($('#lib-up'), function (v, f) {
        var file = f.elements.file.files[0];
        if (!file) throw new Error('Choose a photo.');
        return shrink(file, 1600, 1600, 0).then(function (big) { return shrink(file, 800, 800, 0).then(function (small) {
          var fd = new FormData(); fd.append('big', big, 'big.webp'); fd.append('small', small, 'small.webp'); fd.append('name', v.name || file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60)); fd.append('alt', v.alt);
          return api('/site/photos', { method: 'POST', form: fd });
        }); });
      }, function () { toast('Photo added to the library. Choose it under Home photos.', 'ok'); route(); });
      $$('[data-delph]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-delph'); ask('Remove this photo?', 'It is not on the site or in a draft. An older version in the list below that used it would show the page’s own photo if put back.', 'Remove', function () { return api('/site/photos/' + id, { method: 'DELETE' }); }).then(function (v) { if (v) route(); }); }; });
      $$('[data-discard]').forEach(function (b) { b.onclick = function () { var key = b.getAttribute('data-discard'); ask('Discard this draft?', 'The live version stays as it is.', 'Discard draft', function () { return api('/site/discard', { method: 'POST', body: { key: key } }); }).then(function (v) { if (v) route(); }); }; });
      $$('[data-rb]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-rb'); ask('Put this version back?', 'It becomes the live version again; enzolhr.com shows it within about 15 minutes. The current version stays in this list.', 'Put back', function () { return api('/site/rollback', { method: 'POST', body: { publish_id: Number(id) } }); }, false).then(function (v) { if (v) { toast('Put back. enzolhr.com shows it within about 15 minutes.', 'ok'); route(); } }); }; });

      var editMeta = function (path) {
        var key = 'meta:' + path, cur = val(key);
        return (cur ? Promise.resolve({ title: cur.title, description: cur.description }) : api('/site/page?path=' + encodeURIComponent(path))).then(function (p) {
          var snippet = function (box) { var t = $('[name=title]', box).value, dsc = $('[name=description]', box).value; $('.snip', box).innerHTML = '<div style="font-size:18px;color:#1a0dab">' + esc(t || '(page’s own title)') + '</div><div style="font-size:13px;color:#006621">enzolhr.com' + esc(path) + '</div><div style="font-size:13px;color:#545454">' + esc(dsc || '(page’s own description)') + '</div>' + '<p class="muted small">' + t.length + ' / 60 title · ' + dsc.length + ' / 155 description</p>'; };
          var m = act('Title and description: ' + esc(path), field('Title', 'title', p.title, 'maxlength="70"') + area('Description', 'description', p.description, 'maxlength="170" rows="3"') + '<div class="snip" style="border:1px solid var(--line);border-radius:8px;padding:12px;margin:8px 0"></div>' +
            '<p class="muted small">' + (pub ? 'Publish makes it live within about 15 minutes. Empty both boxes and publish to go back to the page’s own text.' : 'Your role saves a draft; someone who can publish makes it live.') + '</p>',
            pub ? 'Publish' : 'Save draft', function (v) { return api(pub ? '/site/publish' : '/site/draft', { method: pub ? 'POST' : 'PUT', body: { key: key, body: { title: v.title, description: v.description } } }); });
          var box = $('#modal'); $$('input, textarea', box).forEach(function (i) { i.oninput = function () { snippet(box); }; }); snippet(box);
          return m.then(function (v) { if (v) { toast(pub ? 'Published. enzolhr.com shows it within about 15 minutes.' : 'Draft saved.', 'ok'); route(); } });
        });
      };
      $$('[data-meta]').forEach(function (b) { b.onclick = function () { editMeta(b.getAttribute('data-meta')).catch(fail); }; });
      $('#meta-add').onclick = function () {
        var btn = this; busy(btn, true, 'Loading pages…');
        api('/site/pages').then(function (r) {
          busy(btn, false);
          return act('Choose a page', select('Page', 'path', r.pages.map(function (p) { return [p, p === '/' ? 'Home page' : p]; }), '/'), 'Next').then(function (v) { if (v) return editMeta(v.path); });
        }).catch(function (x) { busy(btn, false); fail(x); });
      };
    });
  };

  /* ================= enzolhr.com FULL-PAGE PREVIEW =================
     The live page from enzolhr.com with saved drafts applied, exactly as Publish would apply them. It is shown in a
     sandbox: no scripts run in it and it cannot reach the admin; its links open the live site in a new tab. */
  pages['site-preview'] = function (arg, qs) {
    var path = qs.get('path') || '/', mode = qs.get('mode') === 'live' ? 'live' : 'draft', w = qs.get('w') === 'phone' ? 'phone' : 'computer';
    var go = function (o) {
      var n = { path: path, mode: mode, w: w }; Object.keys(o).forEach(function (k) { n[k] = o[k]; });
      location.hash = '#/site-preview?path=' + encodeURIComponent(n.path) + (n.mode === 'live' ? '&mode=live' : '') + (n.w === 'phone' ? '&w=phone' : '');
    };
    return api('/site/pages').then(function (r) {
      var pagesList = r.pages.indexOf(path) >= 0 ? r.pages : [path].concat(r.pages);
      var src = BASE.replace(/\/api$/, '') + '/print/site-preview?path=' + encodeURIComponent(path) + '&mode=' + mode;
      view.innerHTML = head('Preview enzolhr.com', 'The page as visitors would see it once your drafts are published. Save a draft first; nothing here changes the live site.',
          '<a class="btn ghost small" href="#/website">Back to content</a>') +
        '<form class="card" id="pv-f"><div class="row3">' +
        select('Page', 'path', pagesList.map(function (x) { return [x, x === '/' ? 'Home page' : x]; }), path) +
        select('Show', 'mode', [['draft', 'With saved drafts'], ['live', 'As it is live now']], mode) +
        select('Screen', 'w', [['computer', 'Computer'], ['phone', 'Phone']], w) +
        '</div><p class="muted small">Moving parts and forms don’t run in the preview. Links open the live site in a new tab.</p></form>' +
        '<div class="card flush" style="padding:0;overflow:hidden;background:var(--line)"><div style="margin:0 auto;max-width:' + (w === 'phone' ? '390px' : '100%') + '">' +
        '<iframe id="pv-frame" title="Preview of enzolhr.com' + esc(path) + '" src="' + esc(src) + '" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" loading="eager" style="display:block;width:100%;height:78vh;border:0;background:#fff"></iframe></div></div>';
      $$('#pv-f select').forEach(function (sel) { sel.onchange = function () { var o = {}; o[sel.name] = sel.value; go(o); }; });
    });
  };

  /* ================= SIGN-IN SECURITY (each person, their own account) ================= */
  pages.signin = function () {
    return api('/two-step').then(function (d) {
      var html = head('Sign-in security', 'Two-step sign-in asks for a 6-digit code from an app on your phone after your password, so a stolen password alone cannot open the admin.');
      if (d.on) {
        html += '<div class="card"><h3>Two-step sign-in is on <span class="tag good">On since ' + when(d.since) + '</span></h3><p class="muted">You have ' + d.backup_left + ' unused backup code' + (d.backup_left === 1 ? '' : 's') + '. Each backup code works once, for when your phone is not with you.</p>' +
          '<div class="tools"><button class="ghost" id="ts-new">Make new backup codes</button><button class="ghost" id="ts-off">Turn off</button></div></div>';
      } else {
        html += '<div class="card"><h3>Two-step sign-in is off</h3><p class="muted">You need an authenticator app, such as Google Authenticator or Microsoft Authenticator. Setting up takes about a minute, and you can turn it off again here.</p><div class="tools"><button id="ts-start">Set up</button></div><div id="ts-setup"></div></div>';
      }
      view.innerHTML = html;
      var showCodes = function (codes) {
        return act('Save your backup codes', '<p class="muted">Each code works once, if your phone is lost or not with you. Write them down or save them somewhere safe now: they are not shown again.</p><pre class="codes" style="font-size:16px;line-height:1.8">' + codes.map(esc).join('\n') + '</pre>', 'I have saved them', null, 'blue', 'Close');
      };
      var askCode = function (title, text, okLabel, path, danger) {
        return act(title, '<p class="muted">' + text + '</p>' + field('Code from your app, or a backup code', 'code', '', 'required inputmode="numeric" autocomplete="one-time-code" maxlength="12"'), okLabel, function (v) { return api(path, { method: 'POST', body: { code: v.code } }).then(function (r) { askCode.r = r; }); }, danger ? 'danger' : 'blue');
      };
      if ($('#ts-start')) $('#ts-start').onclick = function () {
        var b = this; busy(b, true, 'Starting…');
        api('/two-step/start', { method: 'POST' }).then(function (s) {
          busy(b, false); b.hidden = true;
          $('#ts-setup').innerHTML = '<ol class="steps" style="padding-left:20px;line-height:1.7"><li>On your phone, <a href="' + esc(s.url) + '">open this in your authenticator app</a>. On a computer, add an account in the app by hand with this key: <code style="user-select:all;word-break:break-all">' + esc(s.secret.replace(/(.{4})/g, '$1 ').trim()) + '</code> (time-based).</li><li>Type the 6-digit code the app shows for ENZO.</li></ol>' +
            '<form class="tools" id="ts-confirm"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="6-digit code" style="max-width:160px"><button>Turn on</button><p class="err" role="alert"></p></form>';
          bind($('#ts-confirm'), function (v) { return api('/two-step/confirm', { method: 'POST', body: { code: v.code } }); }, function (r) { showCodes(r.backup_codes).then(function () { toast('Two-step sign-in is on. You will be asked for a code at your next sign-in.', 'ok'); route(); }); });
        }).catch(function (x) { busy(b, false); fail(x); });
      };
      if ($('#ts-new')) $('#ts-new').onclick = function () { askCode('Make new backup codes', 'Your old backup codes stop working.', 'Make new codes', '/two-step/backup').then(function (v) { if (v && askCode.r) showCodes(askCode.r.backup_codes).then(route); }); };
      if ($('#ts-off')) $('#ts-off').onclick = function () { askCode('Turn off two-step sign-in', 'Your password alone will open the admin again, and your backup codes stop working.', 'Turn off', '/two-step/off', true).then(function (v) { if (v) { toast('Two-step sign-in is off.', 'ok'); route(); } }); };
    });
  };

  /* ================= NOTIFICATIONS ================= */
  var NIC = { order: 'bag', payment: 'card', payment_failed: 'alert', refund: 'card', cancelled: 'x', low_stock: 'box', out_of_stock: 'alert', stock_unusual: 'alert', enquiry: 'chat' };
  pages.notifications = function () {
    return api('/notifications').then(function (list) {
      view.innerHTML = head('Notifications', 'New orders, payments, stock alerts and unusual stock changes. Open one to go straight to it.', list.some(function (n) { return !n.read; }) ? '<button type="button" class="ghost small" id="readall">Mark all as read</button>' : '') +
        '<div class="card flush">' + (list.length ? list.map(function (n) { return '<a class="notif' + (n.read ? '' : ' unread') + '" href="' + esc(n.link || '#/notifications') + '" data-n="' + n.id + '"><span class="ic">' + icon(NIC[n.kind] || 'bell') + '</span><span><b>' + esc(n.title) + '</b><p>' + esc(n.body) + '</p></span><span class="when">' + ago(n.at) + '</span></a>'; }).join('') : empty('You are all caught up', 'Notifications appear here as things happen.', 'bell')) + '</div>' +
        (window.Notification && Notification.permission === 'default' ? '<p class="muted small" style="margin-top:12px"><button type="button" class="ghost small" id="desk">Also show alerts on this computer</button> Pops up a message for new orders while the admin is open.</p>' : '');
      $$('[data-n]').forEach(function (a) { a.onclick = function () { api('/notifications/read', { method: 'POST', body: { id: Number(a.getAttribute('data-n')) } }).then(pulse).catch(function () {}); }; });
      var r = $('#readall'); if (r) r.onclick = function () { busy(r, true, 'Marking…'); api('/notifications/read', { method: 'POST', body: { all: true } }).then(function () { toast('All notifications marked as read.', 'ok'); pulse(); route(); }).catch(function (e) { busy(r, false); fail(e); }); };
      var dk = $('#desk'); if (dk) dk.onclick = function () { Notification.requestPermission().then(function (p) { dk.parentNode.remove(); toast(p === 'granted' ? 'Alerts will pop up on this computer.' : 'Alerts stay inside the admin. You can allow them later in the browser settings.', p === 'granted' ? 'ok' : ''); }); };
    });
  };

  /* ================= STAFF ================= */
  pages.users = function () {
    return api('/users').then(function (d) {
      var roles = Object.keys(d.roles).map(function (k) { return [k, d.roles[k]]; });
      view.innerHTML = head('Staff & roles', 'Give each person their own sign-in, so every change is logged with their name. The role decides what they can open.') +
        '<div class="split"><div class="card flush">' + '<div class="tbl"><table><thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody><tr><td><b>Owner</b><span class="sub">Leave username empty to sign in</span></td><td>Super Administrator</td><td><span class="tag blue">Active</span></td><td>—</td><td></td></tr>' + d.users.map(function (u) { return '<tr><td><b>' + esc(u.name) + '</b><span class="sub">' + esc(u.username) + '</span></td><td>' + esc(d.roles[u.role]) + '</td><td>' + (u.active ? '<span class="tag blue">Active</span>' : '<span class="tag plain">Deactivated</span>') + '</td><td class="nowrap">' + when(u.last_login_at) + '</td><td><button type="button" class="ghost small" data-u="' + u.id + '">Edit</button></td></tr>'; }).join('') + '</tbody></table></div></div>' +
        '<form class="card" id="uf" autocomplete="off"><h3>Add a staff member</h3>' + field('Full name', 'name', '', 'required maxlength="80" placeholder="e.g. Ali Raza"') + field('Username', 'username', '', 'required pattern="[a-zA-Z0-9._-]{3,40}" title="3 to 40 letters, numbers, dots or dashes" maxlength="40" autocomplete="off" placeholder="e.g. ali.raza"', 'What they type to sign in. Letters, numbers, dots or dashes.') + select('Role', 'role', roles, 'orders', '', 'See what each role can do below.') + field('Password', 'password', '', 'type="password" required minlength="10" autocomplete="new-password"', 'At least 10 characters. Tell them in person, not in a group chat.') + '<p class="err" role="alert"></p><button>Create account</button></form></div>' +
        '<div class="card"><h3>What each role can do</h3><dl class="kv"><dt>Super Administrator</dt><dd>Everything, including staff accounts.</dd><dt>Store Manager</dt><dd>Everything except staff accounts.</dd><dt>Inventory Manager</dt><dd>Products, stock, thaans, cost prices, analytics.</dd><dt>Cashier</dt><dd>Sells at the till, adds and edits fabrics, changes stock, takes bespoke orders and payments. Opens and closes the shift. Voids and refunds need the owner’s PIN. Does not see the overview, customer list, online orders, notifications or till dashboard, and cannot delete fabrics or manage staff.</dd><dt>Order Manager</dt><dd>Orders, customers, enquiries. Cannot record payments.</dd><dt>Finance Manager</dt><dd>Payments, refunds, expenses, finance, analytics.</dd><dt>Content Manager</dt><dd>Products, photos, homepage, discount codes, enquiries.</dd><dt>Website Administrator</dt><dd>enzolhr.com: visitors without IP addresses, analytics, and the website editor once it is added.</dd><dt>Website Editor</dt><dd>enzolhr.com: drafts in the website editor once it is added. Cannot publish.</dd><dt>Analyst</dt><dd>Analytics, and visitors on both sites without IP addresses.</dd></dl></div>';
      bind($('#uf'), function (v) { return api('/users', { method: 'POST', body: v }); }, function () { toast('Account created. They can sign in now.', 'ok'); route(); });
      $$('[data-u]').forEach(function (b) {
        var u = d.users.filter(function (x) { return String(x.id) === b.getAttribute('data-u'); })[0];
        b.onclick = function () { act('Edit ' + esc(u.name), field('Name', 'name', u.name, 'required maxlength="80"') + select('Role', 'role', roles, u.role) + '<label class="check"><input type="checkbox" name="active"' + (u.active ? ' checked' : '') + '> Can sign in</label>' + field('New password', 'password', '', 'type="password" minlength="10" autocomplete="new-password" placeholder="Leave empty to keep the current one"') + '<p class="muted small">Changing the role or password, or turning off sign-in, signs them out everywhere.</p>', 'Save changes', function (v) { if (!v.password) delete v.password; return api('/users/' + u.id, { method: 'PUT', body: v }).then(function () { toast(u.name + '’s account saved.', 'ok'); route(); }); }); };
      });
    });
  };

  /* ================= AUDIT ================= */
  pages.audit = function (arg, qs) {
    var q = qs.get('q') || '', ent = qs.get('entity') || '';
    var p = 'q=' + encodeURIComponent(q) + '&entity=' + ent;
    return api('/audit?' + p).then(function (rows) {
      var link = function (r) { return r.entity === 'order' ? '#/orders/' + r.entity_id : r.entity === 'product' && /^\d+$/.test(r.entity_id) ? '#/products/' + r.entity_id : r.entity === 'customer' ? '#/customers/' + r.entity_id : ''; };
      view.innerHTML = head('Audit log', 'Who changed what and when. Entries cannot be edited or removed.', dl(BASE + '/audit?' + p + '&format=csv', 'Export CSV')) +
        '<nav class="tabs">' + [['', 'All'], ['order', 'Orders'], ['product', 'Products'], ['thaan', 'Thaans'], ['customer', 'Customers'], ['expense', 'Expenses'], ['discount', 'Discounts'], ['settings', 'Settings'], ['user', 'Sign-ins & staff']].map(function (t) { return '<a href="#/audit?entity=' + t[0] + '"' + (t[0] === ent ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<form class="tools" id="af"><input class="search" name="q" value="' + esc(q) + '" placeholder="Action, detail or person" aria-label="Search the audit log"><button class="ghost">Search</button>' + (q ? '<a class="small" href="#/audit?entity=' + ent + '">Clear search</a>' : '') + '</form>' +
        '<div class="card flush">' + (rows.length ? '<div class="tbl"><table><thead><tr><th>When</th><th>Person</th><th>Action</th><th>Detail</th></tr></thead><tbody>' + rows.map(function (r) { var l = link(r); return '<tr' + (l ? ' class="click" data-go="' + l + '"' : '') + '><td class="nowrap">' + when(r.at) + '</td><td>' + esc(r.user) + '</td><td><b>' + esc(r.action) + '</b></td><td class="small">' + esc(r.detail) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty(q || ent ? 'Nothing matches' : 'Nothing logged yet', q || ent ? 'Try another search or tab.' : 'Every change made in the admin is listed here.', 'list')) + '</div>';
      $('#af').onsubmit = function (e) { e.preventDefault(); location.hash = '#/audit?entity=' + ent + '&q=' + encodeURIComponent(e.target.q.value); };
    });
  };

  /* ================= DISCOUNTS ================= */
  pages.discounts = function () {
    return api('/discounts').then(function (list) {
      view.innerHTML = head('Discount codes', 'Customers enter a code on the reserve page. The discount is checked and shown before they send the order.') + '<div class="split"><div class="card flush">' +
        (list.length ? '<div class="tbl"><table><thead><tr><th>Code</th><th>Discount</th><th>Rules</th><th class="num">Used</th><th></th></tr></thead><tbody>' + list.map(function (d) {
          return '<tr><td><b>' + esc(d.code) + '</b><span class="sub">' + (d.active ? 'Working' : 'Switched off') + '</span></td><td>' + (d.kind === 'percent' ? d.value + '%' : money(d.value)) + '</td><td class="muted small">' + ([d.min_total ? 'Orders over ' + money(d.min_total) : '', d.starts_at ? 'From ' + d.starts_at.slice(0, 10) : '', d.ends_at ? 'Until ' + d.ends_at.slice(0, 10) : '', d.max_uses ? 'Up to ' + d.max_uses + ' uses' : ''].filter(Boolean).join('<br>') || 'No limits') + '</td><td class="num">' + d.used + '</td><td class="nowrap"><button type="button" class="small ' + (d.active ? 'ghost' : 'blue') + '" data-tog="' + esc(d.code) + '" data-on="' + d.active + '">' + (d.active ? 'Switch off' : 'Switch on') + '</button> ' + (d.used ? '' : '<button type="button" class="small danger" data-del="' + esc(d.code) + '">Delete</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty('No codes yet', 'Create one with the form here, e.g. EID10 for 10% off.', 'percent')) + '</div>' +
        '<form class="card" id="df"><h3>New code</h3>' + field('Code', 'code', '', 'required minlength="3" maxlength="30" placeholder="e.g. EID10" autocapitalize="characters"', 'What customers type. Letters and numbers.') + '<div class="row2">' + select('Discount type', 'kind', [['percent', 'Percent off'], ['fixed', 'Rupees off']], 'percent') + field('<span id="dv-l">Percent off</span>', 'value', '', 'type="number" min="1" max="100" required placeholder="e.g. 10"') + field('Minimum order, PKR', 'min_total', '', 'type="number" min="0" placeholder="No minimum"') + field('Uses allowed in total', 'max_uses', '', 'type="number" min="1" placeholder="No limit"') + field('First day', 'starts_at', '', 'type="date"', 'Empty: works from today.') + field('Stops working on', 'ends_at', '', 'type="date"', 'Empty: no end date.') + '</div><p class="err" role="alert"></p><button>Create code</button></form></div>';
      var df = $('#df'); df.kind.onchange = function () { var pc = df.kind.value === 'percent'; $('#dv-l').textContent = pc ? 'Percent off' : 'Rupees off'; df.value.max = pc ? '100' : ''; df.value.placeholder = pc ? 'e.g. 10' : 'e.g. 500'; };
      bind(df, function (v) { v.code = v.code.toUpperCase(); return api('/discounts', { method: 'POST', body: v }); }, function () { toast('Code created. Customers can use it now.', 'ok'); route(); });
      $$('[data-tog]').forEach(function (b) { b.onclick = function () { var on = b.getAttribute('data-on') !== '1'; busy(b, true, on ? 'Switching on…' : 'Switching off…'); api('/discounts/' + b.getAttribute('data-tog'), { method: 'PUT', body: { active: on } }).then(function () { toast(b.getAttribute('data-tog') + (on ? ' is working again.' : ' is switched off.'), 'ok'); route(); }).catch(function (e) { busy(b, false); fail(e); }); }; });
      $$('[data-del]').forEach(function (b) { b.onclick = function () { var c = b.getAttribute('data-del'); ask('Delete ' + esc(c) + '?', 'It has never been used, so nothing else changes. Customers can no longer enter it.', 'Delete code', function () { return api('/discounts/' + c, { method: 'DELETE' }).then(function () { toast(c + ' deleted.', 'ok'); route(); }); }); }; });
    });
  };

  /* ================= ENQUIRIES ================= */
  pages.enquiries = function () {
    return api('/enquiries').then(function (list) {
      view.innerHTML = head('Enquiries', 'Messages from the shop’s contact page. Reply on WhatsApp, then mark them replied.') + (list.length ? list.map(function (q) {
        return '<div class="card"><div class="card-h"><h3>' + esc(q.name) + '</h3><span class="tag' + (q.status === 'new' ? ' blue' : '') + '">' + { new: 'New', replied: 'Replied', closed: 'Closed' }[q.status] + '</span><span class="muted small">' + when(q.created_at) + '</span></div>' + '<p class="muted">' + esc(q.phone) + (q.product ? ' · about ' + esc(q.product) : '') + '</p><p style="white-space:pre-wrap">' + esc(q.message) + '</p><div class="actions"><a class="btn small' + (q.status === 'new' ? ' blue' : ' ghost') + '" href="' + wa(q.phone) + '?text=' + encodeURIComponent('Hi ' + q.name + ', thank you for your message to ENZO Textiles.') + '" target="_blank" rel="noopener">Reply on WhatsApp</a>' + ['new', 'replied', 'closed'].filter(function (s) { return s !== q.status; }).map(function (s) { return '<button type="button" class="small ghost" data-q="' + q.id + '" data-s="' + s + '">' + { new: 'Mark as new', replied: 'Mark as replied', closed: 'Close' }[s] + '</button>'; }).join('') + '</div></div>';
      }).join('') : '<div class="card">' + empty('No enquiries yet', 'Messages sent from the shop’s contact page appear here.', 'chat') + '</div>');
      $$('[data-q]').forEach(function (b) { b.onclick = function () { busy(b, true, 'Saving…'); api('/enquiries/' + b.getAttribute('data-q'), { method: 'PUT', body: { status: b.getAttribute('data-s') } }).then(function () { toast({ new: 'Marked as new.', replied: 'Marked as replied.', closed: 'Enquiry closed.' }[b.getAttribute('data-s')], 'ok'); route(); pulse(); }).catch(function (e) { busy(b, false); fail(e); }); }; });
    });
  };

  /* ================= CONTENT ================= */
  pages.content = function () {
    return api('/settings').then(function (S) {
      var cols = S.collections || {}, hero = S.hero || {};
      var specs = S.specs || {}, SF = S._spec_fields || [], arts = S._articles || [];
      view.innerHTML = head('Homepage & content', 'Words and photos on the shop. Changes reach the shop within the hour, or straight away with Publish now.') +
        '<form class="card" id="slf"></form>' +
        '<form class="card" id="anf"><h3>Announcement bar</h3><p class="muted small">One message per line. They take turns in the strip at the top of every page.</p><textarea name="announcements" maxlength="800" aria-label="Announcements" placeholder="e.g. Free delivery in Lahore on orders over PKR 10,000">' + esc((S.announcements || []).join('\n')) + '</textarea><p class="err" role="alert"></p><p><button>Save announcements</button></p></form>' +
        '<form class="card" id="colf"><h3>Category pages</h3>' + (Object.keys(cols).length ? Object.keys(cols).map(function (k, i) { return '<fieldset><p class="eyebrow">' + esc(k) + '</p><input type="hidden" name="k' + i + '" value="' + esc(k) + '">' + field('Page title', 't' + i, cols[k].title, 'maxlength="80"') + area('Introduction', 'i' + i, cols[k].intro, 'maxlength="400" rows="3"', 'One or two sentences above the fabrics.') + '</fieldset>'; }).join('') + '<p class="err" role="alert"></p><button>Save category pages</button>' : '<p class="muted">Category pages appear here once fabrics have a quality set.</p>') + '</form>' +
        '<form class="card" id="specf"><h3>Fabric specs</h3><p class="muted small">One set per article, shown on every colour of it. Fill only what you have checked; empty boxes are not shown on the shop. A new article appears here once its first product is saved.</p>' + (arts.length ? arts.map(function (a, i) { var sp = specs[a] || {}; return '<fieldset><p class="eyebrow">' + esc(a) + '</p><input type="hidden" name="sa' + i + '" value="' + esc(a) + '">' + SF.map(function (f) { return field(esc(f[1]), 's' + i + '_' + f[0], sp[f[0]], 'maxlength="160" placeholder="' + esc('e.g. ' + f[2]) + '"'); }).join('') + '</fieldset>'; }).join('') + '<p class="err" role="alert"></p><button>Save fabric specs</button>' : '<p class="muted">Add a product first.</p>') + '</form>';
      var save = function (data) { return api('/settings', { method: 'PUT', body: data }); }, ok = function (what) { return function () { toast(what + ' saved. The shop updates within the hour.', 'ok'); }; };
      slidesEditor(S, save);
      bind($('#anf'), function (v) { return save({ announcements: v.announcements.split('\n') }); }, ok('Announcements'));
      if ($('#specf') && arts.length) bind($('#specf'), function (v) { var out = {}; arts.forEach(function (a, i) { var o = {}; SF.forEach(function (f) { o[f[0]] = v['s' + i + '_' + f[0]] || ''; }); out[v['sa' + i]] = o; }); return save({ specs: out }); }, ok('Fabric specs'));
      bind($('#colf'), function (v) { var out = {}; Object.keys(cols).forEach(function (k, i) { out[v['k' + i]] = { title: v['t' + i], intro: v['i' + i] }; }); return save({ collections: out }); }, ok('Category pages'));
    });
  };

  /* Home page slides: the carousel at the top of the shop. Words, button, colour, order, on or off, and a photo for
     computers (7:5, beside the words) and one for phones (4:3, above the words). A slide shows once it has a photo. */
  function slidesEditor(S, save) {
    var box = $('#slf'), SL = (S._slides || []).map(function (x) { return Object.assign({}, x); }), opts = S._slide_opts || { tones: ['navy', 'ivory', 'charcoal'] };
    var TONE = { navy: 'Navy, white words', ivory: 'Ivory, dark words', charcoal: 'Charcoal, white words' };
    var pic = function (s, m) { return m ? s.image_m || '' : s.image || (s.builtin ? '/img/carousel/' + s.builtin + '-840.webp' : ''); };
    var tag = function (s, m) { return (s.id === 'hero' ? 'hero' : 'slide-' + s.id) + (m ? '-m' : ''); };
    function read() {
      $$('fieldset[data-i]', box).forEach(function (fs) {
        var s = SL[Number(fs.getAttribute('data-i'))], g = function (n) { var e = $('[name="' + n + '"]', fs); return e ? (e.type === 'checkbox' ? e.checked : e.value) : undefined; };
        s.on = g('on'); s.tone = g('tone'); s.kicker = g('kicker'); s.headline = g('headline'); s.text = g('text'); s.button = g('button'); s.alt = g('alt');
        s.link = g('goes') === 'whatsapp' ? 'whatsapp' : g('link'); if (s.link === 'whatsapp') s.wa_text = g('wa_text');
      });
    }
    function draw() {
      box.innerHTML = '<h3>Home page slides</h3><p class="muted small">The slides at the top of the shop’s home page, in this order. A slide shows once it is switched on and has a photo. Words save with the button at the bottom; a photo replaces the old one as soon as it uploads.</p>' +
        SL.map(function (s, i) {
          var shown = s.on && pic(s, 0), wa = s.link === 'whatsapp';
          return '<fieldset data-i="' + i + '"><div class="card-h"><p class="eyebrow">Slide ' + (i + 1) + (s._new ? ' · new' : '') + '</p><span class="tag' + (shown ? ' good' : ' plain') + '">' + (shown ? 'Shown' : !s.on ? 'Switched off' : 'Needs a photo') + '</span>' +
            '<span class="actions"><button type="button" class="ghost small" data-up="' + i + '"' + (i ? '' : ' disabled') + ' aria-label="Move slide ' + (i + 1) + ' up">Up</button><button type="button" class="ghost small" data-down="' + i + '"' + (i < SL.length - 1 ? '' : ' disabled') + ' aria-label="Move slide ' + (i + 1) + ' down">Down</button><button type="button" class="ghost small danger" data-rm="' + i + '">Remove</button></span></div>' +
            '<label class="check"><input type="checkbox" name="on"' + (s.on ? ' checked' : '') + '> Show this slide on the shop</label>' +
            '<div class="row2">' + field('Small line above the headline', 'kicker', s.kicker, 'maxlength="60" placeholder="e.g. Restocked & ready to ship"') + field('Headline', 'headline', s.headline, 'required maxlength="80"') + '</div>' +
            area('Words under the headline', 'text', s.text, 'maxlength="240" rows="2"') +
            '<div class="row2">' + field('Button text', 'button', s.button, 'maxlength="30" placeholder="Leave empty for no button"') + select('Button goes to', 'goes', [['page', 'A page on the shop'], ['whatsapp', 'WhatsApp chat with you']], wa ? 'whatsapp' : 'page') +
            (wa ? field('WhatsApp message they start with', 'wa_text', s.wa_text, 'maxlength="200"') : field('Shop page', 'link', s.link, 'maxlength="80" pattern="/[A-Za-z0-9/._-]*" title="A shop page, starting with /" placeholder="e.g. /collections/all/"', 'Starts with /, for example /collections/ayrish/.')) +
            select('Background', 'tone', (opts.tones || []).map(function (t) { return [t, TONE[t] || t]; }), s.tone) + '</div>' +
            field('Photo description', 'alt', s.alt, 'required maxlength="140" placeholder="e.g. Black and navy fabric on a shop counter"', 'Read aloud to blind visitors and shown if the photo fails to load.') +
            '<div class="grid2"><div><p class="muted small">Computer photo, landscape 7:5</p>' + (pic(s, 0) ? '<img class="hero-prev" src="' + esc(pic(s, 0)) + '" alt="">' : '<p class="muted">No photo yet.</p>') + (s._new ? '<p class="muted small">Save the slides first, then add photos.</p>' : '<label class="btn ghost small upload">' + (s.image ? 'Replace' : 'Upload') + '<input type="file" accept="image/*" data-slide="' + i + '" data-m="0"></label>') + '</div>' +
            '<div><p class="muted small">Phone photo, 4:3 (optional; else the computer photo is used)</p>' + (pic(s, 1) ? '<img class="hero-prev" src="' + esc(pic(s, 1)) + '" alt="">' : '<p class="muted">Uses the computer photo.</p>') + (s._new ? '' : '<label class="btn ghost small upload">' + (s.image_m ? 'Replace' : 'Upload') + '<input type="file" accept="image/*" data-slide="' + i + '" data-m="1"></label>' + (s.image_m ? ' <button type="button" class="ghost small" data-rmpic="' + i + '">Remove phone photo</button>' : '')) + '</div></div></fieldset>';
        }).join('') +
        '<p class="err" role="alert"></p><div class="actions">' + (SL.length < 8 ? '<button type="button" class="ghost" id="sladd">Add a slide</button>' : '') + '<button>Save slides</button></div>';
      $$('[data-up]', box).forEach(function (b) { b.onclick = function () { read(); var i = Number(b.getAttribute('data-up')); SL.splice(i - 1, 0, SL.splice(i, 1)[0]); draw(); }; });
      $$('[data-down]', box).forEach(function (b) { b.onclick = function () { read(); var i = Number(b.getAttribute('data-down')); SL.splice(i + 1, 0, SL.splice(i, 1)[0]); draw(); }; });
      $$('[data-rm]', box).forEach(function (b) { b.onclick = function () { read(); var i = Number(b.getAttribute('data-rm')); ask('Remove slide ' + (i + 1) + '?', 'It leaves the shop when you save the slides. Its photos are deleted then.', 'Remove slide', function () { SL.splice(i, 1); draw(); return Promise.resolve(); }); }; });
      $$('select[name="goes"]', box).forEach(function (sel) { sel.onchange = function () { read(); var s = SL[Number(sel.closest('fieldset').getAttribute('data-i'))]; s.link = sel.value === 'whatsapp' ? 'whatsapp' : '/collections/all/'; if (s.link === 'whatsapp' && !s.wa_text) s.wa_text = 'Hi ENZO, I have a question about your fabric.'; draw(); }; });
      var add = $('#sladd', box); if (add) add.onclick = function () { read(); SL.push({ id: 's' + Date.now().toString(36).slice(-8), on: true, tone: 'navy', kicker: '', headline: '', text: '', button: 'Shop now', link: '/collections/all/', alt: '', _new: true }); draw(); };
      $$('[data-rmpic]', box).forEach(function (b) { b.onclick = function () { var s = SL[Number(b.getAttribute('data-rmpic'))]; busy(b, true, 'Removing…'); api('/banner/' + tag(s, 1), { method: 'DELETE' }).then(function () { toast('Phone photo removed. The computer photo is used on phones.', 'ok'); route(); }).catch(function (e) { busy(b, false); fail(e); }); }; });
      $$('[data-slide]', box).forEach(function (inp) {
        inp.onchange = function () {
          var file = inp.files[0], s = SL[Number(inp.getAttribute('data-slide'))], m = inp.getAttribute('data-m') === '1'; if (!file) return;
          inp.parentNode.classList.add('busy'); toast('Uploading the photo…');
          // the same shapes as the shop's photo boxes, cropped from the centre and turned upright
          (m ? shrink(file, 1200, 900, 4 / 3) : shrink(file, 1400, 1000, 7 / 5)).then(function (b) { return (m ? shrink(file, 600, 450, 4 / 3) : shrink(file, 840, 600, 7 / 5)).then(function (sm) { var fd = new FormData(); fd.append('big', b, 'big.webp'); fd.append('small', sm, 'small.webp'); return api('/banner/' + tag(s, m), { method: 'POST', form: fd }); }); })
            .then(function () { toast('Photo saved. The shop shows it within the hour.', 'ok'); route(); }).catch(function (e) { inp.parentNode.classList.remove('busy'); fail(e); });
        };
      });
    }
    draw();
    bind(box, function () { read(); return save({ slides: SL.map(function (s) { var o = Object.assign({}, s); delete o.image; delete o.image_m; delete o._new; return o; }) }); }, function () { toast('Slides saved. The shop updates within the hour.', 'ok'); route(); });
  }

  /* ================= TILL (point of sale) =================
     Sells from the same stock as the website. Stock refreshes every 10 seconds and after each sale. Each sale has its own
     one-time number, so sending it twice (a double tap, a dropped connection) is answered with the first sale. A sale that
     cannot reach the server is kept on this device and sent when the connection is back; the server checks stock again. */
  var POSQ = 'enzo-till-queue', CACHE = 'enzo-till-cache', posTimer = 0, tillRefresh = null;
  // each kept sale: { sale, state: 'waiting' | 'refused', error, at }. Older entries (a bare sale) are read as waiting.
  var posQueue = function (v) { try { if (v) localStorage.setItem(POSQ, JSON.stringify(v)); return JSON.parse(localStorage.getItem(POSQ) || '[]').map(function (x) { return x && x.sale ? x : { sale: x, state: 'waiting', at: Date.now() }; }); } catch (e) { return []; } };
  var uuid4 = function () { if (crypto.randomUUID) return crypto.randomUUID(); var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join(''); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20); };
  var parseM = function (v) { var s = String(v == null ? '' : v).trim(); if (s.charAt(0) === '.') s = '0' + s; if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return NaN; return Math.round(Number(s) * 100) / 100; };
  var mtr = function (m) { return (Math.round(m * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' m'; };
  // the price of any length, worked in whole centimetres the same way as the server
  var priceOf = function (s, m) { return s.price_per_m ? Math.round(s.price_per_m * Math.round(m * 100) / 100) : Math.round(s.price_pkr * Math.round(m * 100) / Math.round(s.length_m * 100)); };
  /* Send kept sales one at a time, oldest first. The server checks stock again and answers a sale it already has
     with the first copy, so nothing is taken twice. A sale the server refuses (stock gone, shift closed) stays on this
     device as needing attention, with the reason, until someone tries it again or removes it. */
  var sending = false;
  function sendQueued() {
    if (sending || !navigator.onLine) return Promise.resolve();
    var q = posQueue().filter(function (x) { return x.state === 'waiting'; }); if (!q.length) return Promise.resolve();
    sending = true;
    var same = function (a) { return function (x) { return x.sale.order_uuid === a.sale.order_uuid; }; };
    return q.reduce(function (p, item) {
      return p.then(function (stop) {
        if (stop) return true;
        return api('/pos/sale', { method: 'POST', body: item.sale }).then(function (r) {
          posQueue(posQueue().filter(function (x) { return !same(item)(x); })); toast('A sale kept on this device is saved as ' + r.ref + '.', 'ok'); return false;
        }, function (e) {
          if (e.offline || e.busy || e.message === 'Sign in again.') return true;
          posQueue(posQueue().map(function (x) { if (same(item)(x)) { x.state = 'refused'; x.error = e.message; } return x; }));
          toast('A sale kept on this device could not be saved: ' + e.message, 'err'); return false;
        });
      });
    }, Promise.resolve(false)).then(function () { sending = false; if (tillRefresh) tillRefresh(); }, function () { sending = false; });
  }
  window.addEventListener('online', function () { sendQueued(); if (tillRefresh) tillRefresh(); });
  setInterval(function () { if (posQueue().some(function (x) { return x.state === 'waiting'; })) sendQueued(); }, 20000);
  function printOut(html) {
    var w = window.open('', '_blank', 'width=380,height=600'); if (!w) return toast('Allow pop-ups for this page to print.');
    // 80 mm thermal paper; the page is printed from here, so it needs no script of its own
    w.document.write('<!doctype html><title>Print</title><style>body{font:13px/1.35 ui-monospace,Menlo,Consolas,monospace;width:72mm;margin:0 auto;padding:6px}h1{font-size:15px;text-align:center;margin:4px 0}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}.r{text-align:right}.big{font-size:20px;font-weight:700}hr{border:0;border-top:1px dashed #000}p{margin:4px 0}@page{size:80mm auto;margin:2mm}</style>' + html);
    w.document.close(); w.focus();
    setTimeout(function () { w.print(); }, 300);
  }
  function receiptHtml(r) {
    return '<h1>ENZO Textiles</h1><p style="text-align:center">shop.enzolhr.com · Lahore</p><hr><p>' + esc(r.ref) + '<br>' + esc(when(r.at)) + '<br>' + esc(r.name) + (r.phone ? ' · ' + esc(r.phone) : '') + '</p><hr><table>' +
      r.lines.map(function (l) { return '<tr><td>' + esc(l.title) + '<br>' + mtr(l.qty) + '</td><td class="r">' + money(l.line_total) + '</td></tr>'; }).join('') +
      '</table><hr><table><tr><td class="big">Total</td><td class="r big">' + money(r.total) + '</td></tr>' + r.payments.map(function (p) { return '<tr><td>' + esc(p.method) + '</td><td class="r">' + money(p.amount) + '</td></tr>'; }).join('') + '</table><hr><p>Served by ' + esc(r.cashier) + '</p><p style="text-align:center">Thank you</p>';
  }
  function slipHtml(r) {
    return '<h1>Cutting slip</h1><p class="big" style="text-align:center">' + esc(r.ref) + '</p><p>' + esc(when(r.at)) + '<br>Customer: ' + esc(r.name) + '</p><hr><table>' +
      r.lines.map(function (l) { return '<tr><td class="big">' + mtr(l.qty) + '</td><td>' + esc(l.title) + '<br>' + esc(l.code) + '</td></tr>'; }).join('') + '</table><hr>' + (r.note ? '<p>Note: ' + esc(r.note) + '</p>' : '') + '<p>Cut by: ____________</p>';
  }
  function bespokeReceiptHtml(r) {
    return '<h1>ENZO Textiles</h1><p style="text-align:center">Bespoke payment</p><hr><p>' + esc(r.ref) + '<br>' + esc(when(r.at)) + '<br>' + esc(r.name) + (r.phone ? ' · ' + esc(r.phone) : '') + '<br>' + esc(r.fabric) + '</p><hr><table>' +
      r.payments.map(function (p) { return '<tr><td>' + esc(p.method) + '</td><td class="r">' + money(p.amount) + '</td></tr>'; }).join('') + '<tr><td class="big">Paid now</td><td class="r big">' + money(r.paid_now) + '</td></tr></table><hr><table><tr><td>Order total</td><td class="r">' + money(r.total) + '</td></tr><tr><td>Paid so far</td><td class="r">' + money(r.paid_amount) + '</td></tr><tr><td><b>Balance due</b></td><td class="r"><b>' + money(r.due) + '</b></td></tr></table><hr><p>Received by ' + esc(r.cashier) + '</p>';
  }
  function showBespokeReceipt(r) {
    var done = modal('Payment for ' + esc(r.ref) + (r.repeat ? ' (already saved)' : ''), '<p class="big-n">' + money(r.paid_now) + '</p><p class="muted">' + r.payments.map(function (p) { return esc(p.method) + ' ' + money(p.amount); }).join(' · ') + '</p><p>' + (r.due ? money(r.due) + ' still due.' : 'Paid in full.') + '</p><div class="actions"><button type="button" class="ghost" id="pr-bs">Print receipt</button></div>', 'Done', 'blue');
    $('#pr-bs').onclick = function () { printOut(bespokeReceiptHtml(r)); };
    return done;
  }
  function showReceipt(r) {
    var done = modal('Sale ' + esc(r.ref) + (r.repeat ? ' (already saved)' : ''), '<p class="big-n">' + money(r.total) + '</p><ul class="list">' + r.lines.map(function (l) { return '<li><span>' + esc(l.title) + ' · ' + mtr(l.qty) + '</span><b>' + money(l.line_total) + '</b></li>'; }).join('') + '</ul><p class="muted">' + r.payments.map(function (p) { return esc(p.method) + ' ' + money(p.amount); }).join(' · ') + '</p><div class="actions"><button type="button" class="ghost" id="pr-rc">Print receipt</button><button type="button" class="ghost" id="pr-cs">Print cutting slip</button></div>', 'Next sale', 'blue', null, 'Close');
    $('#pr-rc').onclick = function () { printOut(receiptHtml(r)); };
    $('#pr-cs').onclick = function () { printOut(slipHtml(r)); };
    return done;
  }
  pages.pos = function (arg, qs) {
    clearInterval(posTimer);
    var cart = [], D = null, SH = null, find = '', OFF = null, BSR = null;
    // the last stock and shift seen are kept on this device, so the till still works when the connection drops
    function load() {
      return Promise.all([api('/pos/stock'), api('/pos/shift')]).then(function (x) {
        D = x[0]; SH = x[1].shift; OFF = null; try { localStorage.setItem(CACHE, JSON.stringify({ D: D, SH: SH, at: Date.now() })); } catch (e) {}
      }, function (e) {
        if (!e.offline) throw e;
        var c = null; try { c = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (x) {}
        if (!c) throw new Error('No connection, and this device has no saved stock yet. Connect once to load the till.');
        D = c.D; SH = c.SH; OFF = c.at;
      });
    }
    // stock as the till should show it: the server's figure less any sales still kept on this device
    function shadesNow() {
      var held = {}; posQueue().forEach(function (x) { if (x.state === 'waiting') x.sale.lines.forEach(function (l) { held[l.product_id] = (held[l.product_id] || 0) + Math.round(Number(l.metres) * 100); }); });
      return D.shades.map(function (s) {
        var left = Math.max(0, Math.round(s.metres * 100) - (held[s.id] || 0)) / 100;
        return Object.assign({}, s, { metres: left, remnant: false, cuts: s.cuts.map(function (c) { return Object.assign({}, c, { ok: c.m <= left }); }) });
      });
    }
    function draw() {
      if (!D.metre_mode) { view.innerHTML = head('Till', 'Sales at the shop counter.') + '<div class="card">' + empty('Stock is still counted in pieces', 'The till sells by the metre. Count stock in metres first.', 'layers', can('inventory') ? '<a class="btn blue small" href="#/cuts">Metre stock & cuts</a>' : '') + '</div>'; return; }
      var SN = shadesNow(), list = SN.filter(function (s) { return !find || (s.title + ' ' + s.code + ' ' + s.colour).toLowerCase().indexOf(find) > -1; });
      var total = cart.reduce(function (t, l) { return t + l.price; }, 0), Q = posQueue(), waiting = Q.filter(function (x) { return x.state === 'waiting'; }).length, refused = Q.filter(function (x) { return x.state === 'refused'; });
      view.innerHTML = head('Till', 'Type the metres and tap Add. Stock is shared with the website and refreshes every 10 seconds.', '<div class="actions"><a class="btn ghost small" href="#/pos-day">Today’s sales</a></div>') + shiftBar() +
        (OFF ? '<p class="note">No connection. Showing stock saved at ' + esc(new Date(OFF).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' })) + '. Sales are kept on this device and sent when the connection is back; stock is checked again then.</p>' : '') +
        (waiting ? '<p class="note">' + waiting + (waiting === 1 ? ' sale is' : ' sales are') + ' kept on this device and will be sent when the connection is back. Their metres are already taken off the stock shown here.</p>' : '') +
        (refused.length ? '<div class="card"><h3>Kept sales that need you</h3><p class="muted small">The server did not take these. Nothing was charged to stock. Try again once the reason is fixed, or remove the sale and refund the customer if they paid.</p><ul class="list">' + refused.map(function (x) {
          return '<li><span>' + esc(new Date(x.at).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) + ' · ' + x.sale.lines.map(function (l) { var sh = D.shades.filter(function (s) { return s.id === l.product_id; })[0]; return esc(sh ? sh.title : 'Fabric') + ' ' + mtr(Number(l.metres)); }).join(', ') + ' · ' + money(x.sale.payments.reduce(function (t, p) { return t + p.amount; }, 0)) +
            '<span class="sub">' + esc(x.error || '') + '</span></span><span class="actions"><button type="button" class="ghost small" data-qretry="' + esc(x.sale.order_uuid) + '">Try again</button><button type="button" class="ghost small" data-qdrop="' + esc(x.sale.order_uuid) + '">Remove</button></span></li>';
        }).join('') + '</ul></div>' : '') +
        '<div class="grid2 till"><div><input class="search" id="tq" value="' + esc(find) + '" placeholder="Fabric, shade or SKU" aria-label="Find a fabric"><div class="till-grid">' +
        list.map(function (s) {
          var badge = s.metres <= 0 ? '<span class="tag plain">Sold out</span>' : s.remnant ? '<span class="tag warn">Remnant ' + mtr(s.metres) + '</span>' : '<span class="tag good">' + mtr(s.metres) + '</span>';
          return '<div class="card till-s"><div class="card-h"><i class="swatch" style="background:' + esc(s.colour_hex) + '"></i><b>' + esc(s.title) + '</b>' + badge + '</div><p class="muted small">' + esc(s.code) + ' · ' + money(s.per_m) + ' a metre</p><div class="actions">' +
            (s.metres > 0 ? '<form class="till-other" data-other="' + s.id + '"><input name="m" inputmode="decimal" autocomplete="off" placeholder="Metres, e.g. 2.5 or .78" aria-label="Metres of ' + esc(s.title) + '"><button class="blue small">Add</button></form>' : '') + '</div></div>';
        }).join('') + '</div></div>' +
        '<form class="card till-cart" id="sale"><h3>This sale</h3>' + (cart.length ? '<ul class="list">' + cart.map(function (l, i) { return '<li><span>' + esc(l.title) + ' · ' + mtr(l.m) + '</span><b>' + money(l.price) + '</b><button type="button" class="ghost small" data-rm="' + i + '" aria-label="Remove ' + esc(l.title) + '">Remove</button></li>'; }).join('') + '</ul>' : '<p class="muted">Nothing added yet.</p>') +
        '<p class="big-n">' + money(total) + '</p><div class="row2">' + field('Customer name', 'name', '', 'maxlength="80" placeholder="Walk-in customer"') + field('Phone', 'phone', '', 'inputmode="tel" maxlength="20" placeholder="Optional"') + '</div>' +
        '<div class="row3">' + field('Cash, PKR', 'cash', total || '', 'inputmode="numeric"') + field('Card, PKR', 'card', '', 'inputmode="numeric"') + field('Bank transfer, PKR', 'bank', '', 'inputmode="numeric"') + '</div>' +
        field('Note', 'note', '', 'maxlength="300" placeholder="Optional, e.g. for bespoke order"') + '<p class="err" role="alert"></p><button class="blue"' + (cart.length && SH ? '' : ' disabled') + '>Complete sale</button>' + (SH ? '' : '<p class="muted small">Open the shift to take sales.</p>') + '</form>' + bespokeCard() + '</div>';
      $('#tq').oninput = function () { find = this.value.toLowerCase(); var p = this.selectionStart; draw(); var t = $('#tq'); t.focus(); t.setSelectionRange(p, p); };
      $$('[data-cut]').forEach(function (b) { b.onclick = function () { addLine(Number(b.getAttribute('data-cut')), Number(b.getAttribute('data-m'))); }; });
      $$('[data-other]').forEach(function (f) { f.onsubmit = function (e) { e.preventDefault(); var m = parseM(f.elements.m.value); if (!(m > 0)) return toast('Enter metres as a number, e.g. 3.78 or .78.'); addLine(Number(f.getAttribute('data-other')), m); }; });
      $$('[data-rm]').forEach(function (b) { b.onclick = function () { cart.splice(Number(b.getAttribute('data-rm')), 1); draw(); }; });
      var f = $('#sale');
      f.onsubmit = function (e) {
        e.preventDefault();
        var v = formData(f), err = $('.err', f), btn = $('button.blue', f), pays = ['cash', 'card', 'bank'].map(function (k) { return { method: k, amount: Math.round(Number(String(v[k] || '0').replace(/,/g, ''))) }; }).filter(function (p) { return p.amount > 0; });
        var paid = pays.reduce(function (t, p) { return t + p.amount; }, 0);
        if (paid !== total) { err.textContent = 'The payments add up to ' + money(paid) + ', but the sale is ' + money(total) + '.'; return; }
        var sale = { order_uuid: uuid4(), lines: cart.map(function (l) { return { product_id: l.id, metres: l.m }; }), payments: pays, name: v.name, phone: v.phone, note: v.note };
        busy(btn, true, 'Saving…');
        api('/pos/sale', { method: 'POST', body: sale }).then(function (r) { cart = []; return load().then(function () { draw(); showReceipt(r); }); })
          .catch(function (x) {
            busy(btn, false);
            if (x.offline || x.busy) { posQueue(posQueue().concat({ sale: sale, state: 'waiting', at: Date.now() })); cart = []; draw(); toast('No connection. The sale is kept on this device and will be sent when the connection is back. Stock is checked again then.'); return; }
            err.textContent = x.message; load().then(draw);
          });
      };
      bindShift(); bindBespoke();
      $$('[data-qretry]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-qretry'); posQueue(posQueue().map(function (x) { if (x.sale.order_uuid === id) { x.state = 'waiting'; x.error = ''; } return x; })); draw(); sendQueued(); }; });
      $$('[data-qdrop]').forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-qdrop'); ask('Remove this kept sale?', 'It was never saved, so no stock was taken. If the customer paid, give the money back.', 'Remove sale', function () { posQueue(posQueue().filter(function (x) { return x.sale.order_uuid !== id; })); draw(); return Promise.resolve(); }); }; });
    }
    function shiftBar() {
      if (OFF && !SH) return '<div class="card shift-bar"><div><b>The shift was closed when the connection dropped</b><p class="muted small">Sales can be kept on this device only during an open shift. Reconnect to open one.</p></div></div>';
      if (!SH) return '<form class="card shift-bar" id="shopen"><div><b>The shift is closed</b><p class="muted small">Count the cash in the drawer before the first sale.</p></div>' + field('Cash in the drawer, PKR', 'opening_cash', '', 'inputmode="numeric" required placeholder="e.g. 5000"') + '<p class="err" role="alert"></p><button class="blue">Open shift</button></form>';
      return '<div class="card shift-bar"><div><b>Shift open</b><p class="muted small">Since ' + esc(when(SH.opened_at)) + ' by ' + esc(SH.opened_by) + ' · ' + money(SH.opening_cash) + ' at the start</p></div><div><span class="muted small">Cash that should be in the drawer</span><p class="big-n">' + money(SH.expected_now) + '</p></div><button type="button" class="ghost" id="shclose">Close shift</button></div>';
    }
    function bindShift() {
      bind($('#shopen'), function (v) { return api('/pos/shift/open', { method: 'POST', body: v }); }, function () { toast('Shift open. You can take sales.', 'ok'); load().then(draw); });
      var c = $('#shclose'); if (!c) return;
      c.onclick = function () {
        if (OFF) return toast('Closing the shift needs the connection, so the count is checked against every sale.');
        act('Close the shift', '<p class="muted">Count the cash in the drawer. It should hold ' + money(SH.expected_now) + ': ' + money(SH.opening_cash) + ' at the start, plus ' + money(SH.cash_in) + ' cash taken, less ' + money(SH.cash_out) + ' cash paid back.</p>' +
          field('Cash counted, PKR', 'counted_cash', '', 'inputmode="numeric" required') + area('Note', 'note', '', 'maxlength="300" rows="2" placeholder="Needed if the drawer is over or short"'), 'Close shift',
          function (v) { return api('/pos/shift/close', { method: 'POST', body: v }).then(function (r) { var d = r.shift.difference; toast(d ? 'Shift closed, ' + money(Math.abs(d)) + (d > 0 ? ' over.' : ' short. The owner has been told.') : 'Shift closed. The drawer matches.', d ? '' : 'ok'); }); })
          .then(function (v) { if (v) load().then(draw); });
      };
    }
    /* bespoke deposits and balances at the counter: find the order, take the payment, print a receipt */
    function bespokeCard() {
      if (!can('bespoke.pay')) return '';
      if (OFF) return '<div class="card"><h3>Bespoke payment</h3><p class="muted small">Needs the connection, so the balance is right.</p></div>';
      return '<form class="card" id="bspf"><h3>Bespoke payment</h3><p class="muted small">A deposit or balance for a bespoke order. Cash counts in the drawer.</p><div class="till-other"><input name="q" value="' + esc(BSR ? BSR.q : '') + '" placeholder="Order number, name or phone" aria-label="Find a bespoke order"><button class="ghost small">Find</button></div>' +
        (BSR ? (BSR.rows.length ? '<ul class="list">' + BSR.rows.map(function (o) { var due = o.total - o.paid_amount; return '<li><span>' + esc(o.ref) + ' · ' + esc(o.customer.name || '') + '<span class="sub">' + esc(o.customer.phone || '') + ' · ' + o.suits + ' × ' + esc(o.fabric.title || '') + ' · ' + esc(o.status_label || '') + '</span></span><b>' + (due > 0 ? money(due) + ' due' : 'Paid') + '</b>' + (due > 0 ? '<button type="button" class="ghost small" data-bpay="' + esc(o.ref) + '">Take payment</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="muted small">No open bespoke order matches.</p>') : '') + '</form>';
    }
    function bindBespoke() {
      var f = $('#bspf'); if (!f) return;
      f.onsubmit = function (e) { e.preventDefault(); var q = f.elements.q.value.trim(); if (q.length < 2) return toast('Type at least 2 letters or digits.'); api('/bespoke?status=open&q=' + encodeURIComponent(q)).then(function (d) { BSR = { q: q, rows: d.rows }; draw(); }).catch(fail); };
      $$('[data-bpay]').forEach(function (b) {
        b.onclick = function () {
          var o = BSR.rows.filter(function (x) { return x.ref === b.getAttribute('data-bpay'); })[0], due = o.total - o.paid_amount, id = uuid4();
          if (!SH) return toast('Open the shift first.');
          act('Payment for ' + esc(o.ref), '<p class="muted">' + esc(o.customer.name || '') + ' · total ' + money(o.total) + ', paid ' + money(o.paid_amount) + ', <b>' + money(due) + ' due</b>.</p><div class="row3">' + field('Cash, PKR', 'cash', due, 'inputmode="numeric"') + field('Card, PKR', 'card', '', 'inputmode="numeric"') + field('Bank transfer, PKR', 'bank', '', 'inputmode="numeric"') + '</div>', 'Take payment', function (v) {
            var pays = ['cash', 'card', 'bank'].map(function (k) { return { method: k, amount: Math.round(Number(String(v[k] || '0').replace(/,/g, ''))) }; }).filter(function (p) { return p.amount > 0; });
            if (!pays.length) return Promise.reject(new Error('Enter the amount paid.'));
            return api('/pos/bespoke-pay', { method: 'POST', body: { uuid: id, ref: o.ref, payments: pays } }).then(function (r) { BSR = null; setTimeout(function () { load().then(draw).then(function () { showBespokeReceipt(r); }); }, 0); });
          });
        };
      });
    }
    function addLine(id, m) {
      var s = shadesNow().filter(function (x) { return x.id === id; })[0]; if (!s) return;
      var taken = cart.filter(function (l) { return l.id === id; }).reduce(function (t, l) { return t + Math.round(l.m * 100); }, 0);
      if (taken + Math.round(m * 100) > Math.round(s.metres * 100)) return toast('Only ' + mtr(s.metres - taken / 100) + ' of ' + s.title + ' is left.');
      cart.push({ id: id, title: s.title, m: m, price: priceOf(s, m) }); draw();
    }
    tillRefresh = function () { if (location.hash.replace(/\?.*$/, '') !== '#/pos' || !$('#modal').hidden) return; load().then(draw).catch(function () {}); };
    return load().then(function () {
      draw(); sendQueued();
      posTimer = setInterval(function () { if (location.hash.indexOf('#/pos') !== 0 || location.hash.indexOf('#/pos-day') === 0) return clearInterval(posTimer); if (!$('#modal').hidden || document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return; load().then(draw).catch(function () {}); }, 10000);
    });
  };
  pages['pos-day'] = function (arg, qs) {
    clearInterval(posTimer);
    var day = qs.get('day') || '';
    return api('/pos/day' + (day ? '?day=' + encodeURIComponent(day) : '')).then(function (d) {
      view.innerHTML = head('Sales on ' + date(d.day), 'Till and website orders for the day, Pakistan time.', '<div class="actions"><a class="btn ghost small" href="#/pos">Back to the till</a></div>') +
        '<form class="tools" id="dayf"><input type="date" name="day" value="' + esc(d.day) + '" aria-label="Day"><button class="ghost">Show</button></form>' +
        '<div class="kpis">' + kpi('Till sales', money(d.till_total), { hero: 1, sub: n0(d.till_count) + (d.till_count === 1 ? ' sale' : ' sales') }) + (d.bespoke_total ? kpi('Bespoke payments', money(d.bespoke_total), { sub: n0(d.bespoke.length) + ' at the till' }) : '') + Object.keys(d.by_method).map(function (k) { return kpi(esc(k), money(d.by_method[k])); }).join('') + '</div>' +
        '<div class="card flush">' + (d.sales.length ? '<div class="tbl"><table><thead><tr><th>Time</th><th>Sale</th><th>Where</th><th>What</th><th>Paid by</th><th class="num">Total</th><th><span class="sr">Actions</span></th></tr></thead><tbody>' + d.sales.map(function (s) {
          return '<tr><td class="nowrap">' + esc(when(s.created_at)) + '</td><td>' + (s.channel === 'pos' ? '<button type="button" class="ghost small" data-rc="' + esc(s.ref) + '">' + esc(s.ref) + '</button>' : '<a href="#/orders?q=' + encodeURIComponent(s.ref) + '">' + esc(s.ref) + '</a>') + '</td><td>' + (s.channel === 'pos' ? 'Till' : 'Website') + '</td><td>' + esc(s.items || '') + (s.status === 'cancelled' ? ' <span class="tag plain">Voided</span>' : s.status === 'refunded' ? ' <span class="tag plain">Refunded</span>' : '') + '</td><td>' + esc(s.payment_method || '—') + '</td><td class="num">' + money(s.total) + '</td><td class="nowrap">' +
            (s.channel === 'pos' && d.can_void && s.status !== 'cancelled' && s.status !== 'refunded' ? '<button type="button" class="ghost small" data-refund="' + esc(s.ref) + '">Refund</button> <button type="button" class="ghost small" data-void="' + esc(s.ref) + '">Void</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty('No sales on this day', 'Till and website sales appear here.', 'bag')) + '</div>' +
        (d.bespoke.length ? '<div class="card flush"><h3>Bespoke payments at the till</h3><div class="tbl"><table><thead><tr><th>Time</th><th>Bespoke order</th><th>Paid by</th><th>Taken by</th><th class="num">Amount</th></tr></thead><tbody>' + d.bespoke.map(function (b) { return '<tr><td class="nowrap">' + esc(when(b.at)) + '</td><td>' + (can('bespoke') ? '<a href="#/bespoke/' + esc(b.ref) + '">' + esc(b.ref) + '</a>' : esc(b.ref)) + '</td><td>' + esc(b.method) + '</td><td>' + esc(b.user) + '</td><td class="num">' + money(b.amount) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '');
      $('#dayf').onsubmit = function (e) { e.preventDefault(); location.hash = '#/pos-day?day=' + encodeURIComponent(this.day.value); };
      $$('[data-rc]').forEach(function (b) { b.onclick = function () { api('/pos/receipt/' + b.getAttribute('data-rc')).then(showReceipt).catch(fail); }; });
      $$('[data-void]').forEach(function (b) { b.onclick = function () { voidSale(b.getAttribute('data-void'), d.needs_pin); }; });
      $$('[data-refund]').forEach(function (b) { b.onclick = function () { refundSale(b.getAttribute('data-refund'), d.needs_pin); }; });
    });
  };
  var pinField = function (needs) { return needs ? field('Owner’s PIN', 'pin', '', 'type="password" inputmode="numeric" autocomplete="off" required maxlength="8"', 'The owner or a manager types it. Voids and refunds need their approval.') : ''; };
  function voidSale(ref, needs) {
    api('/pos/receipt/' + ref).then(function (r) {
      act('Void ' + esc(r.ref) + '?', '<p class="muted">Every payment (' + r.payments.map(function (p) { return esc(p.method) + ' ' + money(p.amount); }).join(', ') + ') is paid back, and every cut goes back on sale. This cannot be undone.</p>' +
        field('Reason', 'reason', '', 'required maxlength="300" placeholder="e.g. rang up the wrong fabric"') + pinField(needs), 'Void sale',
        function (v) { return api('/pos/void', { method: 'POST', body: { ref: r.ref, reason: v.reason, pin: v.pin } }); }, 'danger')
        .then(function (v) { if (v) { toast(r.ref + ' voided. Pay back ' + money(r.total) + ' as it was paid.', 'ok'); route(); } });
    }).catch(fail);
  }
  function refundSale(ref, needs) {
    api('/pos/receipt/' + ref).then(function (r) {
      var open = r.lines.filter(function (l) { return !l.refunded; });
      if (!open.length) return toast('Every cut on this sale was refunded already.');
      act('Refund cuts from ' + esc(r.ref), '<fieldset><legend>Cuts to refund</legend>' + open.map(function (l) { return '<label class="check"><input type="checkbox" name="i' + l.id + '"> ' + esc(l.title) + ' · ' + mtr(l.qty) + ' · ' + money(l.line_total) + '</label>'; }).join('') + '</fieldset>' +
        select('Pay back by', 'method', [['cash', 'Cash'], ['card', 'Card'], ['bank', 'Bank transfer']], 'cash') + field('Reason', 'reason', '', 'required maxlength="300" placeholder="e.g. customer changed their mind"') +
        '<label class="check"><input type="checkbox" name="restock" checked> Put the cuts back on sale (untick if damaged)</label>' + pinField(needs), 'Refund',
        function (v) { var items = open.filter(function (l) { return v['i' + l.id]; }).map(function (l) { return l.id; }); if (!items.length) return Promise.reject(new Error('Tick the cuts to refund.')); return api('/pos/refund', { method: 'POST', body: { ref: r.ref, items: items, method: v.method, reason: v.reason, restock: v.restock, pin: v.pin } }); }, 'danger')
        .then(function (v) { if (v) { toast('Refund saved on ' + r.ref + '.', 'ok'); route(); } });
    }).catch(fail);
  }

  /* ================= TILL DASHBOARD (owner and managers) =================
     Till sales between two days, filtered by cut length and payment method, with voids and refunds, shifts and the
     drawer counts, the bespoke orders waiting at each stage, a CSV export and a print view (Save as PDF). */
  var BSTAGE = [['Measured', ['received', 'verifying', 'allocated']], ['Cutting', ['cutting']], ['Fitting', ['stitching', 'qc']], ['Ready', ['ready']], ['Collected', ['dispatched']]];
  function printReport(html) {
    var w = window.open('', '_blank', 'width=900,height=700'); if (!w) return toast('Allow pop-ups for this page to print.');
    w.document.write('<!doctype html><title>ENZO till report</title><style>body{font:12px/1.4 system-ui,Arial,sans-serif;margin:16mm}h1{font-size:18px}table{width:100%;border-collapse:collapse;margin:8px 0 16px}th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}td.r,th.r{text-align:right}</style>' + html);
    w.document.close(); w.focus(); setTimeout(function () { w.print(); }, 300);
  }
  function shiftRows(list) {
    return list.map(function (s) {
      return '<tr><td class="nowrap">' + esc(when(s.opened_at)) + '</td><td>' + esc(s.opened_by) + '</td><td class="nowrap">' + (s.closed_at ? esc(when(s.closed_at)) + ' by ' + esc(s.closed_by) : '<span class="tag good">Open</span>') + '</td><td class="num">' + money(s.opening_cash) + '</td><td class="num">' + money(s.cash_in) + '</td><td class="num">' + money(s.cash_out) + '</td><td class="num">' + money(s.expected_now) + '</td><td class="num">' + (s.closed_at ? money(s.counted_cash) : '—') + '</td><td class="num">' +
        (s.difference == null ? '' : s.difference === 0 ? 'Matches' : '<span class="tag ' + (s.difference < 0 ? 'bad' : 'warn') + '">' + money(Math.abs(s.difference)) + (s.difference < 0 ? ' short' : ' over') + '</span>') + '</td><td>' + esc(s.note || '') + '</td></tr>';
    }).join('');
  }
  pages.shifts = function () {
    clearInterval(posTimer);
    return api('/pos/shift').then(function (d) {
      var list = (d.shift ? [d.shift] : []).concat(d.recent);
      view.innerHTML = head('Shifts', 'Each shift starts with the cash in the drawer. At closing, the count is checked against cash taken and cash paid back at the till.', '<div class="actions"><a class="btn ghost small" href="#/pos">' + (d.shift ? 'Go to the till' : 'Open a shift at the till') + '</a></div>') +
        '<div class="kpis">' + (d.shift ? kpi('Open now', money(d.shift.expected_now), { hero: 1, sub: 'should be in the drawer · since ' + esc(when(d.shift.opened_at)) }) : kpi('Shift', 'Closed', { hero: 1, sub: 'no sales until one opens' })) + '</div>' +
        '<div class="card flush">' + (list.length ? '<div class="tbl"><table><thead><tr><th>Opened</th><th>By</th><th>Closed</th><th class="num">Start</th><th class="num">Cash taken</th><th class="num">Cash paid back</th><th class="num">Should hold</th><th class="num">Counted</th><th class="num">Difference</th><th>Note</th></tr></thead><tbody>' + shiftRows(list) + '</tbody></table></div>' : empty('No shifts yet', 'Open the first one at the till.', 'box')) + '</div>';
    });
  };
  pages['till-settings'] = function () {
    clearInterval(posTimer);
    return api('/pos/pin').then(function (pin) {
      view.innerHTML = head('Till PIN', 'Cashiers need this PIN to void or refund a till sale. You and your managers never need it.') +
        '<form class="card" id="pinf"><p class="muted">' + (pin.set ? 'A PIN is set. Changing it takes effect at once.' : 'No PIN is set yet, so cashiers cannot void or refund a sale.') + '</p><p class="muted small">Kept only as a one-way hash, never as the PIN itself, and never sent to the till screen. Five wrong tries lock it for 15 minutes.</p><div class="row2">' +
        field('New PIN, 4 to 8 digits', 'pin', '', 'type="password" inputmode="numeric" autocomplete="new-password" required maxlength="8" pattern="[0-9]{4,8}"') + '</div><p class="err" role="alert"></p><button>' + (pin.set ? 'Change PIN' : 'Set PIN') + '</button></form>';
      bind($('#pinf'), function (v) { return api('/pos/pin', { method: 'POST', body: v }); }, function () { toast('PIN saved.', 'ok'); route(); });
    });
  };
  pages['pos-admin'] = function (arg, qs) {
    clearInterval(posTimer);
    var p = new URLSearchParams(); ['from', 'to', 'cut', 'method'].forEach(function (k) { if (qs.get(k)) p.set(k, qs.get(k)); });
    return Promise.all([api('/pos/sales?' + p), api('/pos/shift'), can('bespoke') ? api('/bespoke?status=open').catch(function () { return { rows: [] }; }) : Promise.resolve({ rows: [] }), api('/pos/pin'), api('/pos/stock')]).then(function (x) {
      var d = x[0], sh = x[1], bs = x[2].rows || [], pin = x[3], cuts = x[4].cuts || [];
      var rowsHtml = d.rows.map(function (r) {
        return '<tr><td class="nowrap">' + esc(when(r.created_at)) + '</td><td><button type="button" class="ghost small" data-rc="' + esc(r.ref) + '">' + esc(r.ref) + '</button></td><td>' + esc(r.name) + '</td><td>' + esc(r.items || '') + '</td><td>' + esc(r.payment_method || '') + '</td><td>' + esc(r.cashier || '') + '</td><td>' +
          (r.status === 'voided' ? '<span class="tag plain">Voided</span>' : r.refunded ? '<span class="tag warn">' + (r.status === 'refunded' ? 'Refunded' : 'Part refunded') + ' ' + money(r.refunded) + '</span>' : '') + '</td><td class="num"' + dv(r.total) + '>' + money(r.total) + '</td></tr>';
      }).join('');
      var cutHtml = d.by_cut.map(function (c) { return '<tr><td>' + mtr(c.m) + '</td><td class="num">' + n0(c.cuts) + '</td><td class="num">' + mtr(c.metres) + '</td><td class="num">' + money(c.total) + '</td></tr>'; }).join('');
      var bsHtml = BSTAGE.map(function (st) { var list = bs.filter(function (o) { return st[1].indexOf(o.status) > -1; }); return '<div class="card"><div class="card-h"><b>' + st[0] + '</b><span class="tag plain">' + list.length + '</span></div>' + (list.length ? '<ul class="list">' + list.slice(0, 8).map(function (o) { var due = (o.total || 0) - (o.paid_amount || 0); return '<li><a href="#/bespoke/' + esc(o.ref) + '">' + esc(o.ref) + '</a><span>' + esc((o.customer && o.customer.name) || '') + '</span><b>' + (due > 0 ? money(due) + ' due' : 'Paid') + '</b></li>'; }).join('') + '</ul>' : '<p class="muted small">None</p>') + '</div>'; }).join('');
      var shHtml = shiftRows((sh.shift ? [sh.shift] : []).concat(sh.recent).slice(0, 10));
      var range = d.from === d.to ? date(d.from) : date(d.from) + ' to ' + date(d.to);
      view.innerHTML = head('Till dashboard', 'Till sales for ' + range + ', Pakistan time.', '<div class="actions">' + dl(BASE + '/pos/sales?' + p + (p.toString() ? '&' : '') + 'format=csv', 'Export CSV') + '<button type="button" class="ghost small" id="pdf">Print or save as PDF</button></div>') +
        '<form class="tools" id="tdf"><label>From <input type="date" name="from" value="' + esc(d.from) + '"></label><label>To <input type="date" name="to" value="' + esc(d.to) + '"></label>' +
        '<select name="cut" aria-label="Cut length"><option value="">Any cut length</option>' + cuts.map(function (c) { return '<option value="' + c + '"' + (d.cut === c ? ' selected' : '') + '>' + mtr(c) + ' cuts</option>'; }).join('') + '</select>' +
        '<select name="method" aria-label="Payment method"><option value="">Any payment</option>' + [['cash', 'Cash'], ['card', 'Card'], ['bank', 'Bank transfer']].map(function (m) { return '<option value="' + m[0] + '"' + (d.method === m[0] ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select><button class="ghost">Show</button></form>' +
        '<div class="kpis">' + kpi('Net takings', money(d.net), { hero: 1, sub: n0(d.count) + (d.count === 1 ? ' sale' : ' sales') + (d.voided ? ', ' + n0(d.voided) + ' voided' : '') }) + kpi('Taken', money(d.taken), { sub: d.bespoke_total ? 'includes ' + money(d.bespoke_total) + ' bespoke' : '' }) + kpi('Paid back', money(d.refunds)) +
          Object.keys(d.by_method).map(function (k) { return kpi(esc(k), money(d.by_method[k])); }).join('') + '</div>' +
        '<div class="grid2"><div class="card flush"><h3>By cut length</h3>' + (cutHtml ? '<div class="tbl"><table><thead><tr><th>Cut</th><th class="num">Cuts sold</th><th class="num">Metres</th><th class="num">Sales</th></tr></thead><tbody>' + cutHtml + '</tbody></table></div>' : empty('No cuts sold', '', 'layers')) + '</div>' +
        '<div class="card flush"><div class="card-h"><h3>Shifts and drawer counts</h3><a class="btn ghost small" href="#/shifts">All shifts</a></div>' + (shHtml ? '<div class="tbl"><table><thead><tr><th>Opened</th><th>By</th><th>Closed</th><th class="num">Start</th><th class="num">Cash taken</th><th class="num">Cash paid back</th><th class="num">Should hold</th><th class="num">Counted</th><th class="num">Difference</th><th>Note</th></tr></thead><tbody>' + shHtml + '</tbody></table></div>' : empty('No shifts yet', 'Shifts open and close on the Till page.', 'wallet')) + '</div></div>' +
        '<div class="card flush"><h3>Sales</h3>' + (rowsHtml ? '<div class="tbl"><table><thead><tr><th>Time</th><th>Sale</th><th>Customer</th><th>Cuts</th><th>Paid by</th><th>Cashier</th><th></th>' + sth('Total', 'n', 'num') + '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' : empty('No till sales', 'Change the days or filters above.', 'bag')) + '</div>' +
        (d.bespoke.length ? '<div class="card flush"><h3>Bespoke payments at the till</h3><div class="tbl"><table><thead><tr><th>Time</th><th>Bespoke order</th><th>Customer</th><th>Paid by</th><th>Taken by</th><th class="num">Amount</th></tr></thead><tbody>' + d.bespoke.map(function (b) { return '<tr><td class="nowrap">' + esc(when(b.at)) + '</td><td><a href="#/bespoke/' + esc(b.ref) + '">' + esc(b.ref) + '</a></td><td>' + esc(b.name) + '</td><td>' + esc(b.method) + '</td><td>' + esc(b.user) + '</td><td class="num">' + money(b.amount) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '') +
        (can('bespoke') ? section('Bespoke orders waiting', '<a class="btn ghost small" href="#/bespoke?status=open">All bespoke orders</a>') + '<div class="bsq">' + bsHtml + '</div>' : '') +
        (pin.can_set && !pin.set ? '<p class="note">No till PIN is set yet, so cashiers cannot void or refund. <a href="#/till-settings">Set the PIN</a></p>' : '');
      $('#tdf').onsubmit = function (e) { e.preventDefault(); var v = formData(this), q = new URLSearchParams(); Object.keys(v).forEach(function (k) { if (v[k]) q.set(k, v[k]); }); location.hash = '#/pos-admin' + (q.toString() ? '?' + q : ''); };
      $$('[data-rc]').forEach(function (b) { b.onclick = function () { api('/pos/receipt/' + b.getAttribute('data-rc')).then(showReceipt).catch(fail); }; });
      $('#pdf').onclick = function () {
        printReport('<h1>ENZO till report: ' + esc(range) + '</h1><p>Net ' + money(d.net) + ' · taken ' + money(d.taken) + ' · paid back ' + money(d.refunds) + ' · ' + n0(d.count) + ' sales' + (d.voided ? ', ' + n0(d.voided) + ' voided' : '') + '</p>' +
          '<table><tr><th>Payment</th><th class="r">Net</th></tr>' + Object.keys(d.by_method).map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="r">' + money(d.by_method[k]) + '</td></tr>'; }).join('') + '</table>' +
          '<table><tr><th>Cut</th><th class="r">Cuts</th><th class="r">Metres</th><th class="r">Sales</th></tr>' + d.by_cut.map(function (c) { return '<tr><td>' + mtr(c.m) + '</td><td class="r">' + c.cuts + '</td><td class="r">' + mtr(c.metres) + '</td><td class="r">' + money(c.total) + '</td></tr>'; }).join('') + '</table>' +
          '<table><tr><th>Time</th><th>Sale</th><th>Customer</th><th>Cuts</th><th>Paid by</th><th>Status</th><th class="r">Total</th></tr>' + d.rows.map(function (r) { return '<tr><td>' + esc(when(r.created_at)) + '</td><td>' + esc(r.ref) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.items || '') + '</td><td>' + esc(r.payment_method || '') + '</td><td>' + (r.status === 'voided' ? 'Voided' : r.refunded ? 'Refunded ' + money(r.refunded) : '') + '</td><td class="r">' + money(r.total) + '</td></tr>'; }).join('') + '</table>');
      };
    });
  };
  /* Metre stock & cuts: count every shade in metres (one time), and choose the cut lengths sold online and at the till */
  pages.cuts = function () {
    clearInterval(posTimer);
    return api('/stock-unit').then(function (d) {
      var metre = d.mode === 'metre';
      view.innerHTML = head('Metre stock & cuts', metre ? 'Stock is counted in metres. The website sells these cuts; the till also sells any length.' : 'Stock is counted in whole pieces today. Counting in metres lets the website sell set cuts and the till sell any length.') +
        '<form class="card" id="cutf"><h3>Cut lengths</h3><p class="muted small">Sold on the website, and as quick buttons at the till. Separate them with commas.</p>' + field('Cuts in metres', 'cuts', d.cuts.join(', '), 'inputmode="decimal" placeholder="4, 4.5, 5, 6"') + '<p class="err" role="alert"></p>' + (d.can_switch ? '<button class="blue">' + (metre ? 'Save cut lengths' : 'Count stock in metres') + '</button>' : '<p class="muted small">Only the owner or a Super Administrator can change this.</p>') + '</form>' +
        '<div class="card flush"><div class="card-h"><h3>' + (metre ? 'Prices of each cut' : 'What changes') + '</h3></div><div class="tbl"><table><thead><tr><th>Fabric</th>' + (metre ? '' : '<th class="num">Pieces now</th>') + '<th class="num">Metres' + (metre ? '' : ' after') + '</th>' + d.cuts.map(function (c) { return '<th class="num">' + mtr(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        d.shades.map(function (s) { return '<tr><td><b>' + esc(s.title) + '</b><span class="sub">' + esc(s.code) + (s.status !== 'active' ? ' · ' + esc(s.status) : '') + '</span></td>' + (metre ? '' : '<td class="num">' + n0(s.pieces) + ' × ' + mtr(s.length_m) + '</td>') + '<td class="num">' + mtr(metre ? s.metres_now : s.metres_after) + '</td>' + d.cuts.map(function (c) { return '<td class="num">' + money(s.cut_prices[c]) + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div><p class="muted small" style="padding:0 20px 16px">A cut is priced from the piece price: piece price ÷ piece length × cut. The 4 m price stays as it is today.</p></div>';
      if (d.can_switch) bind($('#cutf'), function (v) {
        var cuts = String(v.cuts).split(',').map(function (x) { return parseM(x); });
        if (!cuts.length || cuts.some(function (c) { return !(c > 0); })) return Promise.reject(new Error('Enter cut lengths in metres, e.g. 4, 4.5, 5, 6.'));
        var go = function () { return api('/stock-unit', { method: 'POST', body: { cuts: cuts } }); };
        if (metre) return go();
        return modal('Count stock in metres?', '<p>Every whole piece becomes its length in metres, for example 3 pieces of 4 m become 12 m. The website then sells cuts of ' + cuts.map(mtr).join(', ') + ', and the till sells any length. Each change is written to the stock log.</p>', 'Count in metres', 'blue', go).then(function (x) { if (!x) return false; });
      }, function (r) { if (r !== false) { toast('Saved.', 'ok'); route(); } });
    });
  };

  /* ================= DELIVERY & PAYMENT ================= */
  pages.delivery = function () {
    return api('/settings').then(function (S) {
      var sh = S.shipping || {}, rates = (sh.rates || []).concat([{ city: '', fee: '' }, { city: '', fee: '' }, { city: '', fee: '' }]);
      var bank = S.bank || {}, raast = S.raast || {};
      view.innerHTML = head('Delivery & payment', 'Delivery charges, how long a piece is held, stock alert levels and the payment details customers see.') +
        '<div class="grid2"><form class="card" id="hof"><h3>Orders and stock alerts</h3>' + field('Hours a piece is held before payment', 'hold_hours', S.hold_hours, 'type="number" min="1" max="240"', 'Customers see this when they reserve.') + '<div class="row2">' + field('Alert when pieces fall to', 'low_stock', S.low_stock == null ? 0 : S.low_stock, 'type="number" min="0"') + field('Alert when metres fall to', 'low_stock_m', S.low_stock_m == null ? 0 : S.low_stock_m, 'type="number" min="0"') + '</div><p class="muted small">0 turns the low-stock alert off. You are always told when a shade sells out.</p><div class="row2">' + select('Customers can buy metres', 'metre_step', [['0.5', 'In half metres (2, 2.5, 3)'], ['0.25', 'In quarter metres (2.25)'], ['0.1', 'In 10 cm steps (2.3)'], ['0.01', 'Any amount to the centimetre (0.78, 3.78)'], ['1', 'In whole metres only']], String(S.metre_step || 0.5)) + field('Smallest metre order', 'metre_min', S.metre_min || 1, 'type="text" inputmode="decimal" maxlength="5"', 'In metres, e.g. 1 or 0.5.') + '</div>' + field('WhatsApp number for orders', 'whatsapp', S.whatsapp, 'pattern="92[0-9]{10}" title="12 digits starting 92, e.g. 923001234567" inputmode="numeric"', 'Country code first, no + or spaces, e.g. 923001234567.') + '<p class="err" role="alert"></p><button>Save settings</button></form>' +
        '<form class="card" id="shf"><h3>Delivery charges</h3><p class="muted small">Customers see the charge before they send the order. Leave a charge empty to agree it on WhatsApp. Pickup in Lahore is always free.</p><div class="row2">' + field('Charge for any other city, PKR', 'default_fee', sh.default_fee, 'type="number" min="0" placeholder="Agree on WhatsApp"') + field('Free delivery on orders over, PKR', 'free_over', sh.free_over, 'type="number" min="1" placeholder="Never free"') + '</div>' +
        '<table><thead><tr><th>City</th><th>Charge, PKR</th></tr></thead><tbody>' + rates.map(function (r, i) { return '<tr><td><input name="c' + i + '" value="' + esc(r.city) + '" maxlength="60" aria-label="City" placeholder="e.g. Karachi"></td><td><input name="f' + i + '" type="number" min="0" value="' + esc(r.fee == null ? '' : r.fee) + '" aria-label="Charge" placeholder="e.g. 300"></td></tr>'; }).join('') + '</tbody></table><p class="muted small">Empty a row to remove that city. Save to get three more empty rows.</p><p class="err" role="alert"></p><button>Save delivery charges</button></form></div>' +
        '<form class="card" id="pyf" autocomplete="off"><h3>Payment details shown to customers</h3><p class="muted small">Shown on the confirmation screen after a customer reserves. Copy them carefully from your bank app; the IBAN is checked before it is saved.</p><div class="row2">' + field('Raast ID', 'raast_id', raast.raast_id, 'maxlength="40"') + field('Raast account title', 'raast_title', raast.account_title, 'maxlength="80"') + field('Bank', 'bank_name', bank.name, 'maxlength="60"') + field('Account title', 'account_title', bank.account_title, 'maxlength="80"') + field('Account number', 'account_no', bank.account_no, 'maxlength="30" autocomplete="off"') + field('IBAN', 'iban', bank.iban, 'maxlength="34" autocomplete="off"') + '</div><p class="err" role="alert"></p><button>Save payment details</button></form>' +
        '<div class="card"><h3>Online card payments</h3><p class="muted">Not connected. You confirm each payment by hand on its order after you see the money arrive.</p></div>';
      var save = function (data) { return api('/settings', { method: 'PUT', body: data }); }, ok = function (what) { return function () { toast(what + ' saved.', 'ok'); route(); }; };
      bind($('#hof'), function (v) { return save(v); }, ok('Order and stock settings'));
      bind($('#shf'), function (d) { return save({ shipping: { default_fee: d.default_fee, free_over: d.free_over, rates: rates.map(function (r, i) { return { city: d['c' + i], fee: d['f' + i] }; }) } }); }, ok('Delivery charges'));
      bind($('#pyf'), function (d) { return save({ raast: { raast_id: d.raast_id, account_title: d.raast_title }, bank: { name: d.bank_name, account_title: d.account_title, account_no: d.account_no, iban: d.iban } }); }, ok('Payment details'));
    });
  };

  /* ---------- router ---------- */
  var TITLES = { pos: 'New sale', 'pos-day': 'Today’s sales & refunds', 'pos-admin': 'Till dashboard', shifts: 'Shifts', 'till-settings': 'Till PIN', stock: 'Stock count', 'site-preview': 'Preview enzolhr.com', cuts: 'Metre stock & cuts', '': 'Today', analytics: 'Sales analytics', visitors: 'Visitors', website: 'enzolhr.com content', accounts: 'Customer accounts', membership: 'Membership', bespoke: 'Bespoke orders', tailoring: 'Tailoring settings', security: 'Security', system: 'Firebase & integrations', signin: 'Sign-in security', notifications: 'Notifications', orders: 'Online orders', customers: 'Customers', enquiries: 'Enquiries', finance: 'Finance', products: 'Fabrics', inventory: 'Stock adjustments', discounts: 'Discount codes', content: 'Homepage, slides & sections', delivery: 'Delivery & payment', users: 'Staff & roles', audit: 'Audit log' };
  /* Today: the counter (shift and drawer) and today's visitors, above the sales figures */
  var overview = pages[''];
  pages[''] = function (arg, qs) {
    return overview(arg, qs).then(function () {
      return Promise.all([can('pos') ? api('/pos/shift').catch(function () { return null; }) : null, can('visitors|site.analytics') ? api('/visitors?site=shop&from=' + pkToday() + '&to=' + pkToday()).catch(function () { return null; }) : null]).then(function (x) {
        var sh = x[0], vi = x[1], cards = '';
        if (sh) cards += kpi('Till shift', sh.shift ? 'Open' : 'Closed', { hero: !!sh.shift, sub: sh.shift ? money(sh.shift.expected_now) + ' should be in the drawer' : 'no till sales until one opens', href: '#/shifts' });
        if (vi && vi.totals) cards += kpi('Page views today', n0(vi.totals.visits), { sub: 'shop.enzolhr.com, robots left out', href: '#/visitors' }) + kpi('People today (est.)', n0(vi.totals.people), { tip: 'Each internet address counted once a day. Shared mobile addresses make it low; changing addresses make it high.', href: '#/visitors' });
        if (!cards) return;
        var h = $('.head', view), box = '<div class="kpis today">' + cards + '</div>';
        if (h) h.insertAdjacentHTML('afterend', box); else view.insertAdjacentHTML('afterbegin', box);
      });
    });
  };
  function route() {
    if (!ME) return;
    var h = location.hash.replace(/^#\/?/, ''), parts = h.split('?'), seg = parts[0].split('/'), qs = new URLSearchParams(parts[1] || '');
    var name = seg[0], arg = seg[1] ? decodeURIComponent(seg[1]) : '';
    if (name === '' && !allowed('')) return location.replace('#/' + home());
    var known = !!pages[name], ok = known && allowed(name);
    $$('#nav a').forEach(function (a) { var on = ok && a.getAttribute('data-nav') === name; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $$('#nav .nav-h').forEach(function (h) { h.classList.toggle('on', ok && !!ITEM[name] && h.getAttribute('data-group') === ITEM[name].group); });
    var su = suiteOf(name, qs);
    $$('#nav [data-suite]').forEach(function (a) { var on = a.getAttribute('data-suite') === su; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    $$('#nav [data-live]').forEach(function (a) { a.hidden = a.getAttribute('data-live') !== su; });
    $('#bar-t').textContent = ok ? TITLES[name] || 'ENZO' : 'ENZO';
    $('#side').classList.remove('open'); $('#modal').hidden = true;
    if (!known || !ok) {
      view.innerHTML = '<div class="card">' + empty(known ? 'Your role cannot open this page' : 'This page does not exist', known ? 'Ask the owner if you need it.' : 'The link may be old or mistyped.', 'alert', '<a class="btn blue small" href="#/' + home() + '">Go to ' + esc(TITLES[home()] || 'the start') + '</a>') + '</div>';
      return;
    }
    view.innerHTML = '<p class="loading">Loading…</p>';
    pages[name](arg, qs).then(function () { view.focus({ preventScroll: true }); window.scrollTo(0, 0); })
      .catch(function (e) { if (e.message !== 'Sign in again.') view.innerHTML = '<div class="card">' + empty(e.message, 'Go back to the dashboard or choose another page.', 'alert') + '</div>'; });
  }
  window.addEventListener('hashchange', route);

  /* ENZO HQ modules (hq.ui.js, served in front of this file) plug in here with the same helpers */
  (window.ENZO_HQ || []).forEach(function (ext) {
    ext({ $: $, $$: $$, view: view, api: api, BASE: BASE, esc: esc, n0: n0, money: money, when: when, date: date, ago: ago, wa: wa, icon: icon, IC: IC, toast: toast, fail: fail, formData: formData, bind: bind, field: field, area: area, select: select, empty: empty, tip: tip, head: head, section: section, dl: dl, modal: modal, act: act, kpi: kpi, can: can, pages: pages, TITLES: TITLES, NAV: NAV, me: function () { return ME; } });
  });

  function start() {
    api('/me').then(function (d) {
      ME = d; PERMS = d.perms;
      $('#login').hidden = true; $('#app').hidden = false;
      buildNav(); route(); pulse();
      clearInterval(start.t); start.t = setInterval(pulse, 60000);
    }).catch(function () {});
  }
  start();
})();
