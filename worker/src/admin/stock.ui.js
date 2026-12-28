/* Fabric stock screens: current stock, fabric receiving, stock issuance, suppliers & dyeing units, inventory reports,
   profit & loss. Plugged in through window.ENZO_HQ like hq.ui.js. The server (stock.js) checks every permission. */
window.ENZO_HQ = window.ENZO_HQ || [];
window.ENZO_HQ.push(function (H) {
  'use strict';
  var $ = H.$, $$ = H.$$, view = H.view, api = H.api, esc = H.esc, n0 = H.n0, metres = H.metres, date = H.date, when = H.when, icon = H.icon, toast = H.toast, bind = H.bind, field = H.field, select = H.select, empty = H.empty, head = H.head, section = H.section, dl = H.dl, act = H.act, kpi = H.kpi, can = H.can, pages = H.pages, sth = H.sth, dv = H.dv, BASE = H.BASE;
  var TYPE = { dyeing: 'Dyeing unit', vendor: 'External vendor' };
  var money = function (n) { return (Number(n) < 0 ? '−' : '') + H.money(Math.abs(Number(n) || 0)); };
  var rate = function (n) { return n == null ? '—' : 'PKR ' + (Math.round(n * 100) / 100).toLocaleString('en-US'); };   // a rate keeps its paisa
  var sw = function (hex) { return '<i class="swatch" style="background:' + esc(hex || '#888888') + '"></i>'; };
  var num = function (v) { var s = String(v == null ? '' : v).trim().replace(/,/g, ''); if (s.charAt(0) === '.') s = '0' + s; return /^\d+(\.\d+)?$/.test(s) ? Number(s) : 0; };
  var q = function (o) { return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); };
  var articles = function (o) { return o.products.map(function (p) { return p.article; }).filter(function (v, i, a) { return a.indexOf(v) === i; }); };
  var WHY = { sample: 'Sample or display', damage: 'Damaged', wastage: 'Cutting wastage', supplier_return: 'Returned to supplier', other: 'Other', count: 'Count correction', regrade: 'Quality changed', reset: 'Stock reset', void: 'Receipt cancelled' };
  var GRADE = { A: 'A quality', B: 'B quality', D: 'Defective' };
  var lossName = function (r) { var x = String(r).split(':'); return x[1] ? GRADE[x[0]] + ', ' + (WHY[x[1]] || x[1]).toLowerCase() : WHY[r] || esc(r); };
  var KIND = { opening: 'Opening balance', receive: 'Received', sale: 'Sold', release: 'Back from a cancelled order', damage: 'Damaged', wastage: 'Cutting wastage', adjust: 'Correction', return: 'Customer return', transfer: 'Moved' };
  var what = function (m) { return WHY[m.reason] || KIND[m.kind] || m.kind; };

  /* one filter bar for every report: date, article, colour, source, supplier */
  function filterBar(page, qs, o) {
    var f = { article: qs.get('article') || '', product: qs.get('product') || '', type: qs.get('type') || '', supplier: qs.get('supplier') || '' };
    var cols = o.products.filter(function (p) { return !f.article || p.article === f.article; }), sups = o.suppliers.filter(function (s) { return !f.type || s.type === f.type; });
    var opt = function (name, label, all, list) { return '<select name="' + name + '" aria-label="' + label + '"><option value="">' + all + '</option>' + list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(x[0]) === f[name] ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select>'; };
    return { f: f, qs: q(f), html: '<form class="tools" id="flt">' + opt('article', 'Article', 'All articles', articles(o).map(function (a) { return [a, a]; })) +
      opt('product', 'Colour', 'All colours', cols.map(function (p) { return [p.id, f.article ? p.colour : p.title]; })) +
      opt('type', 'Source', 'All sources', [['dyeing', 'Dyeing units'], ['vendor', 'External vendors']]) + opt('supplier', 'Supplier', 'All suppliers', sups.map(function (s) { return [s.id, s.name]; })) +
      (q(f) ? '<a class="small" href="#/' + page + '">Clear filters</a>' : '') + '</form>' };
  }
  function bindFilters(page) {
    H.bindRange(page);
    var f = $('#flt'); if (!f) return;
    f.onsubmit = function (e) { e.preventDefault(); };
    f.onchange = function (e) {
      if (e.target.name === 'article') f.product.value = ''; if (e.target.name === 'type') f.supplier.value = '';
      location.hash = '#/' + page + '?' + q({ article: f.article.value, product: f.product.value, type: f.type.value, supplier: f.supplier.value });
    };
  }

  /* ================= CURRENT STOCK ================= */
  pages.stock = function (arg, qs) {
    if (/^\d+$/.test(arg)) return colourPage(arg);
    return api('/stock').then(function (d) {
      var all = [].concat.apply([], d.articles.map(function (a) { return a.colours; })), sum = function (l, k) { return l.reduce(function (t, c) { return t + (c[k] || 0); }, 0); };
      var off = all.filter(function (c) { return Math.abs(c.off) > 0.005; }), uncosted = d.costs && all.some(function (c) { return c.available > 0 && c.avg_cost == null; });
      view.innerHTML = head('Current stock', 'The shop and till sell A quality only. B quality and defective are counted apart.', '<div class="actions"><a class="btn blue" href="#/receiving">' + icon('plus') + 'Receive fabric</a><a class="btn ghost" href="#/issue">Issue fabric</a></div>') +
        '<div class="kpis">' + kpi('A quality, for sale', metres(sum(all, 'available')), { hero: 1 }) + kpi('B quality', metres(sum(all, 'b'))) + kpi('Defective', metres(sum(all, 'd'))) + kpi('Sold', metres(sum(all, 'sold'))) + (d.costs ? kpi('A quality at cost', money(sum(all, 'value')), { sub: uncosted ? 'Some fabric has no cost yet' : sum(all, 'off_value') ? 'B and defective ' + money(sum(all, 'off_value')) : '' }) : '') + '</div>' +
        (off.length ? '<div class="card"><p class="err">The log and the balance differ for ' + off.map(function (c) { return esc(c.title) + ' (' + metres(c.off) + ')'; }).join(', ') + '. Measure the shelf and use “Correct the balance”.</p></div>' : '') +
        d.articles.map(function (a) {
          return section(esc(a.article) + ' <span class="muted small">' + metres(sum(a.colours, 'available')) + '</span>', d.can_add ? '<button type="button" class="ghost small" data-addc="' + a.colours[0].id + '" data-art="' + esc(a.article) + '">' + icon('plus') + 'Add a colour</button>' : '') +
            '<div class="card flush"><div class="tbl"><table><thead><tr>' + sth('Colour') + sth('A quality', 'n', 'num') + sth('B quality', 'n', 'num') + sth('Defective', 'n', 'num') + sth('Sold', 'n', 'num') + (d.costs ? sth('Average cost', 'n', 'num') + sth('Value', 'n', 'num') : '') + '</tr></thead><tbody>' + a.colours.map(function (c) {
              return '<tr class="click" data-go="#/stock/' + c.id + '"><td>' + sw(c.hex) + '<b>' + esc(c.colour) + '</b><span class="sub">' + esc(c.code) + (c.status === 'draft' ? ' · draft, not on the shop' : '') + '</span></td><td class="num"' + dv(c.available) + '><b>' + (c.available > 0 || c.received ? metres(c.available) : '<span class="tag plain">None yet</span>') + '</b></td><td class="num"' + dv(c.b) + '>' + (c.b ? metres(c.b) : '—') + '</td><td class="num"' + dv(c.d) + '>' + (c.d ? metres(c.d) : '—') + '</td><td class="num"' + dv(c.sold) + '>' + metres(c.sold) + '</td>' + (d.costs ? '<td class="num"' + dv(c.avg_cost) + '>' + (c.avg_cost == null ? '—' : rate(c.avg_cost)) + '</td><td class="num"' + dv(c.value) + '>' + money(c.value) + '</td>' : '') + '</tr>';
            }).join('') + '</tbody></table></div></div>';
        }).join('') +
        (d.articles.length ? '' : '<div class="card">' + empty('No fabrics yet', 'Add a fabric under Fabrics first.', 'box') + '</div>') +
        '<p class="muted small" style="margin-top:16px">A quality = received − sold − issued ± corrections. ' + (d.started_at ? 'Counting from the clean start on ' + when(d.started_at) + '. Older records are kept in each colour’s log.' : 'Stock has not been reset for this system yet.') + (d.can_reset ? ' <button type="button" class="ghost small" id="rst">Reset all stock to zero</button>' : '') + '</p>';
      $$('[data-addc]').forEach(function (b) { b.onclick = function () {
        act('Add a colour to ' + esc(b.getAttribute('data-art')), field('Colour name', 'colour', '', 'required maxlength="40" placeholder="e.g. Bottle green"') + '<label>Swatch<input type="color" name="hex" value="#1E3585"></label><p class="muted small">It copies this fabric’s price and details, and stays a draft until you make it active under Fabrics.</p>', 'Add colour', function (v) {
          return api('/stock/colour', { method: 'POST', body: { base_id: b.getAttribute('data-addc'), colour: v.colour, hex: v.hex } }).then(function (r) { toast(r.title + ' added.', 'ok'); H.reload(); });
        });
      }; });
      if ($('#rst')) $('#rst').onclick = function () {
        act('Reset all stock to zero?', '<p class="muted">Every colour goes to 0 m. Each change is logged with your name. Fabrics, orders, payments and old records stay. After this, enter the fabric on your shelves in Fabric receiving.</p>' + field('Type RESET to confirm', 'confirm', '', 'required autocomplete="off"'), 'Reset stock', function (v) {
          return api('/stock/reset', { method: 'POST', body: v }).then(function () { toast('Stock is at zero. Start with Fabric receiving.', 'ok'); H.reload(); });
        }, 'danger');
      };
    });
  };
  function colourPage(id) {
    return api('/stock/' + id).then(function (d) {
      var p = d.product, costs = can('products.cost');
      view.innerHTML = head(sw(p.colour_hex) + esc(p.title), esc(p.code) + ' · ' + esc(p.article), '<div class="actions"><button type="button" class="ghost small" id="qua">Change quality</button><button type="button" class="ghost small" id="cor">Correct the balance</button><a class="btn ghost small" href="#/stock">All stock</a></div>') +
        '<div class="kpis">' + kpi('A quality, for sale', metres(p.stock_m), { hero: 1 }) + kpi('B quality', metres(p.b)) + kpi('Defective', metres(p.d)) + '</div>' + section('Received') + receiptTable(d.receipts, costs, true) +
        '<div class="card flush" style="margin-top:16px"><div class="card-h"><h3>Every movement</h3>' + dl(BASE + '/stock/' + id + '?format=csv') + '</div>' + (d.moves.length ? '<div class="tbl"><table><thead><tr><th>When</th><th>What</th><th>Quality</th><th class="num">Metres</th><th>Supplier</th><th>Note</th><th>By</th></tr></thead><tbody>' + d.moves.map(function (m) {
          return '<tr' + (m.order_id && can('orders') ? ' class="click" data-go="#/orders/' + m.order_id + '"' : '') + '><td class="nowrap">' + when(m.at) + (m.old ? '<span class="sub">before the reset</span>' : '') + '</td><td>' + esc(what(m)) + (m.ref ? '<span class="sub">' + esc(m.ref) + '</span>' : '') + '</td><td class="nowrap">' + GRADE[m.grade] + '</td><td class="num">' + (m.qty > 0 ? '+' : '') + (m.unit === 'metre' ? metres(m.qty) : n0(m.qty) + ' pcs') + '</td><td>' + esc(m.supplier || '—') + '</td><td class="muted small">' + esc(m.note) + '</td><td>' + esc(m.user) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty('Nothing yet', 'Receive this colour to start its log.', 'list')) + '</div>';
      bindReceipts();
      var have = { A: p.stock_m, B: p.b, D: p.d }, opts = ['A', 'B', 'D'].map(function (g) { return [g, GRADE[g] + ' (' + metres(have[g]) + ')']; });
      $('#cor').onclick = function () {
        act('Correct ' + esc(p.title), '<p class="muted">Measure the shelf and enter what is really there. The difference is logged as a correction.</p>' + select('Quality', 'grade', opts, 'A') + field('Metres on the shelf', 'counted', '', 'required inputmode="decimal" autocomplete="off" placeholder="e.g. 118.5"') + field('Why is it different?', 'note', '', 'required maxlength="300" placeholder="e.g. Roll was short by 2 m"'), 'Save correction', function (v) {
          return api('/stock/' + id + '/correct', { method: 'POST', body: { grade: v.grade, counted: v.counted, note: v.note, was: have[v.grade] } }).then(function (r) { toast(r.diff ? 'Corrected by ' + (r.diff > 0 ? '+' : '') + metres(r.diff) + '.' : 'The balance was already right.', 'ok'); H.reload(); });
        });
      };
      $('#qua').onclick = function () {
        act('Change quality of ' + esc(p.title), '<p class="muted">Use this when fabric turns out better or worse than it was received. Both sides are logged.</p>' + select('From', 'from', opts, 'A') + select('To', 'to', Object.keys(GRADE).map(function (g) { return [g, GRADE[g]]; }), 'D') + field('Metres', 'metres', '', 'required inputmode="decimal" autocomplete="off"') + field('Note', 'note', '', 'maxlength="300" placeholder="Optional"'), 'Change quality', function (v) {
          return api('/stock/' + id + '/quality', { method: 'POST', body: v }).then(function () { toast(v.metres + ' m moved to ' + GRADE[v.to] + '.', 'ok'); H.reload(); });
        });
      };
    });
  }

  /* ================= FABRIC RECEIVING ================= */
  var RCV = {};
  function receiptTable(rows, costs, short) {
    rows.forEach(function (r) { RCV[r.id] = r; });
    return '<div class="card flush">' + (rows.length ? '<div class="tbl"><table><thead><tr><th>Received</th>' + (short ? '' : '<th>Fabric</th>') + '<th>From</th><th class="num">Metres</th>' + (costs ? '<th class="num">Cost a metre</th><th class="num">Total</th>' : '') + '<th>Reference</th><th></th></tr></thead><tbody>' + rows.map(function (r) {
      return '<tr' + (r.voided_at ? ' class="void"' : '') + '><td class="nowrap">' + date(r.received_on) + '<span class="sub">No. ' + r.id + '</span></td>' + (short ? '' : '<td>' + sw(r.colour_hex) + '<b>' + esc(r.title) + '</b></td>') + '<td><a href="#/suppliers/' + r.supplier_id + '">' + esc(r.supplier) + '</a><span class="sub">' + TYPE[r.type] + '</span></td><td class="num"><b>' + metres(r.metres) + '</b>' + (r.metres_b || r.metres_d ? '<span class="sub">A ' + metres(r.metres_a) + (r.metres_b ? ' · B ' + metres(r.metres_b) : '') + (r.metres_d ? ' · defective ' + metres(r.metres_d) : '') + '</span>' : '') + (r.voided_at ? '' : '<span class="sub">A left: ' + metres(r.metres_left || 0) + '</span>') + '</td>' +
        (costs ? '<td class="num">' + (r.cost_per_m == null ? '<span class="tag">No cost yet</span>' : rate(r.cost_per_m)) + (r.type === 'dyeing' ? '<span class="sub">' + (r.fabric_cost_per_m == null ? 'greige cost not set' : 'greige ' + rate(r.fabric_cost_per_m)) + '</span>' : '') + '</td><td class="num">' + (r.total == null ? '—' : money(r.total)) + '</td>' : '') +
        '<td class="muted small">' + esc(r.voided_at ? 'Cancelled: ' + r.void_reason : r.ref || '—') + '</td><td class="nowrap">' + (r.voided_at ? '' : (costs ? '<button type="button" class="ghost small" data-rc="' + r.id + '">Edit cost</button> ' : '') + (r.untouched ? '<button type="button" class="ghost small" data-rx="' + r.id + '">Cancel</button>' : '')) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : empty('Nothing received in this list', 'Fabric you receive shows here.', 'box')) + '</div>';
  }
  function bindReceipts() {
    $$('[data-rc]').forEach(function (b) { b.onclick = function () {
      var r = RCV[b.getAttribute('data-rc')];
      act('Cost of ' + esc(r.title), '<p class="muted">' + metres(r.metres) + ' from ' + esc(r.supplier) + '. Profit reports use the new cost straight away.</p>' + field(r.type === 'dyeing' ? 'Dyeing cost a metre, PKR' : 'Purchase price a metre, PKR', 'cost_per_m', r.cost_per_m, 'inputmode="decimal" autocomplete="off"') + (r.type === 'dyeing' ? field('Greige fabric cost a metre, PKR', 'fabric_cost_per_m', r.fabric_cost_per_m, 'inputmode="decimal" autocomplete="off"', 'Values the stock only. Never counted as a new purchase.') : '') + field('Reference or note', 'ref', r.ref, 'maxlength="300"'), 'Save cost', function (v) {
        return api('/receiving/' + r.id, { method: 'PUT', body: v }).then(function () { toast('Cost saved.', 'ok'); H.reload(); });
      });
    }; });
    $$('[data-rx]').forEach(function (b) { b.onclick = function () {
      var r = RCV[b.getAttribute('data-rx')];
      act('Cancel this entry?', '<p class="muted">' + esc(r.title) + ', ' + metres(r.metres) + ' from ' + esc(r.supplier) + ' comes back out of stock. The entry stays in the list, marked as cancelled.</p>' + field('Reason', 'reason', '', 'required maxlength="200" placeholder="e.g. Entered twice"'), 'Cancel entry', function (v) {
        return api('/receiving/' + r.id + '/cancel', { method: 'POST', body: v }).then(function () { toast('Entry cancelled.', 'ok'); H.reload(); });
      }, 'danger', 'Go back');
    }; });
  }
  var newBatch = function () { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); };
  pages.receiving = function (arg, qs) {
    var R = H.getRange(qs);
    return api('/stock/options').then(function (o) {
      var F = filterBar('receiving', qs, o);
      return api('/receiving?' + R.qs + (F.qs ? '&' + F.qs : '')).then(function (d) {
        var T = d.totals, batch = newBatch(), arts = articles(o);
        view.innerHTML = head('Fabric receiving', 'Record dyed fabric as it arrives. Stock goes up straight away.') +
          '<form class="card" id="rcv"><div class="rcv-g"><div><h3>1. Where is it from?</h3><div class="pick">' + ['dyeing', 'vendor'].map(function (t) { return '<label class="check"><input type="radio" name="t" value="' + t + '"' + (t === 'dyeing' ? ' checked' : '') + '> ' + TYPE[t] + '</label>'; }).join('') + '</div><div id="sup"></div>' +
          field('Date received', 'received_on', H.pkToday(), 'type="date" required max="' + H.pkToday() + '"') + (o.costs ? '<div id="cost"></div>' : '') + field('Invoice, delivery number or note', 'ref', '', 'maxlength="300" placeholder="Optional"') + '</div>' +
          '<div><h3>2. What came in?</h3>' + select('Article', 'article', arts, arts.indexOf('F16') >= 0 && F.f.article === '' ? 'F16' : F.f.article || arts[0]) + '<div id="cols"></div></div></div>' +
          '<div class="rcv-t"><span id="tot" aria-live="polite"></span><button class="blue big-btn" data-busy="Saving…">Receive fabric</button></div><p class="err" role="alert"></p></form>' +
          section('Received', dl(BASE + '/receiving?' + R.qs + (F.qs ? '&' + F.qs : '') + '&format=csv')) + H.rangeBar('receiving', R) + F.html +
          '<div class="kpis">' + kpi('Received', metres(T.metres), { hero: 1, sub: 'B ' + metres(T.b_m) + ' · defective ' + metres(T.d_m) }) + kpi('From dyeing units', metres(T.dyeing_m), { sub: o.costs ? 'Dyeing cost ' + money(T.dyeing_cost) : '' }) + kpi('From vendors', metres(T.vendor_m), { sub: o.costs ? 'Purchases ' + money(T.vendor_cost) : '' }) + (o.costs && T.no_cost_m ? kpi('No cost yet', metres(T.no_cost_m), { alert: 1, sub: 'Use Edit cost when the bill comes' }) : '') + '</div>' +
          '<div style="margin-top:16px">' + receiptTable(d.rows, o.costs) + '</div>';
        bindFilters('receiving'); bindReceipts();
        var f = $('#rcv'), type = function () { return $('input[name=t]:checked', f).value; };
        var total = function () { var m = $$('[data-m],[data-b],[data-d]', f).reduce(function (t, i) { return t + num(i.value); }, 0), c = f.cost_per_m ? num(f.cost_per_m.value) : 0; $('#tot').innerHTML = '<b>' + metres(m) + '</b>' + (c ? ' × ' + rate(c) + ' = <b>' + money(m * c) + '</b>' : ''); };
        var drawType = function () {
          var t = type(), list = o.suppliers.filter(function (s) { return s.type === t && s.active; }), low = TYPE[t].toLowerCase();
          $('#sup').innerHTML = (list.length ? select(TYPE[t], 'supplier_id', list.map(function (s) { return [s.id, s.name]; }).concat([['', '+ New ' + low]]), list[0].id) : '') + '<div id="newsup"' + (list.length ? ' hidden' : '') + '>' + field('Name of the ' + low, 'supplier_name', '', 'maxlength="80" placeholder="Saved to your list for next time"') + '</div>';
          if (f.supplier_id) f.supplier_id.onchange = function () { $('#newsup').hidden = !!f.supplier_id.value; if (!f.supplier_id.value) f.supplier_name.focus(); };
          if ($('#cost')) $('#cost').innerHTML = t === 'dyeing' ? '<div class="row2">' + field('Dyeing cost a metre, PKR', 'cost_per_m', '', 'inputmode="decimal" autocomplete="off" placeholder="e.g. 85"', 'What the unit charges. Can be added later.') + field('Greige fabric cost a metre, PKR', 'fabric_cost_per_m', '', 'inputmode="decimal" autocomplete="off" placeholder="e.g. 290"', 'What the undyed fabric cost you. Values the stock; not counted as a new purchase.') + '</div>' : field('Purchase price a metre, PKR', 'cost_per_m', '', 'inputmode="decimal" autocomplete="off" placeholder="e.g. 475"', 'Can be added later when the bill comes.');
          total();
        };
        var drawCols = function () {
          var box = function (k, p, l) { return '<td><input data-' + k + '="' + p.id + '" inputmode="decimal" autocomplete="off" aria-label="Metres of ' + esc(p.colour) + ' received, ' + l + '"></td>'; };
          $('#cols').innerHTML = '<table class="cols"><thead><tr><th>Colour</th><th>A quality</th><th>B quality</th><th>Defective</th></tr></thead><tbody>' + o.products.filter(function (p) { return p.article === f.article.value; }).map(function (p) { return '<tr><td>' + sw(p.colour_hex) + esc(p.colour) + '</td>' + box('m', p, 'A quality') + box('b', p, 'B quality') + box('d', p, 'defective') + '</tr>'; }).join('') + '</tbody></table><p class="muted small">Metres. Leave a box empty if there is none. Only A quality goes on sale.</p>'; total();
        };
        $$('input[name=t]', f).forEach(function (i) { i.onchange = drawType; });
        f.article.onchange = drawCols; f.oninput = total; drawType(); drawCols();
        bind(f, function (v) {
          return api('/receiving', { method: 'POST', body: { batch: batch, type: type(), supplier_id: v.supplier_id || null, supplier_name: v.supplier_name, received_on: v.received_on, cost_per_m: v.cost_per_m, fabric_cost_per_m: v.fabric_cost_per_m, ref: v.ref, lines: $$('[data-m]', f).map(function (i) { var id = i.getAttribute('data-m'); return { product_id: Number(id), metres: i.value.trim(), metres_b: $('[data-b="' + id + '"]', f).value.trim(), metres_d: $('[data-d="' + id + '"]', f).value.trim() }; }).filter(function (l) { return l.metres || l.metres_b || l.metres_d; }) } });
        }, function (r) { toast(r.repeat ? 'This entry was already saved.' : metres(r.metres) + ' received from ' + r.supplier + '.', 'ok'); H.reload(); });
      });
    });
  };

  /* ================= STOCK ISSUANCE ================= */
  pages.issue = function (arg, qs) {
    var R = H.getRange(qs);
    return api('/stock/options').then(function (o) {
      var F = filterBar('issue', qs, o);
      return api('/issue?' + R.qs + (F.qs ? '&' + F.qs : '')).then(function (d) {
        var S = function (fn) { return d.rows.filter(fn).reduce(function (t, r) { return t + r.metres; }, 0); }, sale = function (r) { return ['sale', 'release', 'return'].indexOf(r.kind) >= 0; };
        var stocked = o.products.filter(function (p) { return p.stock_m > 0 || p.b > 0 || p.d > 0; }), arts = articles({ products: stocked });
        view.innerHTML = head('Stock issuance', 'Fabric going out. Sales, refunds and bespoke orders are recorded by themselves; enter only the rest here.') +
          '<form class="card" id="iss"><h3>Issue fabric</h3>' + (stocked.length ? '<div class="row3">' + select('Article', 'article', arts, arts[0]) + '<label>Colour<select name="product_id"></select></label>' + select('Reason', 'reason', o.reasons.map(function (r) { return [r.id, r.label]; }), 'sample') + '</div><div id="from"></div><div class="row3">' + '<label>Quality<select name="grade"></select></label>' + field('Metres', 'metres', '', 'required inputmode="decimal" autocomplete="off" placeholder="e.g. 2.5"') + field('Note', 'note', '', 'maxlength="300" placeholder="Who took it, or what happened"') + '</div><p class="err" role="alert"></p><button class="blue">Issue fabric</button>' : empty('No fabric in stock', 'Receive fabric first.', 'box', '<a class="btn blue small" href="#/receiving">Fabric receiving</a>')) + '</form>' +
          section('Going out', dl(BASE + '/issue?' + R.qs + (F.qs ? '&' + F.qs : '') + '&format=csv')) + H.rangeBar('issue', R) + F.html +
          '<div class="kpis">' + kpi('Sold, after returns', metres(S(sale)), { hero: 1 }) + kpi('Issued by hand', metres(S(function (r) { return !sale(r) && r.reason !== 'count'; }))) + kpi('Corrections', metres(-S(function (r) { return r.reason === 'count'; })), { sub: 'After measuring the shelf' }) + '</div>' +
          '<div class="card flush" style="margin-top:16px">' + (d.rows.length ? '<div class="tbl"><table><thead><tr><th>When</th><th>Fabric</th><th>Quality</th><th>Reason</th><th class="num">Metres</th><th>Supplier</th><th>Note</th><th>By</th></tr></thead><tbody>' + d.rows.map(function (r) {
            return '<tr' + (r.order_id && can('orders') ? ' class="click" data-go="#/orders/' + r.order_id + '"' : '') + '><td class="nowrap">' + when(r.at) + '</td><td>' + sw(r.colour_hex) + esc(r.title) + '</td><td class="nowrap">' + GRADE[r.grade] + '</td><td>' + esc(what(r)) + (r.ref ? '<span class="sub">' + esc(r.ref) + '</span>' : '') + '</td><td class="num">' + (r.metres < 0 ? 'back +' + metres(-r.metres) : metres(r.metres)) + '</td><td>' + esc(r.supplier || '—') + '</td><td class="muted small">' + esc(r.note) + '</td><td>' + esc(r.user) + '</td></tr>';
          }).join('') + '</tbody></table></div>' : empty('Nothing went out in these dates', '', 'list')) + '</div>';
        bindFilters('issue');
        var f = $('#iss'); if (!f.reason) return;
        var from = function () {
          var box = $('#from'); if (f.reason.value !== 'supplier_return') { box.innerHTML = ''; return; }
          var id = f.product_id.value; box.innerHTML = '<p class="muted small">Loading deliveries…</p>';
          api('/stock/' + id).then(function (s) { if (f.product_id.value !== id || f.reason.value !== 'supplier_return') return; var l = s.receipts.filter(function (r) { return !r.voided_at && (f.grade.value === 'A' ? r.metres_left : f.grade.value === 'B' ? r.metres_b : r.metres_d) > 0; }); box.innerHTML = l.length ? select('Which delivery is going back?', 'receipt_id', l.map(function (r) { return [r.id, r.supplier + ', ' + date(r.received_on) + ' (' + (f.grade.value === 'A' ? metres(r.metres_left) + ' left' : metres(f.grade.value === 'B' ? r.metres_b : r.metres_d) + ' received') + ')']; }), l[0].id) : '<p class="err">No delivery of this colour is left to return.</p>'; }).catch(H.fail);
        };
        var cols = function () { f.product_id.innerHTML = stocked.filter(function (p) { return p.article === f.article.value; }).map(function (p) { return '<option value="' + p.id + '">' + esc(p.colour) + '</option>'; }).join(''); grades(); };
        var grades = function () { var p = stocked.filter(function (x) { return String(x.id) === f.product_id.value; })[0]; f.grade.innerHTML = [['A', p.stock_m], ['B', p.b], ['D', p.d]].filter(function (g) { return g[1] > 0; }).map(function (g) { return '<option value="' + g[0] + '">' + GRADE[g[0]] + ' (' + metres(g[1]) + ')</option>'; }).join(''); from(); };
        f.article.onchange = cols; f.product_id.onchange = grades; f.grade.onchange = from; f.reason.onchange = from; cols();
        bind(f, function (v) { return api('/issue', { method: 'POST', body: v }); }, function (r) { toast('Issued. ' + metres(r.left) + ' left.', 'ok'); H.reload(); });
      });
    });
  };

  /* ================= SUPPLIERS & DYEING UNITS ================= */
  pages.suppliers = function (arg) {
    if (/^\d+$/.test(arg)) return api('/suppliers/' + arg).then(function (d) {
      var s = d.supplier, T = d.totals;
      view.innerHTML = head(esc(s.name), TYPE[s.type] + (s.phone ? ' · ' + esc(s.phone) : '') + (s.active ? '' : ' · no longer used'), '<div class="actions"><button type="button" class="ghost small" id="sed">Edit</button><a class="btn ghost small" href="#/suppliers">All suppliers</a></div>') +
        '<div class="kpis">' + kpi('Received', metres(T.metres), { hero: 1 }) + (d.costs ? kpi(s.type === 'dyeing' ? 'Dyeing cost' : 'Purchases', money(s.type === 'dyeing' ? T.dyeing_cost : T.vendor_cost), { sub: T.no_cost_m ? metres(T.no_cost_m) + ' has no cost yet' : '' }) : '') + '</div>' + section('Receiving history', dl(BASE + '/suppliers/' + s.id + '?format=csv')) + receiptTable(d.rows, d.costs);
      bindReceipts();
      $('#sed').onclick = function () { act('Edit ' + esc(s.name), field('Name', 'name', s.name, 'required maxlength="80"') + field('Phone', 'phone', s.phone, 'maxlength="30"') + field('Note', 'note', s.note, 'maxlength="300"') + '<label class="check"><input type="checkbox" name="active"' + (s.active ? ' checked' : '') + '> Show in Fabric receiving</label>', 'Save', function (v) { return api('/suppliers/' + s.id, { method: 'PUT', body: v }).then(function () { toast('Saved.', 'ok'); H.reload(); }); }); };
    });
    return api('/suppliers').then(function (d) {
      var table = function (t) {
        var l = d.suppliers.filter(function (s) { return s.type === t; });
        return section(t === 'dyeing' ? 'Dyeing units' : 'External vendors') + '<div class="card flush">' + (l.length ? '<div class="tbl"><table><thead><tr>' + sth('Name') + sth('Deliveries', 'n', 'num') + sth('Metres received', 'n', 'num') + sth('Returned', 'n', 'num') + (d.costs ? sth(t === 'dyeing' ? 'Dyeing cost' : 'Purchases', 'n', 'num') : '') + sth('Last delivery') + '</tr></thead><tbody>' + l.map(function (s) {
          return '<tr class="click" data-go="#/suppliers/' + s.id + '"><td><b>' + esc(s.name) + '</b>' + (s.phone || !s.active ? '<span class="sub">' + esc(s.phone) + (s.active ? '' : ' no longer used') + '</span>' : '') + '</td><td class="num"' + dv(s.deliveries) + '>' + n0(s.deliveries) + '</td><td class="num"' + dv(s.metres) + '>' + metres(s.metres) + '</td><td class="num"' + dv(s.returned) + '>' + (s.returned ? metres(s.returned) : '—') + '</td>' + (d.costs ? '<td class="num"' + dv(s.cost) + '>' + money(s.cost) + (s.uncosted_m ? '<span class="sub">' + metres(s.uncosted_m) + ' has no cost yet</span>' : '') + '</td>' : '') + '<td class="nowrap"' + dv(s.last) + '>' + date(s.last) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : empty(t === 'dyeing' ? 'No dyeing units yet' : 'No vendors yet', 'Add one here, or type a new name in Fabric receiving.', 'truck')) + '</div>';
      };
      view.innerHTML = head('Suppliers & dyeing units', 'Open one to see everything received from it.', '<button type="button" class="blue" id="sadd">' + icon('plus') + 'Add</button>') + table('dyeing') + table('vendor');
      $('#sadd').onclick = function () { act('Add a supplier', select('Type', 'type', [['dyeing', 'Dyeing unit'], ['vendor', 'External vendor']], 'dyeing') + field('Name', 'name', '', 'required maxlength="80"') + field('Phone', 'phone', '', 'maxlength="30" placeholder="Optional"'), 'Add', function (v) { return api('/suppliers', { method: 'POST', body: v }).then(function () { toast(v.name + ' added.', 'ok'); H.reload(); }); }); };
    });
  };

  /* ================= INVENTORY REPORTS ================= */
  pages['stock-report'] = function (arg, qs) {
    var R = H.getRange(qs);
    return api('/stock/options').then(function (o) {
      var F = filterBar('stock-report', qs, o), all = R.qs + (F.qs ? '&' + F.qs : '');
      return api('/stock/report?' + all).then(function (d) {
        var T = d.received, L = d.rows, sum = function (k) { return L.reduce(function (t, r) { return t + (r[k] || 0); }, 0); }, cols = ['opening', 'received', 'sold', 'issued', 'adjusted', 'closing', 'b', 'd'];
        view.innerHTML = head('Inventory reports', 'What came in, what went out and what is left.', H.rangeBar('stock-report', R)) + F.html +
          '<div class="kpis">' + kpi('Received', metres(T.metres), { hero: 1, sub: 'B ' + metres(T.b_m) + ' · defective ' + metres(T.d_m) }) + kpi('Through dyeing units', metres(T.dyeing_m), { sub: o.costs ? 'Dyeing cost ' + money(T.dyeing_cost) : '' }) + kpi('Bought from vendors', metres(T.vendor_m), { sub: o.costs ? 'Purchases ' + money(T.vendor_cost) : '' }) + (o.costs ? kpi('Average cost a metre', rate(T.avg_cost), { tip: 'Of fabric received in these dates: vendor price, or dyeing cost plus greige cost.' }) + kpi('A quality value now', money(sum('value')), { sub: sum('off_value') ? 'B and defective ' + money(sum('off_value')) : metres(sum('now')) + ' in stock today' }) : '') + '</div>' +
          (o.costs && T.no_fabric_cost_m ? '<div class="card note-c"><p>' + metres(T.no_fabric_cost_m) + ' from dyeing units has no greige cost, so its value counts dyeing only. Use Edit cost in Fabric receiving.</p></div>' : '') +
          '<div class="card flush" style="margin-top:16px"><div class="card-h"><h3>A quality movement, by article and colour</h3>' + dl(BASE + '/stock/report?' + all + '&format=csv') + '</div>' + (L.length ? '<div class="tbl"><table><thead><tr>' + sth('Fabric') + ['Opening', 'Received', 'Sold', 'Issued', 'Corrections', 'Closing', 'B now', 'Defective now'].map(function (h) { return sth(h, 'n', 'num'); }).join('') + (o.costs ? sth('Value now', 'n', 'num') : '') + '</tr></thead><tbody>' + L.map(function (r) {
            return '<tr class="click" data-go="#/stock/' + r.id + '"><td>' + sw(r.colour_hex) + '<b>' + esc(r.title) + '</b></td>' + cols.map(function (k) { return '<td class="num"' + dv(r[k]) + '>' + (k === 'closing' ? '<b>' + metres(r[k]) + '</b>' : r[k] ? metres(r[k]) : '—') + '</td>'; }).join('') + (o.costs ? '<td class="num"' + dv(r.value) + '>' + money(r.value) + (r.avg_cost == null ? '' : '<span class="sub">' + rate(r.avg_cost) + ' a metre</span>') + '</td>' : '') + '</tr>';
          }).join('') + '</tbody><tfoot><tr><th>Total</th>' + cols.map(function (k) { return '<th class="num">' + metres(sum(k)) + '</th>'; }).join('') + (o.costs ? '<th class="num">' + money(sum('value')) + '</th>' : '') + '</tr></tfoot></table></div>' : empty('No stock movement yet', 'It fills as fabric is received and sold.', 'list')) + '</div>';
        bindFilters('stock-report');
      });
    });
  };

  /* ================= PROFIT & LOSS ================= */
  pages.pnl = function (arg, qs) {
    var R = H.getRange(qs);
    return api('/stock/options').then(function (o) {
      var F = filterBar('pnl', qs, o), all = R.qs + (F.qs ? '&' + F.qs : '');
      return api('/pnl?' + all).then(function (d) {
        var T = d.received, line = function (l, v, cls) { return '<dt' + (cls ? ' class="' + cls + '"' : '') + '>' + l + '</dt><dd' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</dd>'; }, minus = function (n) { return n ? money(-n) : money(0); };
        var table = function (title, rows) { return '<div class="card flush"><div class="card-h"><h3>' + title + '</h3></div>' + (rows.length ? '<div class="tbl"><table><thead><tr>' + sth('Name') + sth('Sold', 'n', 'num') + sth('Revenue', 'n', 'num') + sth('Fabric cost', 'n', 'num') + sth('Gross profit', 'n', 'num') + sth('Margin', 'n', 'num') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr><td><b>' + esc(r.name) + '</b>' + (r.type ? '<span class="sub">' + TYPE[r.type] + '</span>' : '') + (r.uncosted_m > 0 ? '<span class="sub">' + metres(r.uncosted_m) + ' has no cost</span>' : '') + '</td><td class="num"' + dv(r.metres) + '>' + metres(r.metres) + '</td><td class="num"' + dv(r.revenue) + '>' + money(r.revenue) + '</td><td class="num"' + dv(r.cost) + '>' + money(r.cost) + '</td><td class="num"' + dv(r.profit) + '><b>' + money(r.profit) + '</b></td><td class="num"' + dv(r.margin) + '>' + (r.margin == null ? '—' : r.margin + '%') + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('No sales in these dates', '', 'chart')) + '</div>'; };
        var warn = [];
        if (d.uncosted_m > 0) warn.push(metres(d.uncosted_m) + ' sold with no cost recorded, so profit is shown too high. Add the cost in Fabric receiving.');
        if (T.no_fabric_cost_m) warn.push(metres(T.no_fabric_cost_m) + ' from dyeing units has no greige cost, so its cost counts dyeing only.');
        if (d.bills.length) warn.push('Left out of expenses, because fabric and dyeing cost is already in “Cost of fabric sold”: ' + d.bills.map(function (b) { return esc(b.category) + ' ' + money(b.amount); }).join(', ') + '.');
        if (d.waiting) warn.push(d.waiting.orders + (d.waiting.orders === 1 ? ' reservation' : ' reservations') + ' worth ' + money(d.waiting.total) + ' not confirmed or paid yet, so not counted.');
        view.innerHTML = head('Profit & loss', 'Sales minus what the sold fabric cost, minus losses and expenses.', H.rangeBar('pnl', R)) + F.html +
          (warn.length ? '<div class="card note-c"><ul>' + warn.map(function (w) { return '<li>' + w + '</li>'; }).join('') + '</ul></div>' : '') +
          '<div class="kpis">' + kpi(d.filtered ? 'Profit on this fabric' : 'Net profit', money(d.net), { hero: 1 }) + kpi('Fabric sales', money(d.revenue), { sub: metres(d.metres) + ' sold' }) + kpi('Gross profit', money(d.gross), { sub: d.margin == null ? '' : d.margin + '% margin' }) + kpi('A quality left, at cost', money(d.stock_value), { sub: metres(d.stock_m) + (d.off.b || d.off.d ? '. B and defective: ' + metres(d.off.b + d.off.d) + ', ' + money(d.off.value) : '') }) + '</div>' +
          '<div class="grid2" style="margin-top:16px"><div class="card"><h3>Profit & loss</h3><dl class="kv">' + line('Fabric sales, after discounts and refunds', money(d.revenue)) + line('Cost of fabric sold', minus(d.cost)) + line('Gross profit', money(d.gross), 'total') + d.loss_lines.map(function (l) { return line(lossName(l.reason) + ' (' + metres(l.metres) + ')', minus(l.cost)); }).join('') + (d.filtered ? '' : line('Tailoring charges', money(d.tailoring)) + line('Delivery charges', money(d.delivery)) + d.expenses.map(function (e) { return line(esc(e.category), minus(e.amount)); }).join('')) + line(d.filtered ? 'Profit on this fabric' : 'Net profit', money(d.net), 'total') + '</dl>' + (d.filtered ? '<p class="muted small">Expenses, delivery and tailoring belong to the whole shop, so they show only without filters.</p>' : '') + '</div>' +
          '<div class="card"><h3>Fabric received in these dates</h3><dl class="kv">' + line('Bought from external vendors', metres(T.vendor_m)) + line('Purchases', money(T.vendor_cost)) + line('Through dyeing units', metres(T.dyeing_m)) + line('Dyeing cost', money(T.dyeing_cost)) + line('Total purchases and dyeing', money(T.vendor_cost + T.dyeing_cost), 'total') + line('Greige value in dyed fabric', money(T.greige_value)) + line('Average cost a metre', rate(T.avg_cost)) + '</dl><p class="muted small">Greige value is shown for information: it was paid when the greige was bought, so it is not a new purchase. Fabric still in stock is not a cost until it is sold.</p></div></div>' +
          table('By article', d.articles) + table('By colour', d.colours) + table('By supplier and dyeing unit', d.suppliers) + '<p>' + dl(BASE + '/pnl?' + all + '&format=csv', 'Export colours') + '</p>';
        bindFilters('pnl');
      });
    });
  };

  pages.inventory = function (arg) { location.replace('#/stock' + (/^\d+$/.test(arg) ? '/' + arg : '')); return Promise.resolve(); };   // old links and notifications
});
