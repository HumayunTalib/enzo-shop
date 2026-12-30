(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var KEY = 'enzo_bag', data = null, live = false;
  var LABEL = { available: 'In stock', reserved: 'Reserved', sold: 'Sold out', remnant: 'Remnant' };
  var JSONH = { 'content-type': 'application/json' };
  // The bag is a list of { s: slug, u: 'piece' or 'metre', q: quantity }. Older bags were a list of slugs.
  function bag(v) {
    try {
      if (v) { localStorage.setItem(KEY, JSON.stringify(v)); return v; }
      return (JSON.parse(localStorage.getItem(KEY)) || []).map(function (x) { return typeof x === 'string' ? { s: x, u: 'piece', q: 1 } : x; }).filter(function (x) { return x && x.s; });
    } catch (e) { return v || []; }
  }
  function money(n) { return 'PKR ' + Number(n).toLocaleString('en-US'); }
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML.replace(/"/g, '&quot;'); }
  // The newest stock list: from the shop server when it is up, otherwise from the last build.
  function stock() {
    if (!data) data = fetch('/api/stock', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok || (r.headers.get('content-type') || '').indexOf('json') < 0) throw 0;
      return r.json().then(function (d) { live = true; return d; });
    }).catch(function () {
      live = false;
      return fetch('/products.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); });
    }).catch(function () { data = null; throw new Error('offline'); });
    return data;
  }
  function count() { var n = bag().length; $$('[data-count]').forEach(function (e) { var up = n > (+e.textContent || 0); e.hidden = !n; e.textContent = n; if (up) { e.classList.remove('is-pop'); void e.offsetWidth; e.classList.add('is-pop'); } }); }
  function qtyText(x) { return x.u === 'metre' ? fmtM(x.q) : x.q > 1 ? x.q + ' pieces' : ''; }
  // Metres as people type them: "2", "2.5", "3.78", ".78" (0.78). Up to 2 decimals, worked in whole centimetres so
  // 0.78 + 1.22 is exactly 2 m. Returns NaN for anything else (negatives, commas, words). Never rounds.
  function parseMetres(v) { var s = String(v == null ? '' : v).trim(); if (s.charAt(0) === '.') s = '0' + s; if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return NaN; return Math.round(Number(s) * 100) / 100; }
  function onStep(q, step) { return Math.round(q * 100) % Math.round((step || 0.5) * 100) === 0; }
  function fmtM(q) { return (Math.round(q * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' m'; }
  // the price of a cut: the same sum as metrePrice() on the shop server
  function cutTotal(p, q) { return p.cuts ? p.cuts[String(q)] : Math.round(p.price_per_m * Math.round(q * 100) / 100); }
  function metreError(m, min, max, step) { return isNaN(m) ? 'Enter metres as a number, for example 2.5 or 0.78.' : m < min ? 'Enter at least ' + fmtM(min) + '.' : max && m > max ? 'Only ' + fmtM(max) + ' is in stock.' : !onStep(m, step) ? 'We cut ' + stepWords(step) + '. Try ' + fmtM(Math.max(min, Math.floor(m / step) * step)) + ' or ' + fmtM(Math.ceil(m / step) * step) + '.' : ''; }
  // one-tap suit lengths, set in the admin; only lengths the shop can cut from what is left are offered
  var CUTS = (document.body.getAttribute('data-cuts') || '4,4.5,5,6').split(',').map(Number);
  function lengthsFor(p) { return CUTS.filter(function (c) { return c >= (p.m_min || 1) && c <= p.max_m && onStep(c, p.m_step); }); }
  function chipsHtml(p, q) { return '<div class="len-r" role="group" aria-label="Suit length">' + lengthsFor(p).map(function (c) { return '<button type="button" data-len="' + c + '" aria-pressed="' + (c === q) + '">' + fmtM(c) + '</button>'; }).join('') + '<button type="button" data-len="" aria-pressed="' + (lengthsFor(p).indexOf(q) < 0) + '">Custom</button></div>'; }
  function byM(p) { return live && p.price_per_m && p.max_m >= (p.m_min || 1); }
  function stepWords(step) { return step === 0.5 ? 'in half metres' : step === 1 ? 'in whole metres' : step === 0.01 ? 'to the centimetre' : 'in steps of ' + step + ' m'; }

  function drawBag() {
    return stock().then(function (all) {
      var had = bag(), items = [];
      had.forEach(function (x) {
        var p = all.filter(function (p) { return p.slug === x.s; })[0];
        if (!p) return;
        if (x.u === 'metre') { var q = parseMetres(x.q), cutP = p.cuts ? p.cuts[String(q)] : null; if (!live || !(q > 0) || q > p.max_m || (p.cuts ? cutP == null : (!p.price_per_m || q < (p.m_min || 1) || !onStep(q, p.m_step)))) return; items.push({ p: p, u: 'metre', q: q, price: cutTotal(p, q) }); }
        else { if (p.status !== 'available' || (live && !p.max)) return; var q = Math.max(1, Math.min(x.q || 1, p.max || 1)); items.push({ p: p, u: 'piece', q: q, price: p.price * q }); }
      });
      if (items.length !== had.length || items.some(function (x, i) { return x.q !== had[i].q; })) bag(items.map(function (x) { return { s: x.p.slug, u: x.u, q: x.q }; }));
      var total = items.reduce(function (s, x) { return s + x.price; }, 0);
      var gone = had.length > items.length ? '<p class="err">' + (had.length - items.length === 1 ? 'A piece in your bag was just reserved by someone else, so we removed it.' : 'Some pieces in your bag were just reserved by someone else, so we removed them.') + '</p>' : '';
      var html = gone + (items.length ? items.map(function (x, i) {
        var p = x.p, pick = x.u === 'piece' && (p.max || 1) > 1 ? '<select data-qty="' + i + '" aria-label="How many pieces of ' + esc(p.title) + '">' + Array.apply(null, Array(Math.min(p.max, 10))).map(function (_, n) { return '<option' + (n + 1 === x.q ? ' selected' : '') + '>' + (n + 1) + '</option>'; }).join('') + '</select>' : '';
        return '<div class="line"><img src="' + esc(p.image) + '" alt="" width="68" height="85"><span><b>' + esc(p.title) + '</b>' + (qtyText(x) ? esc(qtyText(x)) + ', ' : '') + money(x.price) + pick + '</span><button type="button" data-rm="' + i + '" aria-label="Remove ' + esc(p.title) + '">Remove</button></div>';
      }).join('') + '<p class="total"><span>Total</span><span>' + money(total) + '</span></p>' : '<p>Your bag is empty. <a class="underline" href="/collections/all/">Browse all fabric</a></p>');
      $$('[data-bag]').forEach(function (e) { e.innerHTML = html; });
      $$('[data-bag-go],#reserve').forEach(function (e) { e.hidden = !items.length; });
      $$('[data-live]').forEach(function (e) { e.hidden = !live; });
      count();
      if (items.length) quote();
      return { items: items, total: total, gone: !!gone };
    }).catch(function () {
      $$('[data-bag]').forEach(function (e) { e.innerHTML = '<p>We could not load your bag. Check your connection and reload the page.</p>'; });
    });
  }

  /* live total with discount and delivery, on the reserve page */
  var form = $('#reserve'), quoting = 0;
  function orderBody() {
    var v = function (n) { return form.elements[n] ? form.elements[n].value.trim() : ''; };
    return { items: bag().map(function (x) { return { slug: x.s, unit: x.u, qty: x.q }; }), name: v('name'), phone: v('phone'), city: v('city'), address: v('address'), code: v('code'), method: form.elements.get.value === 'Pickup' ? 'pickup' : 'delivery' };
  }
  function quote() {
    var box = $('[data-quote]');
    if (!form || !box || !live) return;
    var n = ++quoting;
    fetch('/api/quote', { method: 'POST', headers: JSONH, body: JSON.stringify(orderBody()) }).then(function (r) { return r.json(); }).then(function (q) {
      if (n !== quoting || q.error) return;
      box.innerHTML = (q.discount ? '<p class="total"><span>Discount ' + esc(q.code) + '</span><span>−' + money(q.discount) + '</span></p>' : '') +
        '<p class="total"><span>' + esc(q.shipping_note) + '</span><span>' + (q.shipping ? money(q.shipping) : q.shipping_note.indexOf('WhatsApp') > -1 ? '' : 'Free') + '</span></p><p class="total"><span>To pay</span><span>' + money(q.total) + '</span></p>' +
        (q.code_error ? '<p class="err">' + esc(q.code_error) + '</p>' : '');
    }).catch(function () {});
  }

  document.addEventListener('click', function (e) {
    var t = e.target, b;
    if ((b = t.closest('[data-open]'))) {
      var d = document.getElementById(b.getAttribute('data-open')); d.showModal();
      if (d.id === 'bag') drawBag();
      if (d.id === 'search') { $('#q').focus(); find(); }
    } else if ((b = t.closest('[data-close]'))) b.closest('dialog').close();
    else if (t.nodeName === 'DIALOG') t.close();
    else if ((b = t.closest('[data-rm]'))) { var l = bag(); l.splice(Number(b.getAttribute('data-rm')), 1); bag(l); drawBag(); }
    else if ((b = t.closest('[data-add]'))) {
      var list = bag(), s = b.getAttribute('data-add'), metre = $('input[name="unit"]:checked'), byM = metre && metre.value === 'metre', cut = $('input[name="cut"]:checked');
      if (cut) {
        // with metre stock: one cut of the chosen length; a second tap on the same length adds nothing twice
        var cq = Number(cut.value); list = list.filter(function (x) { return !(x.s === s && x.u === 'metre' && x.q === cq); }).concat({ s: s, u: 'metre', q: cq });
      } else if (byM) {
        var mi = $('#metres'), m = parseMetres(mi.value), max = Number(mi.getAttribute('data-max')) || 0, min = Number(mi.getAttribute('data-min')) || 1, step = Number(mi.getAttribute('data-step')) || 0.5;
        if (m > 0) mi.value = String(m);
        mi.setCustomValidity(metreError(m, min, max, step));
        if (!mi.checkValidity()) { mi.reportValidity(); mi.focus(); return; }
        list = list.filter(function (x) { return !(x.s === s && x.u === 'metre'); }).concat({ s: s, u: 'metre', q: m });
      } else if (!list.some(function (x) { return x.s === s && x.u === 'piece'; })) list = list.concat({ s: s, u: 'piece', q: 1 });
      bag(list); count(); document.getElementById('bag').showModal(); drawBag();
    } else if ((b = t.closest('[data-apply]'))) quote();
    else if ((b = t.closest('a[data-bsp]'))) {
      // bespoke tailoring from a product page: remember the piece and package for the sign-in or register detour
      try { sessionStorage.setItem('enzo-bespoke', JSON.stringify({ fabric: b.getAttribute('data-bsp'), package: b.getAttribute('data-go'), at: Date.now() })); } catch (x) { /* private mode: the link itself still carries the choice */ }
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches('[data-qty]')) { var l = bag(), i = Number(t.getAttribute('data-qty')); if (l[i]) { l[i].q = Number(t.value); bag(l); drawBag(); } }
    if (form && form.contains(t) && (t.name === 'get' || t.name === 'city')) { var a = $('[data-address]'); if (a) a.hidden = form.elements.get.value === 'Pickup'; quote(); }
    if (t.name === 'unit') { var w = $('#metres-wrap'); if (w) w.hidden = t.value !== 'metre'; var lb = $('[data-len-box]'); if (lb) lb.hidden = t.value !== 'metre'; }
    if (t.id === 'metres') { var mv = parseMetres(t.value); if (mv > 0) t.value = String(mv); t.setCustomValidity(''); } // .78 shows as 0.78 once you leave the box
    if (t.name === 'make') { var sb = $('[data-sticky-add]'); if (sb) sb.textContent = t.value === 'piece' ? 'Add to bag' : 'Continue'; }
  });

  /* suit lengths on the product page: the chips fill the metres box, and the box stays the one source of the length */
  function lenSync() {
    var mi = $('#metres'), out = $('[data-len-total]'); if (!mi || !out) return;
    var add = $('[data-add]'), m = parseMetres(mi.value), hit = false;
    $$('[data-len-box] [data-len]').forEach(function (b) { var on = b.getAttribute('data-len') !== '' && Number(b.getAttribute('data-len')) === m; if (on) hit = true; b.setAttribute('aria-pressed', String(on)); });
    var c = $('[data-len-box] [data-len=""]'); if (c) c.setAttribute('aria-pressed', String(!hit));
    stock().then(function (all) {
      var p = all.filter(function (x) { return x.slug === add.getAttribute('data-add'); })[0]; if (!p) return;
      var bad = metreError(m, p.m_min || 1, p.max_m, p.m_step || 0.5);
      out.textContent = bad || fmtM(m) + ' comes to ' + money(cutTotal(p, m));
    }).catch(function () {});
  }
  document.addEventListener('input', function (e) { if (e.target.id === 'metres') { e.target.setCustomValidity(''); lenSync(); } });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-len-box] [data-len]'), mi = $('#metres'); if (!b || !mi) return;
    if (b.getAttribute('data-len') === '') { mi.focus(); mi.select(); return; }
    mi.value = b.getAttribute('data-len'); mi.setCustomValidity(''); lenSync();
  });

  /* swatches on cards: hover previews a colour, a tap or click keeps it. The kept colour is what the button and link open. */
  function paint(card, b, keep) {
    var im = $('.pic img', card);
    im.removeAttribute('srcset'); im.src = b.getAttribute('data-img'); im.alt = card.getAttribute('data-article') + ' fabric in ' + b.getAttribute('data-name');
    $('[data-sw-name]', card).textContent = b.getAttribute('data-name');
    if (!keep) return;
    var slug = b.getAttribute('data-sw'), ok = b.getAttribute('data-st') === 'available';
    $$('[data-sw]', card).forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    $('[data-sw-st]', card).textContent = LABEL[b.getAttribute('data-st')];
    $$('a[href^="/products/"]', card).forEach(function (a) { a.href = '/products/' + slug + '/'; if (a.hasAttribute('data-qv')) a.setAttribute('data-qv', slug); });
    [['[data-price]', 'data-price', 'data-per'], ['[data-suit]', 'data-suit', 'data-four']].forEach(function (k) { var e = $(k[0], card); if (e) { e.setAttribute(k[1], slug); e.textContent = b.getAttribute(k[2]); } });
    card.classList.toggle('pick-off', !ok);
  }
  function kept(card) { return $('[data-sw][aria-pressed="true"]', card); }
  document.addEventListener('click', function (e) { var b = e.target.closest('.card [data-sw]'); if (b) paint(b.closest('.card'), b, true); });
  $$('.cs-r').forEach(function (r) {
    var card = r.closest('.card');
    r.addEventListener('pointerover', function (e) { var b = e.pointerType === 'mouse' && e.target.closest('[data-sw]'); if (b) paint(card, b); });
    r.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') paint(card, kept(card)); });
  });

  /* quick view: colour, length and add to bag in one drawer. Live stock and prices come from the shop server; without
     JavaScript, or if the lists cannot be read, the same button opens the product page. */
  var qv = $('#qv'), info = null, view = { slug: '', q: 4, custom: false, from: null };
  function shades() {
    if (!info) info = fetch(qv.getAttribute('data-src')).then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function (e) { info = null; throw e; });
    return info;
  }
  function light(h) { return parseInt(h.slice(1, 3), 16) * 0.3 + parseInt(h.slice(3, 5), 16) * 0.59 + parseInt(h.slice(5, 7), 16) * 0.11; }
  function drawView(focus) {
    return Promise.all([shades(), stock()]).then(function (d) {
      var c = d[0], by = {}; d[1].forEach(function (p) { by[p.slug] = p; });
      var s = c.shades.filter(function (x) { return x.slug === view.slug; })[0], p = by[view.slug];
      if (!s || !p) throw 0;
      var group = c.shades.filter(function (x) { return by[x.slug] && (x === s || (s.group && x.group === s.group)); }), ok = p.status === 'available', metre = ok && byM(p), can = metre || (ok && !live);
      var wa = function (t) { return 'https://wa.me/' + c.wa + '?text=' + encodeURIComponent(t); };
      if (metre) {
        var L = lengthsFor(p);
        if (!view.custom && L.indexOf(view.q) < 0) { if (L.length) view.q = L[0]; else { view.custom = true; view.q = p.max_m; } }
      }
      // pairs: in-stock shades furthest from this one in lightness, so a second suit reads as a different colour
      var pairs = c.shades.filter(function (x) { return x !== s && x.pair && by[x.slug] && by[x.slug].status === 'available'; }).sort(function (a, b) { return Math.abs(light(b.hex) - light(s.hex)) - Math.abs(light(a.hex) - light(s.hex)); }).slice(0, 2);
      $('[data-qv-body]').innerHTML =
        '<div class="qv-pic"><img src="' + esc(p.image) + '" alt="' + esc(s.name + ' fabric in ' + s.colour) + '" width="640" height="800">' + (s.drawn ? '<span>Colour guide, not a photo</span>' : '') + '</div>' +
        '<h2 class="h">' + esc(s.name) + '</h2><p class="qv-p"><b>' + money(p.price) + '</b>' + (p.unit === 'metre' ? ' a metre' : ' for ' + fmtM(s.len)) + (s.spec ? ' <span class="muted">' + esc(s.spec).replace(/&amp;Prime;/g, '″') + '</span>' : '') + '</p>' +
        '<p class="sw-l">Colour: <b aria-live="polite">' + esc(s.colour) + '</b> <span class="badge in' + (p.status === 'sold' ? ' so' : '') + '">' + LABEL[p.status] + '</span></p>' +
        (group.length > 1 ? '<div class="qv-sw" role="group" aria-label="Colours">' + group.map(function (x) { return '<button type="button" data-qv-to="' + esc(x.slug) + '" aria-pressed="' + (x === s) + '" aria-label="' + esc(x.colour) + (by[x.slug].status === 'available' ? '' : ', ' + LABEL[by[x.slug].status].toLowerCase()) + '" title="' + esc(x.colour) + '"' + (by[x.slug].status === 'available' ? '' : ' class="gone"') + '><i style="background:' + esc(x.hex) + '"></i></button>'; }).join('') + '</div>' : '') +
        (metre ? '<div class="qv-len"><p><b>Length</b> <span class="muted">Most suits need about 4 m, depending on your size and the cut.</span></p>' + chipsHtml(p, view.custom ? null : view.q) +
          '<label' + (view.custom ? '' : ' hidden') + '>Your length in metres <span class="muted">(cut ' + stepWords(p.m_step || 0.5) + ')</span><input id="qv-m" type="text" inputmode="decimal" autocomplete="off" value="' + esc(view.q) + '"></label><p class="len-t" data-qv-total aria-live="polite"></p></div>' : '') +
        (can ? '<button type="button" class="btn" data-qv-add>Add to bag</button><button type="button" class="btn ghost" data-qv-add="go">Reserve now</button><ul class="buy-n"><li>' + esc(c.hold) + '</li><li>' + esc(c.send) + '</li></ul>'
          : '<a class="btn" target="_blank" rel="noopener" href="' + esc(wa('Hi ENZO, please message me when ' + p.title + ' (' + p.code + ') is back in stock.')) + '">Message me when it\'s back</a>') +
        ((ok && c.tailor !== null) || pairs.length ? '<div class="qv-set"><h3>' + (ok ? 'Complete the set' : 'In stock now') + '</h3>' +
          (ok && c.tailor !== null ? '<a class="set-l" data-bsp="' + esc(p.slug) + '" data-go="standard" href="/account/#bespoke/new_' + esc(p.slug) + '_standard"><span><b>Have it stitched</b>To your own measurements' + (c.tailor ? ', from ' + money(c.tailor) + ' a suit' : '') + '</span></a>' : '') +
          pairs.map(function (x) { return '<button type="button" class="set-l" data-qv-to="' + esc(x.slug) + '"><i style="background:' + esc(x.hex) + '"></i><span><b>' + esc(x.name === x.colour || x.name.indexOf(x.colour) > -1 ? x.name : x.name + ' ' + x.colour) + '</b>' + money(by[x.slug].price) + (by[x.slug].unit === 'metre' ? ' a metre' : '') + '</span></button>'; }).join('') + '</div>' : '') +
        '<p class="qv-f"><a href="/products/' + esc(p.slug) + '/">Full details and care</a><a target="_blank" rel="noopener" href="' + esc(wa('Hi ENZO, I have a question about ' + p.title + ' (' + p.code + ').')) + '">Ask on WhatsApp</a></p>';
      view.p = p; viewTotal();
      if (view.from && view.from.isConnected) { var sw = $('[data-sw="' + view.slug + '"]', view.from); if (sw) paint(view.from, sw, true); }   // the card behind keeps the same colour
      if (focus) { var f = $(focus, qv); if (f) f.focus({ preventScroll: true }); }
    });
  }
  function viewTotal() {
    var out = $('[data-qv-total]'), p = view.p, mi = $('#qv-m'); if (!out) return '';
    var m = view.custom ? parseMetres(mi.value) : view.q, bad = metreError(m, p.m_min || 1, p.max_m, p.m_step || 0.5);
    if (!bad) view.q = m;
    out.textContent = bad || fmtM(m) + ' comes to ' + money(cutTotal(p, m));
    return bad;
  }
  document.addEventListener('click', function (e) {
    if (!qv) return;
    var b, t = e.target;
    if ((b = t.closest('a[data-qv]'))) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;   // open in a new tab as usual
      e.preventDefault(); view.slug = b.getAttribute('data-qv'); view.from = b.closest('.card[data-card]');
      drawView().then(function () { if (!qv.open) qv.showModal(); qv.scrollTop = 0; }).catch(function () { location.href = b.href; });
    } else if ((b = t.closest('[data-qv-to]'))) {
      var pair = b.classList.contains('set-l'); view.slug = b.getAttribute('data-qv-to');
      if (pair) view.from = null;
      drawView('[data-qv-to="' + view.slug + '"][aria-pressed]').then(function () { if (pair) qv.scrollTop = 0; }).catch(function () {});
    } else if ((b = t.closest('#qv [data-len]'))) {
      var l = b.getAttribute('data-len'); view.custom = l === ''; if (l !== '') view.q = Number(l);
      drawView(l === '' ? '#qv-m' : '[data-len="' + l + '"]').then(function () { if (l === '') $('#qv-m').select(); });
    } else if ((b = t.closest('[data-qv-add]'))) {
      var p = view.p, list = bag();
      if ($('[data-qv-total]')) {
        if (viewTotal()) { var mi = $('#qv-m'); if (mi) mi.focus(); return; }
        list = list.filter(function (x) { return !(x.s === p.slug && x.u === 'metre'); }).concat({ s: p.slug, u: 'metre', q: view.q });
      } else if (!list.some(function (x) { return x.s === p.slug && x.u === 'piece'; })) list = list.concat({ s: p.slug, u: 'piece', q: 1 });
      bag(list); count();
      if (b.getAttribute('data-qv-add') === 'go') { location.href = '/bag/'; return; }
      qv.close(); document.getElementById('bag').showModal(); drawBag();
    }
  });
  if (qv) {
    qv.addEventListener('input', function (e) { if (e.target.id === 'qv-m') viewTotal(); });
    qv.addEventListener('focusout', function (e) { if (e.target.id === 'qv-m') { var v = parseMetres(e.target.value); if (v > 0) e.target.value = String(v); } });   // .78 shows as 0.78, as on the product page
  }

  /* search */
  function find() {
    var q = $('#q').value.trim().toLowerCase(), r = $('#results');
    if (!q) { r.innerHTML = ''; return; }
    stock().then(function (all) {
      var hit = all.filter(function (p) { return (p.title + ' ' + p.quality + ' ' + p.code).toLowerCase().indexOf(q) > -1; });
      r.innerHTML = hit.length ? '<p class="muted">' + hit.length + (hit.length === 1 ? ' fabric' : ' fabrics') + '</p>' + hit.map(function (p) { return '<a class="line" href="/products/' + esc(p.slug) + '/"><img src="' + esc(p.image) + '" alt="" width="68" height="85"><span><b>' + esc(p.title) + '</b>' + money(p.price) + (p.unit === 'metre' ? ' a metre' : '') + '</span><span>' + LABEL[p.status] + '</span></a>'; }).join('') : '<p>No fabric matches “' + esc($('#q').value.trim()) + '”. Try a colour such as black or navy, or <a class="underline" href="/collections/all/">browse all fabric</a>.</p>';
    }).catch(function () { r.innerHTML = '<p>Search is not available right now. Try again in a moment.</p>'; });
  }
  $('#q').addEventListener('input', find);

  /* newest price and status on every page, in case the page was built before a change */
  stock().then(function (all) {
    var add = $('[data-add]');
    all.forEach(function (p) {
      $$('[data-status="' + p.slug + '"]').forEach(function (e) { var ok = p.status === 'available'; e.textContent = ok && e.getAttribute('data-ok') || LABEL[p.status]; if (e.hasAttribute('data-ok')) e.classList.toggle('ok', ok); });
      // product cards: a quiet "Sold out" or "Reserved" beside the price, hidden while the shade is in stock
      $$('[data-stk="' + p.slug + '"]').forEach(function (e) { var ok = p.status === 'available', c = e.closest('.card'); e.hidden = ok; e.textContent = ok ? '' : LABEL[p.status]; if (c) c.classList.toggle('off', !ok); });
      // offline, the last build's list holds whole-suit prices, so a price a metre is only refreshed from the shop server
      if (live) $$('[data-price="' + p.slug + '"]').forEach(function (e) { e.textContent = money(p.price); });
      if (live && p.price_per_m) $$('[data-suit="' + p.slug + '"]').forEach(function (e) { e.textContent = money(cutTotal(p, CUTS[0])); });
      $$('[data-sw="' + p.slug + '"]').forEach(function (e) { e.setAttribute('data-st', p.status); if (live) { e.setAttribute('data-per', money(p.price)); if (p.price_per_m) e.setAttribute('data-four', money(cutTotal(p, CUTS[0]))); } });
      if (!add || p.slug !== add.getAttribute('data-add')) return;
      if (p.cuts) {
        // metre stock: the shop sells set cuts; lengths longer than what is left are switched off
        var lens = Object.keys(p.cuts).map(Number).sort(function (a, c) { return a - c; }), any = live && p.status === 'available' && lens.some(function (c) { return c <= p.max_m; });
        add.disabled = !any; add.textContent = any ? 'Add to bag' : p.status === 'remnant' ? 'Remnant: ' + fmtM(p.max_m) + ' left' : LABEL[p.status];
        var mk0 = $('.make'); if (mk0 && !any) { mk0.hidden = true; $$('a[data-go]').forEach(function (a) { a.remove(); }); }
        if (any && !$('.cuts')) {
          var first = lens.filter(function (c) { return c <= p.max_m; })[0];
          add.insertAdjacentHTML('beforebegin', '<fieldset class="units cuts"><legend>Choose your length <span class="muted">(' + fmtM(p.max_m) + ' in stock)</span></legend>' + lens.map(function (c) {
            var on = c <= p.max_m; return '<label' + (on ? '' : ' class="muted"') + '><input type="radio" name="cut" value="' + c + '"' + (c === first ? ' checked' : '') + (on ? '' : ' disabled') + '> ' + fmtM(c) + ', ' + money(p.cuts[String(c)]) + (on ? '' : ' (not enough left)') + '</label>';
          }).join('') + '</fieldset>');
        }
        if (p.pieces != null) $$('[data-pieces]').forEach(function (e) { e.textContent = fmtM(p.max_m); });
        return;
      }
      var byMetre = live && p.price_per_m && p.max_m >= (p.m_min || 1), piece = p.status === 'available' && (!live || p.max > 0);
      add.disabled = !piece && !byMetre; add.textContent = add.disabled ? LABEL[p.status] : 'Add to bag';
      var mk = $('.make'); if (mk && !piece) { mk.hidden = true; $$('a[data-go]').forEach(function (a) { a.remove(); }); var pc = $('input[name="make"][value="piece"]'); if (pc) pc.checked = true; }
      $$('[data-bsp-total="' + p.slug + '"]').forEach(function (e) { e.textContent = money((p.piece_price || p.price) + Number(e.getAttribute('data-tail'))); });
      if (byMetre && !$('#metres')) {
        add.insertAdjacentHTML('beforebegin', '<fieldset class="units"><legend>How would you like to buy it?</legend>' + (piece ? '<label><input type="radio" name="unit" value="piece" checked> Whole piece, ' + money(p.price) + '</label>' : '') +
          '<label><input type="radio" name="unit" value="metre"' + (piece ? '' : ' checked') + '> By the metre, ' + money(Math.round(p.price_per_m)) + ' a metre</label><label id="metres-wrap"' + (piece ? ' hidden' : '') + '>How many metres? <span class="muted">(' + fmtM(p.max_m) + ' in stock, cut ' + stepWords(p.m_step || 0.5) + ')</span><input id="metres" type="text" inputmode="decimal" autocomplete="off" data-min="' + (p.m_min || 1) + '" data-max="' + p.max_m + '" data-step="' + (p.m_step || 0.5) + '" value="' + Math.min(4, p.max_m) + '"></label><div data-len-box' + (piece ? ' hidden' : '') + '>' + chipsHtml(p, Math.min(4, p.max_m)) + '<p class="len-t" data-len-total aria-live="polite"></p></div></fieldset>');
        lenSync();
        add.textContent = 'Add to bag';
      }
      if (p.pieces != null) $$('[data-pieces]').forEach(function (e) { e.textContent = p.pieces + (p.pieces === 1 ? ' piece' : ' pieces'); });
    });
    $$('[data-live]').forEach(function (e) { e.hidden = !live; });
  }).catch(function () {});

  /* transitions.dev: FAQ accordion */
  $$('.t-acc-head').forEach(function (h) {
    h.addEventListener('click', function () {
      var a = h.parentNode, open = a.getAttribute('data-open') === 'true';
      a.setAttribute('data-open', String(!open)); h.setAttribute('aria-expanded', String(!open));
    });
  });

  /* home hero carousel: native swipe (scroll-snap), arrows, dots, autoplay every 6 s that pauses on hover, focus, a hidden tab
     or the pause button, and never starts for people who ask for reduced motion */
  $$('[data-carousel]').forEach(function (c) {
    var track = $('.hc-track', c), slides = $$('.hc-s', c), dots = $$('[data-go-slide]', c), pp = $('[data-pause]', c), i = 0, timer = 0, held = 0;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches, stopped = still;
    function show(n) { i = (n + slides.length) % slides.length; track.scrollTo({ left: slides[i].offsetLeft, behavior: still ? 'auto' : 'smooth' }); }
    function mark() {
      var n = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (n < 0 || n >= slides.length) return; i = n;
      slides.forEach(function (s, k) { s.inert = k !== n; });
      dots.forEach(function (d, k) { if (k === n) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    }
    function tick() { clearInterval(timer); timer = 0; if (!stopped && !held && !document.hidden) timer = setInterval(function () { show(i + 1); }, 6000); }
    var settle; track.addEventListener('scroll', function () { clearTimeout(settle); settle = setTimeout(mark, 60); }, { passive: true });
    c.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-prev')) show(i - 1);
      else if (b.hasAttribute('data-next')) show(i + 1);
      else if (b.hasAttribute('data-go-slide')) show(Number(b.getAttribute('data-go-slide')));
      else if (b === pp) { stopped = !stopped; pp.setAttribute('aria-pressed', String(stopped)); pp.setAttribute('aria-label', stopped ? 'Play slides' : 'Pause slides'); pp.innerHTML = stopped ? '&#9654;' : '&#10074;&#10074;'; }
      tick();
    });
    c.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') { show(i - 1); tick(); } else if (e.key === 'ArrowRight') { show(i + 1); tick(); } });
    ['mouseenter', 'focusin', 'touchstart'].forEach(function (ev) { c.addEventListener(ev, function () { held = 1; tick(); }, { passive: true }); });
    ['mouseleave', 'focusout'].forEach(function (ev) { c.addEventListener(ev, function (e) { if (ev === 'focusout' && c.contains(e.relatedTarget)) return; held = 0; tick(); }); });
    document.addEventListener('visibilitychange', tick);
    if (still && pp) { pp.setAttribute('aria-pressed', 'true'); pp.setAttribute('aria-label', 'Play slides'); pp.innerHTML = '&#9654;'; }
    window.addEventListener('resize', function () { track.scrollTo({ left: slides[i].offsetLeft }); });
    tick();
  });

  /* transitions.dev: shake an error message when it appears */
  $$('.err').forEach(function (e) {
    new MutationObserver(function () { if (e.textContent.trim()) { e.classList.remove('is-shaking'); void e.offsetWidth; e.classList.add('is-shaking'); } }).observe(e, { childList: true, characterData: true, subtree: true });
  });


  /* sticky Reserve bar on phones: shows once the main button scrolls away, only while the piece can be reserved */
  var sticky = $('[data-sticky]'), mainAdd = $('[data-add]');
  if (sticky && mainAdd && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { var off = !es[0].isIntersecting && es[0].boundingClientRect.top < 0; sticky.hidden = !off || mainAdd.disabled; document.body.classList.toggle('has-sticky', !sticky.hidden); }).observe(mainAdd);
    $('[data-sticky-add]', sticky).addEventListener('click', function () {
      var k = $('input[name="make"]:checked'), go = k && k.value !== 'piece' && $('[data-go="' + k.value + '"]');
      if (go) go.click(); else mainAdd.click();
    });
  }

  /* menu: mark the page you are on */
  $$('#menu a[href]').forEach(function (a) { var h = a.getAttribute('href'); if (h !== '/' && location.pathname.indexOf(h) === 0) a.setAttribute('aria-current', 'page'); });

  /* installable app (PWA): register the service worker and offer an install button in the menu */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1')) addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });
  var inst = $('[data-install]'), deferred = null;
  var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (inst && !standalone) {
    addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; inst.hidden = false; });
    addEventListener('appinstalled', function () { inst.hidden = true; deferred = null; });
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) inst.hidden = false;   // Safari has no install prompt: show how to add it to the home screen
    $('button', inst).addEventListener('click', function () {
      if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; inst.hidden = true; }); }
      else if (ios) { var m = $('#menu'); if (m.open) m.close(); $('#ios-help').showModal(); }
    });
  }

  /* reservation */
  if (form) {
    drawBag();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = function (n) { return form.elements[n] ? form.elements[n].value.trim() : ''; }, err = $('.err', form), box = $('#checkout').dataset;
      var bad = v('name').length < 2 ? ['name', 'Enter your name.'] : !/^[+0-9][0-9\s-]{8,18}$/.test(v('phone')) ? ['phone', 'Enter your WhatsApp number, e.g. 0300 1234567.'] : v('city').length < 2 ? ['city', 'Enter your city.'] : null;
      err.textContent = bad ? bad[1] : '';
      if (bad) { form.elements[bad[0]].focus(); return; }
      var btn = $('button[type=submit]', form), label = btn.textContent; data = null;       // check stock again before sending
      var wait = function (t) { btn.disabled = !!t; btn.textContent = t || label; };
      wait('Checking stock…');
      drawBag().then(function (b) {
        wait('');
        if (!b) { err.textContent = 'We could not check the stock. Check your connection and try again.'; return; }
        if (b.gone || !b.items.length) { err.textContent = b.items.length ? 'Your bag changed. Check it above, then press the button again.' : ''; return; }
        if (!live) return done(b, null);
        // reservations need a signed-in ENZO account with a confirmed email; /acct/reserve.js creates or signs in the account
        var gate = window.enzoReserve ? window.enzoReserve.ensure().catch(function () { return null; }) : Promise.resolve(undefined);
        gate.then(function (t) {
          if (window.enzoReserve && !t) return;   // the account step shows what to do next
          wait('Sending your order…');
          var h = { 'content-type': 'application/json' }; if (t) h.authorization = 'Bearer ' + t;
          return fetch('/api/orders', { method: 'POST', headers: h, body: JSON.stringify(orderBody()) }).then(function (r) {
            return r.json().then(function (d) { return { r: r, d: d }; });
          }).then(function (x) {
            wait('');
            if (x.r.ok) return done(b, x.d);
            if (x.r.status === 409) { data = null; drawBag(); }
            if (x.r.status >= 500) return done(b, null);
            if (x.d.need === 'account') { err.innerHTML = esc(x.d.error) + ' <a href="/account/register/?next=%2Fbag%2F">Create an account</a> or <a href="/account/login/?next=%2Fbag%2F">sign in</a>.'; return; }
            err.textContent = x.d.error || 'Something went wrong. Try again, or message us on WhatsApp.';
          });
        }).catch(function () { wait(''); done(b, null); });   // server down: reserve on WhatsApp as before
      });

      function done(b, o) {
        var d = new Date(), two = function (n) { return ('0' + n).slice(-2); };
        var ref = o ? o.ref : 'ENZO-' + String(d.getFullYear()).slice(2) + two(d.getMonth() + 1) + two(d.getDate()) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        var total = o ? o.total : b.total;
        // one block per fabric, so the shop can read article code, shade and cut at a glance; the server keeps the same order under the same reference
        var hold = o ? o.hold_hours : box.hold, len = function (x) { return x.u === 'metre' ? fmtM(x.q) + ' cut' + (CUTS.indexOf(x.q) < 0 ? ' (custom)' : '') : (x.q > 1 ? x.q + ' pieces' : '1 piece'); };
        var lines = b.items.map(function (x, i) { return (i + 1) + '. ' + x.p.title + '\nSKU: ' + x.p.code + '\nShade: ' + x.p.colour + '\nLength: ' + len(x) + '\nPrice: ' + money(x.price) + (x.u === 'metre' && x.p.price_per_m ? ' (' + money(Math.round(x.p.price_per_m)) + ' a metre)' : ''); }).join('\n\n');
        var shipNote = o ? o.shipping_note : 'Delivery charge confirmed on WhatsApp', shipLine = shipNote + (o && o.shipping ? ': ' + money(o.shipping) : '');
        var msg = 'Hi ENZO, I would like to ' + (o ? 'confirm my order' : 'reserve') + ':\nReference: ' + ref + '\n\n' + lines + '\n' + (o && o.discount ? '\nDiscount ' + o.code + ': −' + money(o.discount) : '') + '\nPacking: confirmed on WhatsApp\n' + shipLine +
          '\nTotal: ' + money(total) + '\nHold: ' + hold + ' hours once you confirm\n\nName: ' + v('name') + '\nPhone: ' + v('phone') + '\nCity: ' + v('city') + (v('address') && form.elements.get.value !== 'Pickup' ? '\nAddress: ' + v('address') : '') + '\n' + form.elements.get.value;
        var sum = '<dl class="dl sum">' + b.items.map(function (x) { return '<div><dt>' + esc(x.p.title) + '<br><small>' + esc(x.p.code) + ' · ' + esc(len(x)) + '</small></dt><dd>' + money(x.price) + '</dd></div>'; }).join('') + (o && o.discount ? '<div><dt>Discount ' + esc(o.code) + '</dt><dd>−' + money(o.discount) + '</dd></div>' : '') + '<div><dt>Packing</dt><dd>Confirmed on WhatsApp</dd></div><div><dt>' + (o && o.shipping ? 'Delivery' : 'Getting it to you') + '</dt><dd>' + (o && o.shipping ? money(o.shipping) : esc(shipNote)) + '</dd></div><div class="tot"><dt>Total</dt><dd>' + money(total) + '</dd></div></dl>';
        var link = function (t) { return 'https://wa.me/' + box.wa + '?text=' + encodeURIComponent(t); };
        var bank = o && o.bank ? o.bank : JSON.parse(box.bank || '[]');
        var raastId = o && o.raast ? o.raast.raast_id : box.raastId, raastTitle = o && o.raast ? o.raast.account_title : box.raastTitle;
        var payBy = raastId && bank.length ? 'Raast or bank transfer' : bank.length ? 'bank transfer' : box.payBy;
        var pay = !raastId && bank.length ? 'Send ' + money(total) + ' to:' : raastId ? 'Send ' + money(total) + ' to Raast ID <strong>' + esc(raastId) + '</strong>' + (raastTitle ? ' (' + esc(raastTitle) + ')' : '') + '.' : 'We send you our payment details on WhatsApp. The total is ' + money(total) + '.';
        $('#checkout').innerHTML = '<p>Your reference</p><p class="ref" tabindex="-1">' + ref + '</p>' + sum + '<ol class="steps"><li><b>Send the WhatsApp message</b>' + (o ? 'We have your order. The message helps us confirm it quickly.' : 'Your request reaches us only after you press send.') + '</li><li><b>Wait for our reply</b>We confirm the piece is yours and hold it for ' + esc(hold) + ' hours.</li><li><b>Pay by ' + esc(payBy) + '</b>' + pay + (bank.length ? '<ul class="bank">' + bank.map(function (r) { return '<li>' + esc(r[0]) + ': <b>' + esc(r[1]) + '</b></li>'; }).join('') + '</ul>' : '') + ' After you pay, send us the screenshot.</li></ol>' +
          '<a class="btn" id="wa-send" target="_blank" rel="noopener" href="' + esc(link(msg)) + '">Open WhatsApp</a><a class="btn ghost" target="_blank" rel="noopener" href="' + esc(link('Hi ENZO, here is my payment screenshot for ' + ref + ' (' + money(total) + ').')) + '">Send payment screenshot</a>';
        bag([]); count(); $('.ref').focus(); window.scrollTo(0, 0);
        window.open(link(msg), '_blank', 'noopener');
      }
    });
  }

  /* contact form, shown only when the shop server is up */
  var ask = $('#ask');
  if (ask) ask.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = ask.elements, err = $('.err', ask), btn = $('button', ask);
    if (f.name.value.trim().length < 2) { err.textContent = 'Enter your name.'; f.name.focus(); return; }
    if (!/^[+0-9][0-9\s-]{8,18}$/.test(f.phone.value.trim())) { err.textContent = 'Enter your WhatsApp number, e.g. 0300 1234567.'; f.phone.focus(); return; }
    if (f.message.value.trim().length < 2) { err.textContent = 'Write your message.'; f.message.focus(); return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Sending…';
    fetch('/api/enquiry', { method: 'POST', headers: JSONH, body: JSON.stringify({ name: f.name.value, phone: f.phone.value, product: f.product.value, message: f.message.value }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        btn.disabled = false; btn.textContent = 'Send message';
        if (d.error) { err.textContent = d.error; return; }
        ask.innerHTML = '<p class="ref" tabindex="-1">Thank you. We will reply on WhatsApp.</p>'; $('.ref', ask).focus();
      }).catch(function () { btn.disabled = false; btn.textContent = 'Send message'; err.textContent = 'We could not send that. Check your connection, or message us on WhatsApp instead.'; });
  });

  /* visit count and visitor log for the shop's own reports (see the Privacy page): no cookies, nothing stored on your device,
     and nothing sent when the browser asks not to be tracked (Do Not Track or Global Privacy Control) */
  if (navigator.doNotTrack !== '1' && navigator.globalPrivacyControl !== true && location.hostname === 'shop.enzolhr.com') {
    var src = new URLSearchParams(location.search).get('utm_source') || '';
    fetch('/api/hit', { method: 'POST', keepalive: true, headers: JSONH, body: JSON.stringify({ p: location.pathname, r: document.referrer, s: src }) }).catch(function () {});
  }
  count();
})();
