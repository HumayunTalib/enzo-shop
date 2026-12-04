(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var KEY = 'enzo_bag', data = null;
  var LABEL = { available: 'Available', reserved: 'Reserved', sold: 'Sold' };
  function bag(v) {
    try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); return v || JSON.parse(localStorage.getItem(KEY)) || []; }
    catch (e) { return v || []; }
  }
  function money(n) { return 'PKR ' + Number(n).toLocaleString('en-US'); }
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML.replace(/"/g, '&quot;'); }
  // The newest stock list. Loaded only when a page needs it.
  function stock() {
    if (!data) data = fetch('/products.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function () { data = null; throw new Error('offline'); });
    return data;
  }
  function count() { var n = bag().length; $$('[data-count]').forEach(function (e) { e.hidden = !n; e.textContent = n; }); }

  function drawBag() {
    return stock().then(function (all) {
      var had = bag(), items = all.filter(function (p) { return had.indexOf(p.slug) > -1 && p.status === 'available'; });
      if (items.length !== had.length) bag(items.map(function (p) { return p.slug; }));
      var total = items.reduce(function (s, p) { return s + Number(p.price); }, 0);
      var gone = had.length > items.length ? '<p class="err">A piece in your bag is no longer available, so we removed it.</p>' : '';
      var html = gone + (items.length ? items.map(function (p) {
        return '<div class="line"><img src="' + esc(p.image) + '" alt="" width="68" height="85"><span><b>' + esc(p.title) + '</b>' + money(p.price) + '</span><button type="button" data-rm="' + esc(p.slug) + '" aria-label="Remove ' + esc(p.title) + '">Remove</button></div>';
      }).join('') + '<p class="total"><span>Total</span><span>' + money(total) + '</span></p>' : '<p>Your bag is empty. <a class="underline" href="/collections/all/">Shop all</a></p>');
      $$('[data-bag]').forEach(function (e) { e.innerHTML = html; });
      $$('[data-bag-go],#reserve').forEach(function (e) { e.hidden = !items.length; });
      count();
      return { items: items, total: total, gone: !!gone };
    }).catch(function () {
      $$('[data-bag]').forEach(function (e) { e.innerHTML = '<p>We could not load your bag. Check your connection and reload the page.</p>'; });
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target, b;
    if ((b = t.closest('[data-open]'))) {
      var d = document.getElementById(b.getAttribute('data-open')); d.showModal();
      if (d.id === 'bag') drawBag();
      if (d.id === 'search') { $('#q').focus(); find(); }
    } else if ((b = t.closest('[data-close]'))) b.closest('dialog').close();
    else if (t.nodeName === 'DIALOG') t.close();
    else if ((b = t.closest('[data-rm]'))) { bag(bag().filter(function (s) { return s !== b.getAttribute('data-rm'); })); drawBag(); }
    else if ((b = t.closest('[data-add]'))) {
      var list = bag(), s = b.getAttribute('data-add');
      if (list.indexOf(s) < 0) bag(list.concat(s));
      count(); document.getElementById('bag').showModal(); drawBag();
    }
  });

  /* search */
  function find() {
    var q = $('#q').value.trim().toLowerCase(), r = $('#results');
    if (!q) { r.innerHTML = ''; return; }
    stock().then(function (all) {
      var hit = all.filter(function (p) { return (p.title + ' ' + p.quality + ' ' + p.code).toLowerCase().indexOf(q) > -1; });
      r.innerHTML = hit.length ? hit.map(function (p) { return '<a class="line" href="/products/' + esc(p.slug) + '/"><img src="' + esc(p.image) + '" alt="" width="68" height="85"><span><b>' + esc(p.title) + '</b>' + money(p.price) + '</span><span>' + LABEL[p.status] + '</span></a>'; }).join('') : '<p>No pieces match that search.</p>';
    }).catch(function () { r.innerHTML = '<p>Search is not available right now. Try again in a moment.</p>'; });
  }
  $('#q').addEventListener('input', find);

  /* newest status on product pages, in case the browser kept an old copy */
  var add = $('[data-add]');
  if (add) stock().then(function (all) {
    all.forEach(function (p) {
      if (p.slug !== add.getAttribute('data-add')) return;
      $$('[data-status="' + p.slug + '"]').forEach(function (e) { e.textContent = LABEL[p.status]; });
      add.disabled = p.status !== 'available'; add.textContent = add.disabled ? LABEL[p.status] : 'Reserve this piece';
    });
  }).catch(function () {});

  /* announcements */
  var msgs = $$('.announce p'), at = 0;
  if (msgs.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(function () {
    msgs[at].hidden = true; at = (at + 1) % msgs.length; msgs[at].hidden = false;
  }, 4500);

  /* reservation */
  var form = $('#reserve');
  if (form) {
    drawBag();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = function (n) { return form.elements[n].value.trim(); }, err = $('.err', form), box = $('#checkout').dataset;
      var bad = v('name').length < 2 ? ['name', 'Enter your name.'] : !/^[+0-9][0-9\s-]{8,18}$/.test(v('phone')) ? ['phone', 'Enter a valid phone number.'] : v('city').length < 2 ? ['city', 'Enter your city.'] : null;
      err.textContent = bad ? bad[1] : '';
      if (bad) { form.elements[bad[0]].focus(); return; }
      var btn = $('button', form); btn.disabled = true; data = null;       // check stock again before sending
      drawBag().then(function (b) {
        btn.disabled = false;
        if (!b) { err.textContent = 'We could not check the stock. Check your connection and try again.'; return; }
        if (b.gone || !b.items.length) return;
        var d = new Date(), two = function (n) { return ('0' + n).slice(-2); };
        var ref = 'ENZO-' + String(d.getFullYear()).slice(2) + two(d.getMonth() + 1) + two(d.getDate()) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        var msg = 'Hi ENZO, I would like to reserve:\n' + b.items.map(function (p) { return '• ' + p.title + ' (' + p.code + '), ' + money(p.price); }).join('\n') +
          '\nTotal: ' + money(b.total) + '\n\nReference: ' + ref + '\nName: ' + v('name') + '\nPhone: ' + v('phone') + '\nCity: ' + v('city') + '\n' + v('get');
        var link = function (t) { return 'https://wa.me/' + box.wa + '?text=' + encodeURIComponent(t); };
        var bank = JSON.parse(box.bank || '[]');
        var pay = !box.raastId && bank.length ? 'Send ' + money(b.total) + ' to:' : box.raastId ? 'Send ' + money(b.total) + ' to Raast ID <strong>' + esc(box.raastId) + '</strong>' + (box.raastTitle ? ' (' + esc(box.raastTitle) + ')' : '') + '.' : 'We send you our Raast details on WhatsApp. The total is ' + money(b.total) + '.';
        $('#checkout').innerHTML = '<p>Your reference</p><p class="ref" tabindex="-1">' + ref + '</p><ol class="steps"><li><b>Send the WhatsApp message</b>Your request reaches us only after you press send.</li><li><b>Wait for our reply</b>We confirm the piece is yours and hold it for ' + esc(box.hold) + ' hours.</li><li><b>Pay by ' + esc(box.payBy) + '</b>' + pay + (bank.length ? '<ul class="bank">' + bank.map(function (r) { return '<li>' + esc(r[0]) + ': <b>' + esc(r[1]) + '</b></li>'; }).join('') + '</ul>' : '') + ' After you pay, send us the screenshot.</li></ol>' +
          '<a class="btn" id="wa-send" target="_blank" rel="noopener" href="' + esc(link(msg)) + '">Open WhatsApp</a><a class="btn ghost" target="_blank" rel="noopener" href="' + esc(link('Hi ENZO, here is my payment screenshot for ' + ref + ' (' + money(b.total) + ').')) + '">Send payment screenshot</a>';
        bag([]); count(); $('.ref').focus(); window.scrollTo(0, 0);
        window.open(link(msg), '_blank', 'noopener');
      });
    });
  }
  count();
})();
