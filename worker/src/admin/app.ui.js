/* ENZO shop admin. Plain JavaScript, no outside code. */
(function () {
  'use strict';
  var BASE = '/secure-admin-portal/api';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var view = $('#view');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return 'PKR ' + Number(n || 0).toLocaleString('en-US'); };
  var when = function (s) { if (!s) return ''; var d = new Date(s.replace(' ', 'T') + 'Z'); return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  var day = function (s) { return new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  var STATUS = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };

  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3500); }

  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: { 'x-enzo-admin': '1' }, credentials: 'same-origin' };
    if (opts.form) init.body = opts.form;
    else if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    return fetch(BASE + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401 && d.signin) { showLogin(d.configured === false ? 'No admin password is set yet. Ask your developer to set it.' : ''); throw new Error('Sign in again.'); }
        if (!r.ok) throw new Error(d.error || 'Something went wrong.');
        return d;
      });
    });
  }
  function fail(e) { toast(e.message || 'Something went wrong.'); }
  function formData(f) {
    var o = {};
    $$('input, select, textarea', f).forEach(function (el) {
      if (!el.name) return;
      o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return o;
  }
  function field(label, name, value, attrs) { return '<label>' + label + '<input name="' + name + '" value="' + esc(value == null ? '' : value) + '" ' + (attrs || '') + '></label>'; }
  function area(label, name, value, attrs) { return '<label>' + label + '<textarea name="' + name + '" ' + (attrs || '') + '>' + esc(value || '') + '</textarea></label>'; }
  function tagFor(o) {
    var pay = o.status === 'cancelled' ? '' : o.paid_amount >= o.total ? '<span class="tag blue">Paid</span> ' : o.paid_amount > 0 ? '<span class="tag">Part paid</span> ' : '<span class="tag dark">Unpaid</span> ';
    return pay + '<span class="tag">' + STATUS[o.status] + '</span>';
  }

  /* ---------- sign in ---------- */
  function showLogin(msg) {
    $('#app').hidden = true; $('#login').hidden = false;
    $('.err', $('#login')).textContent = msg || '';
    $('input', $('#login')).focus();
  }
  $('#login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = $('button', f);
    btn.disabled = true;
    api('/login', { method: 'POST', body: { password: f.password.value } }).then(function () {
      f.password.value = ''; start();
    }).catch(function (err) { $('.err', f).textContent = err.message; }).then(function () { btn.disabled = false; });
  });
  $('#logout').addEventListener('click', function () { api('/logout', { method: 'POST' }).then(function () { showLogin('Signed out.'); }).catch(fail); });
  $('#publish').addEventListener('click', function () { api('/publish', { method: 'POST' }).then(function (d) { toast(d.message); }).catch(fail); });
  $('#menu-btn').addEventListener('click', function () { $('#side').classList.toggle('open'); });
  document.addEventListener('click', function (e) { var side = $('#side'); if (side.classList.contains('open') && !side.contains(e.target) && !e.target.closest('#menu-btn')) side.classList.remove('open'); });

  /* ---------- new order alerts ---------- */
  var lastOrder = null;
  function pulse() {
    api('/pulse').then(function (d) {
      var a = $('#n-orders'), b = $('#n-enq');
      a.hidden = !d.new_orders; a.textContent = d.new_orders;
      b.hidden = !d.new_enquiries; b.textContent = d.new_enquiries;
      if (lastOrder !== null && d.last_order > lastOrder) {
        toast('New order received.');
        if (window.Notification && Notification.permission === 'granted') new Notification('ENZO: new order', { body: 'Open the admin to see it.' });
      }
      lastOrder = d.last_order;
      document.title = (d.new_orders ? '(' + d.new_orders + ') ' : '') + 'ENZO shop admin';
    }).catch(function () {});
  }

  /* ---------- pages ---------- */
  var pages = {};

  pages[''] = function () {
    return api('/dashboard').then(function (d) {
      view.innerHTML = '<p class="eyebrow">' + new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + '</p><h1>' + (new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening') + '</h1><div class="grid">' +
        stat(money(d.sales.today), 'Paid today') + stat(money(d.sales.week), 'Paid, last 7 days') + stat(money(d.sales.month), 'Paid, last 30 days') + stat(d.sales.orders30, 'Orders, last 30 days') +
        stat(d.open.n, 'Open orders', d.open.n, '#/orders') + stat(d.open.unpaid, 'Waiting for payment', d.open.unpaid, '#/orders?status=unpaid') +
        stat(d.late, 'Hold time passed, not paid', d.late, '#/orders?status=late') + stat(d.enquiries, 'New enquiries', d.enquiries, '#/enquiries') + stat(d.views7, 'Page views, last 7 days') + '</div>' +
        '<div class="cols"><div><h2>Latest orders</h2>' + (d.recent.length ? '<div class="wrapt"><table><tbody>' + d.recent.map(function (o) { return '<tr class="click" data-go="#/orders/' + 0 + '" data-ref="' + esc(o.ref) + '"><td><b>' + esc(o.ref) + '</b><br><span class="muted">' + esc(o.name) + ', ' + esc(o.city) + '</span></td><td>' + tagFor(o) + '</td><td class="num">' + money(o.total) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted">No orders yet.</p>') + '</div>' +
        '<div><h2>Low stock</h2>' + (d.low.length ? '<ul class="list card">' + d.low.map(function (p) { return '<li><a href="#/products/' + esc(p.slug) + '">' + esc(p.title) + '</a><span>' + p.stock + (p.stock === 1 ? ' piece' : ' pieces') + (p.price_per_m ? ', ' + p.stock_m + ' m' : '') + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">Nothing is running low.</p>') + '</div></div>' +
        (window.Notification && Notification.permission === 'default' ? '<p><button type="button" class="ghost" id="notify">Alert me on this computer when an order arrives</button></p>' : '');
      var n = $('#notify'); if (n) n.onclick = function () { Notification.requestPermission().then(function () { n.remove(); }); };
      $$('[data-ref]').forEach(function (tr) { tr.onclick = function () { location.hash = '#/orders?q=' + encodeURIComponent(tr.getAttribute('data-ref')); }; });
    });
  };
  function stat(v, label, alert, href) { var inner = '<b>' + esc(v) + '</b><span>' + label + '</span>'; return href ? '<a class="stat' + (alert ? ' alert' : '') + '" href="' + href + '">' + inner + '</a>' : '<div class="stat">' + inner + '</div>'; }

  /* orders */
  pages.orders = function (arg, qs) {
    var st = qs.get('status') || '', q = qs.get('q') || '';
    return api('/orders?status=' + encodeURIComponent(st) + '&q=' + encodeURIComponent(q)).then(function (list) {
      if (q && list.length === 1) { location.replace('#/orders/' + list[0].id); return; }
      view.innerHTML = '<h1>Orders</h1><form class="tools" id="of"><label>Search<input name="q" value="' + esc(q) + '" placeholder="Reference, name, phone or city"></label><label>Show<select name="status">' +
        [['', 'All'], ['unpaid', 'Waiting for payment'], ['late', 'Hold time passed, not paid']].concat(Object.keys(STATUS).map(function (k) { return [k, STATUS[k]]; })).map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === st ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
        '</select></label><button>Search</button><a class="btn ghost" href="' + BASE + '/orders.csv">Download all as CSV</a></form>' +
        (list.length ? '<div class="wrapt"><table><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Total</th><th>Placed</th></tr></thead><tbody>' + list.map(function (o) {
          var late = o.paid_amount === 0 && ['new', 'confirmed', 'packed'].indexOf(o.status) > -1 && new Date(o.hold_until.replace(' ', 'T') + 'Z') < new Date();
          return '<tr class="click" data-id="' + o.id + '"><td><b>' + esc(o.ref) + '</b><br><span class="muted">' + o.items + (o.items === 1 ? ' item' : ' items') + ', ' + (o.method === 'pickup' ? 'pickup' : 'delivery') + '</span></td><td>' + esc(o.name) + '<br><span class="muted">' + esc(o.phone) + ', ' + esc(o.city) + '</span></td><td>' + tagFor(o) + (late ? '<br><span class="muted">Hold time passed</span>' : '') + '</td><td class="num">' + money(o.total) + '</td><td>' + when(o.created_at) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">No orders match.</p>');
      $('#of').onsubmit = function (e) { e.preventDefault(); var f = formData(e.target); location.hash = '#/orders?status=' + f.status + '&q=' + encodeURIComponent(f.q); };
      $$('tr[data-id]').forEach(function (tr) { tr.onclick = function () { location.hash = '#/orders/' + tr.getAttribute('data-id'); }; });
    });
  };

  function orderPage(id) {
    return api('/orders/' + id).then(function (o) {
      var due = o.total - o.paid_amount, wa = String(o.phone).replace(/\D/g, '').replace(/^0/, '92');
      view.innerHTML = '<p><a href="#/orders">← Orders</a></p><h1>' + esc(o.ref) + ' ' + tagFor(o) + '</h1><div class="cols"><div>' +
        '<div class="card"><h3>Items</h3><table><tbody>' + o.items.map(function (i) { return '<tr><td>' + esc(i.title) + '<br><span class="muted">' + esc(i.code) + '</span></td><td>' + i.qty + ' ' + (i.unit === 'metre' ? 'm' : i.qty === 1 ? 'piece' : 'pieces') + ' × ' + money(i.price) + '</td><td class="num">' + money(i.line_total) + '</td></tr>'; }).join('') +
        '<tr><td colspan="2">Subtotal</td><td class="num">' + money(o.subtotal) + '</td></tr>' + (o.discount ? '<tr><td colspan="2">Discount ' + esc(o.discount_code) + '</td><td class="num">−' + money(o.discount) + '</td></tr>' : '') +
        '<tr><td colspan="2">' + esc(o.shipping_note || 'Delivery') + '</td><td class="num">' + money(o.shipping) + '</td></tr><tr><td colspan="2"><b>Total</b></td><td class="num"><b>' + money(o.total) + '</b></td></tr>' +
        '<tr><td colspan="2">Paid' + (o.payment_method ? ' by ' + esc(o.payment_method) : '') + (o.payment_ref ? ', ref ' + esc(o.payment_ref) : '') + '</td><td class="num">' + money(o.paid_amount) + '</td></tr>' + (o.refunded ? '<tr><td colspan="2">Refunded</td><td class="num">−' + money(o.refunded) + '</td></tr>' : '') + '</tbody></table></div>' +
        '<div class="card"><h3>Customer</h3><dl class="kv"><dt>Name</dt><dd>' + esc(o.name) + '</dd><dt>Phone</dt><dd><a href="https://wa.me/' + esc(wa) + '" target="_blank" rel="noopener">' + esc(o.phone) + '</a></dd><dt>City</dt><dd>' + esc(o.city) + '</dd><dt>Get it by</dt><dd>' + (o.method === 'pickup' ? 'Pickup in Lahore' : 'Delivery') + '</dd>' + (o.address ? '<dt>Address</dt><dd>' + esc(o.address) + '</dd>' : '') + (o.note ? '<dt>Note</dt><dd>' + esc(o.note) + '</dd>' : '') + '<dt>Placed</dt><dd>' + when(o.created_at) + '</dd>' + (o.paid_amount === 0 && o.status !== 'cancelled' ? '<dt>Hold until</dt><dd>' + when(o.hold_until) + '</dd>' : '') + '</dl>' + (o.customer ? '<p><a href="#/customers/' + esc(o.customer.phone) + '">' + o.customer.orders + (o.customer.orders === 1 ? ' order' : ' orders') + ' from this customer</a></p>' : '') + '</div>' +
        '<div class="card"><h3>History</h3><ul class="events">' + o.events.map(function (e) { return '<li><span class="muted">' + when(e.at) + '</span> ' + esc(e.text) + '</li>'; }).join('') + '</ul></div></div><div>' +
        (o.status === 'cancelled' ? '<div class="card"><p>This order is cancelled.</p></div>' :
          '<form class="card" id="st"><h3>Fulfilment</h3><label>Status<select name="status">' + Object.keys(STATUS).filter(function (k) { return k !== 'cancelled'; }).map(function (k) { return '<option value="' + k + '"' + (k === o.status ? ' selected' : '') + '>' + STATUS[k] + '</option>'; }).join('') + '</select></label>' +
          field('Courier', 'courier', o.courier, 'maxlength="60" placeholder="For example TCS or Leopards"') + field('Tracking number', 'tracking', o.tracking, 'maxlength="80"') + area('Private notes', 'admin_notes', o.admin_notes, 'maxlength="2000"') + '<button>Save</button></form>' +
          (due > 0 ? '<form class="card" id="pay"><h3>Record a payment</h3><p class="muted">Check the money has reached your account before you record it.</p><div class="row2">' + field('Amount (PKR)', 'amount', due, 'type="number" min="1" required') + '<label>Paid by<select name="method"><option>Raast</option><option>Bank transfer</option><option>Cash on delivery</option><option>Cash</option><option>Other</option></select></label></div>' + field('Payment reference', 'reference', '', 'maxlength="80" placeholder="Transaction ID from the screenshot"') + '<button>Mark as paid</button></form>' : '') +
          '<div class="card"><h3>Cancel order</h3><p class="muted">' + (['shipped', 'delivered'].indexOf(o.status) > -1 ? 'This order has shipped, so stock is not put back.' : 'The pieces go back on sale.') + '</p><button type="button" class="danger" id="cancel">Cancel order</button></div>') +
        (o.paid_amount - o.refunded > 0 ? '<form class="card" id="refund"><h3>Record a refund</h3><p class="muted">Send the money back first, then record it here.</p>' + field('Amount (PKR)', 'amount', '', 'type="number" min="1" max="' + (o.paid_amount - o.refunded) + '" required') + field('Reason', 'note', '', 'maxlength="200"') + '<button class="danger">Record refund</button></form>' : '') +
        '</div></div>';
      var post = function (what, data, ok) { return api('/orders/' + id + '/' + what, { method: 'POST', body: data }).then(function () { toast(ok); orderPage(id); }).catch(fail); };
      var s = $('#st'); if (s) s.onsubmit = function (e) { e.preventDefault(); post('status', formData(s), 'Saved.'); };
      var p = $('#pay'); if (p) p.onsubmit = function (e) { e.preventDefault(); post('pay', formData(p), 'Payment recorded.'); };
      var r = $('#refund'); if (r) r.onsubmit = function (e) { e.preventDefault(); if (confirm('Record a refund of ' + money(r.amount.value) + '?')) post('refund', formData(r), 'Refund recorded.'); };
      var c = $('#cancel'); if (c) c.onclick = function () { var why = prompt('Cancel ' + o.ref + '? Add a reason (optional):'); if (why !== null) post('cancel', { reason: why }, 'Order cancelled.'); };
    });
  }

  /* products */
  var products = [];
  pages.products = function (arg) {
    return api('/products').then(function (list) {
      products = list;
      if (arg === 'new') return productForm(null);
      if (arg) { var p = list.filter(function (x) { return x.slug === arg; })[0]; if (p) return productForm(p); }
      view.innerHTML = '<h1>Products</h1><div class="tools"><a class="btn" href="#/products/new">Add a product</a><span class="muted">' + list.length + ' products. Changes to price and stock show in the shop straight away.</span></div>' +
        '<div class="wrapt"><table><thead><tr><th></th><th>Product</th><th>Category</th><th class="num">Price</th><th class="num">Stock</th><th>Shop</th></tr></thead><tbody>' + list.map(function (p) {
          return '<tr class="click" data-slug="' + esc(p.slug) + '"><td>' + (p.images[0] ? '<img class="thumb" src="' + esc(p.images[0].small || p.images[0].src) + '" alt="">' : '') + '</td><td><b>' + esc(p.title) + '</b><br><span class="muted"><i class="sw" style="background:' + esc(p.colour_hex) + '"></i>' + esc(p.colour) + ' · ' + esc(p.code) + '</span></td><td>' + esc(p.quality) + '</td><td class="num">' + money(p.price_pkr) + (p.price_per_m ? '<br><span class="muted">' + money(p.price_per_m) + ' / m</span>' : '') + '</td><td class="num">' + p.stock + (p.price_per_m ? '<br><span class="muted">' + p.stock_m + ' m</span>' : '') + '</td><td>' + (p.visible ? '<span class="tag' + (p.status === 'available' ? ' blue' : '') + '">' + { available: 'Available', reserved: 'Reserved', sold: 'Sold out' }[p.status] + '</span>' : '<span class="tag dark">Hidden</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      $$('tr[data-slug]').forEach(function (tr) { tr.onclick = function () { location.hash = '#/products/' + tr.getAttribute('data-slug'); }; });
    });
  };

  function productForm(p) {
    var isNew = !p, copy = /copy=(\d+)/.exec(location.hash);
    var base = p || (copy && products.filter(function (x) { return x.id === Number(copy[1]); })[0]) || { visible: 1, stock: 1, colour_hex: '#1E3585' };
    var cats = products.map(function (x) { return x.quality; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    view.innerHTML = '<p><a href="#/products">← Products</a></p><h1>' + (isNew ? 'Add a product' : esc(p.title)) + '</h1>' +
      '<form class="card" id="pf"><div class="row2">' + field('Title', 'title', isNew && copy ? '' : base.title, 'required maxlength="80"') + field('Product code', 'code', isNew ? '' : base.code, 'required maxlength="30"') +
      field('Category', 'quality', base.quality, 'required maxlength="60" list="cats"') + field('Design name (groups colours together)', 'article', base.article, 'maxlength="60"') + field('Finish', 'finish', base.finish, 'maxlength="60"') +
      field('Colour name', 'colour', isNew && copy ? '' : base.colour, 'required maxlength="40"') + '<label>Swatch colour<input type="color" name="colour_hex" value="' + esc(base.colour_hex) + '"></label>' + field('Web address', 'slug', isNew ? '' : base.slug, 'maxlength="80" placeholder="Made from the title if left empty"') + '</div>' +
      '<datalist id="cats">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      '<h3>Price and stock</h3><div class="row2">' + field('Price per piece (suit), PKR', 'price_pkr', base.price_pkr, 'type="number" min="1" required') + field('Pieces in stock', 'stock', base.stock, 'type="number" min="0" required') +
      field('Price per metre, PKR (optional)', 'price_per_m', base.price_per_m, 'type="number" min="1" placeholder="Leave empty to sell whole pieces only"') + field('Metres in stock (for sale by the metre)', 'stock_m', base.stock_m || 0, 'type="number" min="0" step="0.5"') +
      field('Piece length, metres (optional)', 'length_m', base.length_m, 'type="number" min="0.5" step="0.25"') + field('Sort order', 'sort', base.sort || 0, 'type="number"') + '</div>' +
      '<label><input type="checkbox" name="show_stock"' + (base.show_stock ? ' checked' : '') + '>Show the number in stock on the product page</label><label><input type="checkbox" name="visible"' + (base.visible ? ' checked' : '') + '>Show this product in the shop</label>' +
      area('Description', 'description', base.description, 'maxlength="1000"') + area('Note shown under the description', 'note', base.note, 'maxlength="500"') +
      '<p class="err" role="alert"></p><button>' + (isNew ? 'Add product' : 'Save') + '</button></form>' +
      (isNew ? '<p class="muted">Add photos after you save.</p>' : '<div class="card"><h3>Photos</h3><p class="muted">The first photo is the main one. Photos are resized here before upload. Use portrait photos (4:5) for the best fit.</p><div class="photos" id="ph">' + p.images.map(function (im, i) {
        return '<figure data-id="' + im.id + '"><img src="' + esc(im.small || im.src) + '" alt=""><figcaption>' + (i ? '<button type="button" class="ghost" data-left>←</button>' : '') + '<button type="button" class="danger" data-del>Remove</button></figcaption></figure>';
      }).join('') + '</div><p><label>Add photos<input type="file" id="up" accept="image/*" multiple></label></p></div>' +
        '<div class="card"><h3>More</h3><p><a class="btn ghost" href="#/products/new?copy=' + p.id + '">Add another colour of this design</a> <button type="button" class="danger" id="del">Delete product</button></p><p class="muted">Products with orders cannot be deleted. Hide them instead.</p></div>');
    var f = $('#pf');
    f.onsubmit = function (e) {
      e.preventDefault();
      var d = formData(f), btn = $('button', f); btn.disabled = true;
      api(isNew ? '/products' : '/products/' + p.id, { method: isNew ? 'POST' : 'PUT', body: d }).then(function () {
        toast('Saved.');
        var slug = d.slug || d.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        location.hash = '#/products/' + slug; if (!isNew) route();
      }).catch(function (err) { $('.err', f).textContent = err.message; }).then(function () { btn.disabled = false; });
    };
    if (isNew) return;
    $('#up').onchange = function (e) {
      var files = Array.prototype.slice.call(e.target.files); if (!files.length) return;
      toast('Uploading ' + files.length + (files.length === 1 ? ' photo…' : ' photos…'));
      files.reduce(function (chain, file) {
        return chain.then(function () { return shrink(file, 1600, 2000, 4 / 5).then(function (big) { return shrink(file, 800, 1000, 4 / 5).then(function (small) { var fd = new FormData(); fd.append('big', big, 'big.webp'); fd.append('small', small, 'small.webp'); return api('/products/' + p.id + '/images', { method: 'POST', form: fd }); }); }); });
      }, Promise.resolve()).then(function () { toast('Photos added.'); route(); }).catch(function (err) { fail(err); route(); });
    };
    $$('#ph figure').forEach(function (fig) {
      var id = fig.getAttribute('data-id'), del = $('[data-del]', fig), left = $('[data-left]', fig);
      del.onclick = function () { if (confirm('Remove this photo?')) api('/images/' + id, { method: 'DELETE' }).then(route).catch(fail); };
      if (left) left.onclick = function () {
        var ids = $$('#ph figure').map(function (x) { return x.getAttribute('data-id'); }), i = ids.indexOf(id);
        ids.splice(i, 1); ids.splice(i - 1, 0, id);
        api('/products/' + p.id + '/images', { method: 'PUT', body: { order: ids } }).then(route).catch(fail);
      };
    });
    $('#del').onclick = function () { if (confirm('Delete ' + p.title + ' for good?')) api('/products/' + p.id, { method: 'DELETE' }).then(function () { toast('Deleted.'); location.hash = '#/products'; }).catch(fail); };
  }

  // Resize and crop a photo in the browser, so uploads are small and the same shape as the shop's photos.
  function shrink(file, w, h, ratio) {
    return createImageBitmap(file).then(function (bmp) {
      var sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
      if (ratio) { if (sw / sh > ratio) { sx = (sw - sh * ratio) / 2; sw = sh * ratio; } else { sh = sw / ratio; } } // crop the sides, or the bottom
      var scale = Math.min(1, w / sw), c = document.createElement('canvas');
      c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
      c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return new Promise(function (ok, no) { c.toBlob(function (b) { b && b.type === 'image/webp' ? ok(b) : no(new Error('This browser cannot make WebP photos. Use Chrome or Edge.')); }, 'image/webp', 0.82); });
    });
  }

  /* customers */
  pages.customers = function (arg, qs) {
    var q = qs.get('q') || '';
    return api('/customers?q=' + encodeURIComponent(q)).then(function (list) {
      view.innerHTML = '<h1>Customers</h1><p class="muted">A customer is added when they place their first order. They are matched by phone number.</p><form class="tools" id="sf"><label>Search<input name="q" value="' + esc(q) + '" placeholder="Name, phone or city"></label><button>Search</button></form>' +
        (list.length ? '<div class="wrapt"><table><thead><tr><th>Name</th><th>Phone</th><th>City</th><th class="num">Orders</th><th class="num">Paid</th><th>Last order</th></tr></thead><tbody>' + list.map(function (c) { return '<tr class="click" data-p="' + esc(c.phone) + '"><td>' + esc(c.name) + '</td><td>+' + esc(c.phone) + '</td><td>' + esc(c.city) + '</td><td class="num">' + c.orders + '</td><td class="num">' + money(c.spent) + '</td><td>' + when(c.last_at) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted">No customers yet.</p>');
      $('#sf').onsubmit = function (e) { e.preventDefault(); location.hash = '#/customers?q=' + encodeURIComponent(e.target.q.value); };
      $$('tr[data-p]').forEach(function (tr) { tr.onclick = function () { location.hash = '#/customers/' + tr.getAttribute('data-p'); }; });
    });
  };
  // one customer, with their orders
  var drawCustomer = pages.customers;
  pages.customers = function (arg, qs) {
    if (!arg) return drawCustomer(arg, qs);
    return api('/customers/' + encodeURIComponent(arg)).then(function (c) {
      c.orders_list = c.orders.map(function (o) { return '<li><a href="#/orders/' + o.id + '">' + esc(o.ref) + '</a><span>' + tagFor(o) + ' ' + money(o.total) + '</span></li>'; }).join('') || '<li>None</li>';
      c.orders = c.orders.length;
      view.innerHTML = '<p><a href="#/customers">← Customers</a></p><h1>' + esc(c.name) + '</h1><div class="cols"><form class="card" id="cf">' + field('Name', 'name', c.name, 'maxlength="80"') + field('City', 'city', c.city, 'maxlength="60"') + area('Address', 'address', c.address, 'maxlength="400"') + area('Private notes', 'notes', c.notes, 'maxlength="2000"') + '<button>Save</button></form>' +
        '<div class="card"><dl class="kv"><dt>Phone</dt><dd><a href="https://wa.me/' + esc(c.phone) + '" target="_blank" rel="noopener">+' + esc(c.phone) + '</a></dd><dt>Orders</dt><dd>' + c.orders + '</dd><dt>Paid in total</dt><dd>' + money(c.spent) + '</dd><dt>First order</dt><dd>' + when(c.first_at) + '</dd></dl><h3>Orders</h3><ul class="list">' + c.orders_list + '</ul></div></div>';
      $('#cf').onsubmit = function (e) { e.preventDefault(); api('/customers/' + c.phone, { method: 'PUT', body: formData(e.target) }).then(function () { toast('Saved.'); }).catch(fail); };
    });
  };

  /* discount codes */
  pages.discounts = function () {
    return api('/discounts').then(function (list) {
      view.innerHTML = '<h1>Discount codes</h1><form class="card" id="df"><h3>New code</h3><div class="row2">' + field('Code', 'code', '', 'required minlength="3" maxlength="30" placeholder="EID10"') +
        '<label>Type<select name="kind"><option value="percent">Percent off</option><option value="fixed">Rupees off</option></select></label>' + field('Amount', 'value', '', 'type="number" min="1" required') + field('Minimum order, PKR', 'min_total', '', 'type="number" min="0"') +
        field('Starts', 'starts_at', '', 'type="date"') + field('Ends (not included)', 'ends_at', '', 'type="date"') + field('Most uses in total', 'max_uses', '', 'type="number" min="1" placeholder="No limit"') + '</div><p class="err" role="alert"></p><button>Create code</button></form>' +
        (list.length ? '<div class="wrapt"><table><thead><tr><th>Code</th><th>Discount</th><th>Rules</th><th class="num">Used</th><th></th></tr></thead><tbody>' + list.map(function (d) {
          return '<tr><td><b>' + esc(d.code) + '</b></td><td>' + (d.kind === 'percent' ? d.value + '%' : money(d.value)) + '</td><td class="muted">' + [d.min_total ? 'Orders over ' + money(d.min_total) : '', d.starts_at ? 'From ' + d.starts_at.slice(0, 10) : '', d.ends_at ? 'Until ' + d.ends_at.slice(0, 10) : '', d.max_uses ? 'Up to ' + d.max_uses + ' uses' : ''].filter(Boolean).join('<br>') + '</td><td class="num">' + d.used + '</td><td><button type="button" class="small ' + (d.active ? 'ghost' : '') + '" data-tog="' + esc(d.code) + '" data-on="' + d.active + '">' + (d.active ? 'Switch off' : 'Switch on') + '</button> ' + (d.used ? '' : '<button type="button" class="small danger" data-del="' + esc(d.code) + '">Delete</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">No codes yet.</p>');
      $('#df').onsubmit = function (e) { e.preventDefault(); api('/discounts', { method: 'POST', body: formData(e.target) }).then(function () { toast('Code created.'); route(); }).catch(function (err) { $('.err', e.target).textContent = err.message; }); };
      $$('[data-tog]').forEach(function (b) { b.onclick = function () { api('/discounts/' + b.getAttribute('data-tog'), { method: 'PUT', body: { active: b.getAttribute('data-on') !== '1' } }).then(route).catch(fail); }; });
      $$('[data-del]').forEach(function (b) { b.onclick = function () { if (confirm('Delete ' + b.getAttribute('data-del') + '?')) api('/discounts/' + b.getAttribute('data-del'), { method: 'DELETE' }).then(route).catch(fail); }; });
    });
  };

  /* enquiries */
  pages.enquiries = function () {
    return api('/enquiries').then(function (list) {
      view.innerHTML = '<h1>Enquiries</h1><p class="muted">Messages sent from the contact page of the shop.</p>' + (list.length ? list.map(function (q) {
        var wa = String(q.phone).replace(/\D/g, '').replace(/^0/, '92');
        return '<div class="card"><p><b>' + esc(q.name) + '</b> · <a href="https://wa.me/' + esc(wa) + '" target="_blank" rel="noopener">' + esc(q.phone) + '</a> · <span class="muted">' + when(q.created_at) + '</span> <span class="tag' + (q.status === 'new' ? ' blue' : '') + '">' + { new: 'New', replied: 'Replied', closed: 'Closed' }[q.status] + '</span></p>' + (q.product ? '<p class="muted">About: ' + esc(q.product) + '</p>' : '') + '<p style="white-space:pre-wrap">' + esc(q.message) + '</p><p>' + ['new', 'replied', 'closed'].filter(function (s) { return s !== q.status; }).map(function (s) { return '<button type="button" class="small ghost" data-q="' + q.id + '" data-s="' + s + '">Mark ' + s + '</button> '; }).join('') + '</p></div>';
      }).join('') : '<p class="muted">No enquiries yet.</p>');
      $$('[data-q]').forEach(function (b) { b.onclick = function () { api('/enquiries/' + b.getAttribute('data-q'), { method: 'PUT', body: { status: b.getAttribute('data-s') } }).then(function () { route(); pulse(); }).catch(fail); }; });
    });
  };

  /* content */
  pages.content = function () {
    return api('/settings').then(function (S) {
      var cols = S.collections || {};
      view.innerHTML = '<h1>Homepage &amp; content</h1><p class="muted">Text changes reach the shop pages within an hour, or straight away with Publish now (when it is set up).</p>' +
        '<form class="card" id="hf"><h3>Homepage banner</h3><div class="row2">' + field('Small line above the headline', 'label', S.hero.label, 'maxlength="80"') + field('Headline', 'headline', S.hero.headline, 'maxlength="40"') + field('Button text', 'button', S.hero.button, 'maxlength="30"') + field('Button link (a shop page)', 'link', S.hero.link, 'maxlength="80" pattern="/[a-z0-9/-]*"') + '</div>' + field('Photo description for screen readers', 'image_alt', S.hero.image_alt, 'maxlength="120"') +
        '<div class="cols"><div><p class="muted">Computer photo (wide, 16:9)</p><img class="hero-prev" src="' + esc(S._banner.hero) + '" alt=""><label>Replace<input type="file" accept="image/*" data-banner="hero"></label></div><div><p class="muted">Phone photo (portrait, 4:5)</p><img class="hero-prev" src="' + esc(S._banner['hero-m']) + '" alt=""><label>Replace<input type="file" accept="image/*" data-banner="hero-m"></label></div></div><button>Save banner text</button></form>' +
        '<form class="card" id="af"><h3>Announcement bar</h3><p class="muted">One message per line. They rotate at the top of every page.</p><textarea name="announcements" maxlength="800">' + esc((S.announcements || []).join('\n')) + '</textarea><p><button>Save announcements</button></p></form>' +
        '<form class="card" id="colf"><h3>Category pages</h3>' + Object.keys(cols).map(function (k, i) { return '<fieldset style="border:0;padding:0;margin:0 0 14px"><legend><b>' + esc(k) + '</b></legend>' + '<input type="hidden" name="k' + i + '" value="' + esc(k) + '">' + field('Page title', 't' + i, cols[k].title, 'maxlength="80"') + area('Intro', 'i' + i, cols[k].intro, 'maxlength="400"') + '</fieldset>'; }).join('') + '<button>Save category pages</button></form>';
      var save = function (data) { return api('/settings', { method: 'PUT', body: data }).then(function () { toast('Saved.'); }).catch(fail); };
      $('#hf').onsubmit = function (e) { e.preventDefault(); save({ hero: formData(e.target) }); };
      $('#af').onsubmit = function (e) { e.preventDefault(); save({ announcements: e.target.announcements.value.split('\n') }); };
      $('#colf').onsubmit = function (e) {
        e.preventDefault(); var d = formData(e.target), out = {};
        Object.keys(cols).forEach(function (k, i) { out[d['k' + i]] = { title: d['t' + i], intro: d['i' + i] }; });
        save({ collections: out });
      };
      $$('[data-banner]').forEach(function (inp) {
        inp.onchange = function () {
          var file = inp.files[0], tag = inp.getAttribute('data-banner'); if (!file) return;
          toast('Uploading…');
          var big = tag === 'hero' ? shrink(file, 1600, 900, 16 / 9) : shrink(file, 800, 1000, 4 / 5);
          big.then(function (b) { return (tag === 'hero' ? shrink(file, 800, 450, 16 / 9) : shrink(file, 400, 500, 4 / 5)).then(function (s) { var fd = new FormData(); fd.append('big', b, 'big.webp'); fd.append('small', s, 'small.webp'); return api('/banner/' + tag, { method: 'POST', form: fd }); }); })
            .then(function () { toast('Banner photo replaced.'); route(); }).catch(fail);
        };
      });
    });
  };

  /* delivery and payment */
  pages.delivery = function () {
    return api('/settings').then(function (S) {
      var sh = S.shipping || {}, rates = (sh.rates || []).concat([{ city: '', fee: '' }, { city: '', fee: '' }, { city: '', fee: '' }]);
      var bank = S.bank || {}, raast = S.raast || {};
      view.innerHTML = '<h1>Delivery &amp; payment</h1>' +
        '<form class="card" id="shf"><h3>Delivery charges</h3><p class="muted">Leave a charge empty to agree it with the customer on WhatsApp. Pickup in Lahore is always free.</p><div class="row2">' + field('Charge for any other city, PKR', 'default_fee', sh.default_fee, 'type="number" min="0" placeholder="Agree on WhatsApp"') + field('Free delivery on orders over, PKR', 'free_over', sh.free_over, 'type="number" min="1" placeholder="Off"') + '</div>' +
        '<table><thead><tr><th>City</th><th>Charge, PKR</th></tr></thead><tbody>' + rates.map(function (r, i) { return '<tr><td><input name="c' + i + '" value="' + esc(r.city) + '" maxlength="60" aria-label="City"></td><td><input name="f' + i + '" type="number" min="0" value="' + esc(r.fee == null ? '' : r.fee) + '" aria-label="Charge"></td></tr>'; }).join('') + '</tbody></table><p class="muted">Save to get more empty rows.</p><button>Save delivery charges</button></form>' +
        '<form class="card" id="hof"><h3>Holding pieces</h3><div class="row2">' + field('Hours a piece is held before payment', 'hold_hours', S.hold_hours, 'type="number" min="1" max="240"') + field('Warn me when stock is at or below', 'low_stock', S.low_stock == null ? 1 : S.low_stock, 'type="number" min="0"') + field('WhatsApp number for orders', 'whatsapp', S.whatsapp, 'pattern="92[0-9]{10}" title="Like 923001234567"') + '</div><button>Save</button></form>' +
        '<form class="card" id="pyf"><h3>Payment details shown to customers</h3><p class="muted">Type these yourself from your bank app. The IBAN is checked before it is saved.</p><div class="row2">' + field('Raast ID', 'raast_id', raast.raast_id, 'maxlength="40"') + field('Raast account title', 'raast_title', raast.account_title, 'maxlength="80"') + '</div><div class="row2">' + field('Bank', 'bank_name', bank.name, 'maxlength="60"') + field('Account title', 'account_title', bank.account_title, 'maxlength="80"') + field('Account number', 'account_no', bank.account_no, 'maxlength="30" autocomplete="off"') + field('IBAN', 'iban', bank.iban, 'maxlength="34" autocomplete="off"') + '</div><p class="err" role="alert"></p><button>Save payment details</button></form>' +
        '<div class="card"><h3>Online card payments</h3><p class="muted">Not set up yet. Orders are marked as paid by hand on each order page. A payment gateway can be added later.</p></div>';
      var save = function (data, f) { return api('/settings', { method: 'PUT', body: data }).then(function () { toast('Saved.'); route(); }).catch(function (err) { var e = f && $('.err', f); if (e) e.textContent = err.message; else fail(err); }); };
      $('#shf').onsubmit = function (e) { e.preventDefault(); var d = formData(e.target); save({ shipping: { default_fee: d.default_fee, free_over: d.free_over, rates: rates.map(function (r, i) { return { city: d['c' + i], fee: d['f' + i] }; }) } }); };
      $('#hof').onsubmit = function (e) { e.preventDefault(); save(formData(e.target)); };
      $('#pyf').onsubmit = function (e) { e.preventDefault(); var d = formData(e.target); save({ raast: { raast_id: d.raast_id, account_title: d.raast_title }, bank: { name: d.bank_name, account_title: d.account_title, account_no: d.account_no, iban: d.iban } }, e.target); };
    });
  };

  /* reports */
  pages.reports = function (arg, qs) {
    var days = qs.get('days') || '30';
    return api('/reports?days=' + days).then(function (r) {
      var t = r.totals, views = r.visits.reduce(function (s, v) { return s + v.views; }, 0);
      var series = function (rows, key) {
        var map = {}; rows.forEach(function (x) { map[x.day] = x[key] || 0; });
        var out = [], d = new Date(); d.setUTCDate(d.getUTCDate() - r.days + 1);
        for (var i = 0; i < r.days; i++) { var k = d.toISOString().slice(0, 10); out.push([k, map[k] || 0]); d.setUTCDate(d.getUTCDate() + 1); }
        var top = Math.max.apply(null, out.map(function (x) { return x[1]; })), max = top || 1;
        return '<div class="bars">' + out.map(function (x) { return '<i style="height:' + (x[1] / max * 100) + '%" title="' + day(x[0]) + ': ' + (key === 'views' ? x[1] + ' views' : money(x[1])) + '"></i>'; }).join('') + '</div><p class="muted">' + day(out[0][0]) + ' to ' + day(out[out.length - 1][0]) + '. ' + (top ? 'Highest day: ' + (key === 'views' ? top + ' views' : money(top)) + '.' : 'Nothing yet in this period.') + '</p>';
      };
      var list = function (title, rows, fmt) { return '<div class="card"><h3>' + title + '</h3>' + (rows.length ? '<ul class="list">' + rows.map(function (x) { return '<li><span>' + esc(x.name || x.title) + '</span><span>' + fmt(x) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">No data yet.</p>') + '</div>'; };
      view.innerHTML = '<h1>Reports</h1><form class="tools" id="rf"><label>Period<select name="days">' + [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === String(r.days) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></form>' +
        '<div class="grid">' + stat(money(t.paid), 'Paid, after refunds') + stat(money(t.ordered), 'Ordered') + stat(t.orders, 'Orders') + stat(t.orders ? money(Math.round(t.ordered / t.orders)) : '–', 'Average order') + stat(views, 'Page views') + stat(views ? (t.orders / views * 100).toFixed(1) + '%' : '–', 'Orders per 100 views') + stat(money(t.discounts), 'Given in discounts') + stat(money(t.refunded), 'Refunded') + '</div>' +
        '<div class="card"><h3>Paid per day</h3>' + series(r.sales, 'paid') + '</div><div class="card"><h3>Page views per day</h3>' + series(r.visits, 'views') + '</div>' +
        '<div class="cols">' + list('Best sellers', r.top, function (x) { return x.qty + (x.unit === 'metre' ? ' m' : ' pcs') + ' · ' + money(x.revenue); }) + list('Where visitors came from', r.sources, function (x) { return x.views; }) + list('Most viewed pages', r.pages, function (x) { return x.views; }) + list('Countries', r.countries, function (x) { return x.views; }) + list('Devices', r.devices, function (x) { return x.views; }) + '</div>' +
        '<p class="muted">Shop only. Counted without cookies and without storing addresses. Search engines and link previews are left out.</p>';
      $('#rf select').onchange = function (e) { location.hash = '#/reports?days=' + e.target.value; };
    });
  };

  /* ---------- router ---------- */
  function route() {
    var h = location.hash.replace(/^#\/?/, ''), parts = h.split('?'), seg = parts[0].split('/'), qs = new URLSearchParams(parts[1] || '');
    var name = seg[0] || '', arg = seg[1] ? decodeURIComponent(seg[1]) : '';
    var on = $$('.nav a').filter(function (a) { var on = a.getAttribute('href') === '#/' + name; a.classList.toggle('on', on); return on; })[0];
    $('#bar-t').textContent = on ? on.childNodes[0].textContent.trim() : 'ENZO Textiles';
    $('#side').classList.remove('open');
    var go = name === 'orders' && /^\d+$/.test(arg) ? function () { return orderPage(arg); } : pages[name] ? function () { return pages[name](arg, qs); } : pages[''];
    view.innerHTML = '<p class="muted">Loading…</p>';
    go().then(function () { view.focus({ preventScroll: true }); }).catch(function (e) { if (e.message !== 'Sign in again.') view.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; });
  }
  window.addEventListener('hashchange', route);

  function start() {
    api('/pulse').then(function () {
      $('#login').hidden = true; $('#app').hidden = false;
      route(); pulse();
      clearInterval(start.t); start.t = setInterval(pulse, 60000);
    }).catch(function () {});
  }
  start();
})();
