/* ENZO measurement studio: technical drawings of a men's shalwar kameez with a clickable marker
   for every measurement. Used by the account pages. No outside code.
   Drawings are plain SVG in a 320 x 460 box (shalwar side view: 220 x 460). Colours: ink, navy, white only. */

const NS = 'http://www.w3.org/2000/svg';
const IN_CM = 2.54;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- the garments ---------- */
// Kameez, front: band collar, front placket, set-in sleeves, straight body, side slits, gently rounded hem.
const KAMEEZ_FRONT = `
<path class="g-fill" d="M138 46 Q160 54 182 46 L232 62 Q252 96 268 150 L282 230 L256 238 L238 160 L222 132 L220 330 L222 418 Q190 430 160 430 Q130 430 98 418 L100 330 L98 132 L82 160 L64 238 L38 230 L52 150 Q68 96 88 62 Z"/>
<path class="g-line" d="M138 46 Q160 54 182 46 L232 62 Q252 96 268 150 L282 230 L256 238 L238 160 L222 132 L220 330 L222 418 Q190 430 160 430 Q130 430 98 418 L100 330 L98 132 L82 160 L64 238 L38 230 L52 150 Q68 96 88 62 Z"/>
<path class="g-line" d="M138 46 L138 34 Q160 30 182 34 L182 46"/>
<path class="g-thin" d="M138 40 Q160 37 182 40"/>
<path class="g-line" d="M154 50 L154 150 L166 150 L166 50"/>
<circle class="g-btn" cx="160" cy="70" r="2.4"/><circle class="g-btn" cx="160" cy="96" r="2.4"/><circle class="g-btn" cx="160" cy="122" r="2.4"/>
<path class="g-seam" d="M88 62 Q104 96 98 132"/><path class="g-seam" d="M232 62 Q216 96 222 132"/>
<path class="g-thin" d="M40 222 L66 229 M280 222 L254 229"/>
<path class="g-line" d="M100 330 L104 420 M220 330 L216 420"/>
<path class="g-thin" d="M120 140 L124 160 M200 140 L196 160"/>
<path class="g-seam" d="M228 210 L244 210 L244 232 L228 232"/>`;
// Kameez, back: plain back, shoulder line, back collar.
const KAMEEZ_BACK = `
<path class="g-fill" d="M138 42 Q160 48 182 42 L232 62 Q252 96 268 150 L282 230 L256 238 L238 160 L222 132 L220 330 L222 418 Q190 430 160 430 Q130 430 98 418 L100 330 L98 132 L82 160 L64 238 L38 230 L52 150 Q68 96 88 62 Z"/>
<path class="g-line" d="M138 42 Q160 48 182 42 L232 62 Q252 96 268 150 L282 230 L256 238 L238 160 L222 132 L220 330 L222 418 Q190 430 160 430 Q130 430 98 418 L100 330 L98 132 L82 160 L64 238 L38 230 L52 150 Q68 96 88 62 Z"/>
<path class="g-line" d="M138 42 L138 30 Q160 27 182 30 L182 42"/>
<path class="g-seam" d="M88 62 Q104 96 98 132"/><path class="g-seam" d="M232 62 Q216 96 222 132"/>
<path class="g-thin" d="M40 222 L66 229 M280 222 L254 229"/>
<path class="g-line" d="M100 330 L104 420 M220 330 L216 420"/>
<path class="g-seam" d="M100 62 L220 62"/>`;
// Shalwar, front: gathered waist with drawstring, full seat, low crotch, legs narrowing to ankle cuffs.
const SHALWAR_FRONT = `
<path class="g-fill" d="M72 22 L248 22 L250 40 Q286 110 270 210 Q252 320 226 404 L182 404 Q170 320 160 236 Q150 320 138 404 L94 404 Q68 320 50 210 Q34 110 70 40 Z"/>
<path class="g-line" d="M72 22 L248 22 L250 40 Q286 110 270 210 Q252 320 226 404 L182 404 Q170 320 160 236 Q150 320 138 404 L94 404 Q68 320 50 210 Q34 110 70 40 Z"/>
<path class="g-line" d="M70 40 L250 40"/>
<path class="g-thin" d="M88 24 L90 38 M106 24 L107 38 M124 24 L124 38 M196 24 L196 38 M214 24 L213 38 M232 24 L230 38"/>
<path class="g-thin" d="M150 40 Q148 56 140 64 M170 40 Q172 56 180 64"/>
<path class="g-seam" d="M160 40 L160 236"/>
<path class="g-line" d="M96 384 L138 384 M182 384 L224 384"/>
<path class="g-thin" d="M100 70 Q96 150 104 230 M220 70 Q224 150 216 230"/>`;
// Shalwar, side: front edge on the left, seat on the right, so both rises can be shown.
const SHALWAR_SIDE = `
<path class="g-fill" d="M62 22 L156 22 L160 40 Q196 100 188 168 Q180 214 118 240 Q130 330 132 404 L84 404 Q78 320 74 240 Q58 150 60 40 Z"/>
<path class="g-line" d="M62 22 L156 22 L160 40 Q196 100 188 168 Q180 214 118 240 Q130 330 132 404 L84 404 Q78 320 74 240 Q58 150 60 40 Z"/>
<path class="g-line" d="M60 40 L160 40"/>
<path class="g-line" d="M85 384 L131 384"/>
<path class="g-thin" d="M76 26 L77 38 M98 26 L98 38 M120 26 L120 38 M140 26 L140 38"/>
<text class="g-cap" x="50" y="140" transform="rotate(-90 50 140)">FRONT</text><text class="g-cap" x="204" y="120" transform="rotate(90 204 120)">BACK</text>`;

export const VIEWS = {
  kf: { label: 'Kameez · front', box: '0 0 320 460', art: KAMEEZ_FRONT },
  kb: { label: 'Kameez · back', box: '0 0 320 460', art: KAMEEZ_BACK },
  sf: { label: 'Shalwar · front', box: '0 0 320 460', art: SHALWAR_FRONT },
  ss: { label: 'Shalwar · side', box: '0 0 220 460', art: SHALWAR_SIDE }
};

/* ---------- where each measurement sits on the drawings ----------
   d: the measuring line (drawn from where the tape starts to where it ends)
   at: marker position; side: which side the label goes; around: the tape goes round the body */
export const POINTS = {
  k_length: { view: 'kf', d: 'M130 48 L130 428', at: [130, 300], side: 'l' },
  k_chest: { view: 'kf', d: 'M99 142 L221 142', at: [190, 142], side: 'r', around: 1 },
  k_waist: { view: 'kf', d: 'M99 236 L221 236', at: [190, 236], side: 'r', around: 1 },
  k_hip: { view: 'kf', d: 'M100 320 L220 320', at: [190, 320], side: 'r', around: 1 },
  k_sleeve: { view: 'kf', d: 'M232 62 Q252 96 268 150 L280 226', at: [262, 128], side: 'r' },
  k_bicep: { view: 'kf', d: 'M96 132 L71 104', at: [83, 118], side: 'l', around: 1 },
  k_armhole: { view: 'kf', d: 'M88 62 Q104 96 98 132', at: [99, 96], side: 'l', around: 1 },
  k_cuff: { view: 'kf', d: 'M38 230 L64 238', at: [50, 234], side: 'l', around: 1 },
  k_neck: { view: 'kf', d: 'M138 37 Q160 33 182 37', at: [160, 35], side: 'l', around: 1 },
  k_front_neck: { view: 'kf', d: 'M176 48 L176 150', at: [176, 104], side: 'r' },
  k_shoulder: { view: 'kb', d: 'M88 62 L232 62', at: [160, 62], side: 'r' },
  k_back_neck: { view: 'kb', d: 'M160 44 L160 62', at: [160, 53], side: 'l' },
  k_back_width: { view: 'kb', d: 'M100 104 L220 104', at: [160, 104], side: 'r' },
  s_waist: { view: 'sf', d: 'M72 30 L248 30', at: [200, 30], side: 'r', around: 1 },
  s_hip: { view: 'sf', d: 'M60 112 L262 112', at: [222, 112], side: 'r', around: 1 },
  s_length: { view: 'sf', d: 'M24 22 L24 404', at: [24, 220], side: 'l', ruler: 1 },
  s_inseam: { view: 'sf', d: 'M157 242 Q148 324 138 402', at: [153, 284], side: 'l' },
  s_outseam: { view: 'sf', d: 'M252 24 L252 40 Q288 110 272 210 Q254 320 228 402', at: [276, 250], side: 'r' },
  s_thigh: { view: 'sf', d: 'M58 254 L156 254', at: [100, 254], side: 'l', around: 1 },
  s_knee: { view: 'sf', d: 'M74 318 L152 318', at: [110, 318], side: 'l', around: 1 },
  s_bottom: { view: 'sf', d: 'M94 398 L138 398', at: [116, 398], side: 'l', around: 1 },
  s_front_rise: { view: 'ss', d: 'M116 238 Q70 220 62 40 L62 24', at: [68, 130], side: 'l' },
  s_back_rise: { view: 'ss', d: 'M120 238 Q182 214 188 168 Q196 100 158 40 L156 24', at: [188, 150], side: 'r' }
};

/* ---------- unit conversion: always from what the customer typed, so switching back and forth never drifts ---------- */
export const toUnit = (v, from, to) => from === to ? v : to === 'cm' ? Math.round(v * IN_CM * 100) / 100 : Math.round(v / IN_CM * 1000) / 1000;
const fmt = v => v == null || v === '' ? '' : String(Math.round(v * 1000) / 1000);

/* ---------- the studio ---------- */
export function studio(root, cfg, state, opts = {}) {
  // state: { unit, method, vals: {}, fit, prefs: {} }; cfg: data/measurements.json
  const F = cfg.fields, byId = Object.fromEntries(F.map(f => [f.id, f]));
  const typed = { unit: state.unit, vals: { ...state.vals } };   // what was typed, in its own unit
  let view = 'kf', sel = null;
  const readOnly = !!opts.readOnly;
  const numOf = id => F.findIndex(f => f.id === id) + 1;

  root.innerHTML = `
  <div class="st">
    <div class="st-bar">
      <div class="seg" role="tablist" aria-label="Drawing">${Object.entries(VIEWS).map(([k, v]) => `<button type="button" role="tab" data-view="${k}" aria-selected="${k === view}">${v.label}</button>`).join('')}</div>
      <div class="seg" aria-label="Unit">${['in', 'cm'].map(u => `<button type="button" data-unit="${u}" aria-pressed="${state.unit === u}">${u === 'in' ? 'Inches' : 'cm'}</button>`).join('')}</div>
    </div>
    <div class="st-main">
      <figure class="st-fig"><svg class="st-svg" viewBox="${VIEWS[view].box}" role="img" aria-label="${VIEWS[view].label} with measurement points"></svg>
        <figcaption class="muted">Tap a numbered point, or pick a measurement from the list.</figcaption></figure>
      <div class="st-panel" aria-live="polite"></div>
    </div>
    <div class="st-list">${['kameez', 'shalwar'].map(g => `<div><h3 class="st-lh">${g === 'kameez' ? 'Kameez' : 'Shalwar'}</h3><ol>${F.filter(f => f.piece === g).map(f => `
      <li data-li="${f.id}"><button type="button" class="st-pick" data-pick="${f.id}"><span class="st-n">${numOf(f.id)}</span>${esc(f.label)}</button>
      <label class="st-in"><span class="sr">${esc(f.label)} in ${state.unit === 'cm' ? 'centimetres' : 'inches'}</span><input type="number" inputmode="decimal" step="any" min="0" data-val="${f.id}" value="${fmt(state.vals[f.id])}"${readOnly ? ' readonly' : ''}><span class="st-u">${state.unit}</span></label></li>`).join('')}</ol></div>`).join('')}
    </div>
  </div>`;
  const svg = root.querySelector('.st-svg'), panel = root.querySelector('.st-panel');

  const G = 128;   // label margin on each side of the drawing (wide screens)
  function draw() {
    const v = VIEWS[view], wide = root.clientWidth >= 760;
    const [, , W, Hh] = v.box.split(' ').map(Number);
    svg.setAttribute('viewBox', wide ? `${-G} 0 ${W + 2 * G} ${Hh}` : v.box);
    svg.setAttribute('aria-label', v.label + ' with measurement points');
    // two passes: every measuring line first, then every numbered point on top, so no line can cover a point
    let lines = '', dots = '';
    for (const [id, p] of Object.entries(POINTS)) {
      if (p.view !== view) continue;
      const on = sel === id, f = byId[id], val = state.vals[id], cls = `mk${on ? ' on' : ''}${val != null ? ' has' : ''}`;
      const [x, y] = p.at;
      lines += `<g class="${cls}" data-mk="${id}"><path class="mk-hit" d="${p.d}"/><path class="mk-line${p.around ? ' around' : ''}" d="${p.d}"/>${on ? `<path class="mk-run" d="${p.d}"/>` : ''}
        ${p.ruler ? `<path class="mk-tick" d="${p.d.replace(/M(\d+) (\d+) L(\d+) (\d+)/, (m, a2, b2, c2, d2) => `M${+a2 - 6} ${b2} L${+a2 + 6} ${b2} M${+c2 - 6} ${d2} L${+c2 + 6} ${d2}`)}"/>` : ''}</g>`;
      let label = '';
      if (wide) {   // label in the margin, joined to its point by a leader line (positions settled below)
        const left = p.side === 'l', lx = left ? -G + 4 : W + G - 4;
        label = `<path class="mk-lead" data-x="${x}" data-y="${y}" d=""/><text class="mk-lab" data-side="${left ? 'l' : 'r'}" x="${lx}" y="${y}" text-anchor="${left ? 'start' : 'end'}">${esc(f.label)}</text>${val != null ? `<text class="mk-val" x="${lx}" y="${y + 16}" text-anchor="${left ? 'start' : 'end'}">${fmt(val)} ${state.unit}</text>` : ''}`;
      } else if (on) {   // phone: only the chosen point is labelled, just above it, with a white halo
        const tx = Math.min(Math.max(x, 70), W - 70);
        label = `<text class="mk-lab halo" x="${tx}" y="${y - 18}" text-anchor="middle">${esc(f.label)}${val != null ? ' · ' + fmt(val) + ' ' + state.unit : ''}</text>`;
      }
      dots += `<g class="${cls}" data-mk="${id}" tabindex="0" role="button" aria-label="${numOf(id)}. ${esc(f.label)}${val != null ? ', ' + fmt(val) + ' ' + state.unit : ''}">${label}
        <circle class="mk-dot" cx="${x}" cy="${y}" r="11"/><text class="mk-n" x="${x}" y="${y + 4}" text-anchor="middle">${numOf(id)}</text></g>`;
    }
    svg.innerHTML = v.art + lines + dots;
    if (wide) {
      // spread labels on each side so they never touch, then draw each leader from its point to its label
      for (const side of ['l', 'r']) {
        const labs = [...svg.querySelectorAll(`.mk-lab[data-side="${side}"]`)].sort((p1, p2) => p1.getAttribute('y') - p2.getAttribute('y'));
        let last = -99;
        labs.forEach(t => {
          let y = Math.max(+t.getAttribute('y'), last + 36, 16); last = y;
          t.setAttribute('y', y);
          const g = t.parentNode, val = g.querySelector('.mk-val'), lead = g.querySelector('.mk-lead');
          if (val) val.setAttribute('y', y + 16);
          const w = t.getComputedTextLength ? t.getComputedTextLength() : 90, x0 = +lead.dataset.x, y0 = +lead.dataset.y;
          const edge = side === 'l' ? -G + 4 + w + 6 : W + G - 4 - w - 6, elbow = side === 'l' ? Math.min(-6, x0 - 16) : Math.max(W + 6, x0 + 16);
          lead.setAttribute('d', `M${edge} ${y - 4} L${elbow} ${y - 4} L${x0} ${y0}`);
        });
      }
    }
    root.querySelectorAll('[data-view]').forEach(b2 => b2.setAttribute('aria-selected', b2.dataset.view === view));
  }

  function select(id, focus) {
    sel = id;
    const f = byId[id], p = POINTS[id];
    if (p.view !== view) view = p.view;
    const how = f[state.method === 'garment' ? 'garment' : 'body'];
    const v = state.vals[id];
    panel.innerHTML = `<p class="eyebrow">${numOf(id)} of ${F.length} · ${f.piece === 'kameez' ? 'Kameez' : 'Shalwar'} · ${p.around ? 'around the body' : f.type === 'across' ? 'straight across' : 'length'}</p>
      <h3 class="st-name">${esc(f.label)}</h3>
      <ol class="st-how"><li><b>Start</b>${esc(how.start)}</li><li><b>End</b>${esc(how.end)}</li><li><b>Tape</b>${esc(how.tape)}</li>${how.posture ? `<li><b>Stand</b>${esc(how.posture)}</li>` : ''}</ol>
      ${id === 's_inseam' ? '<p class="st-warn">Inseam runs down the <b>inside</b> of the leg, from the crotch to the ankle. It is shorter than the shalwar length and the outseam, which start at the waist.</p>' : ''}
      ${id === 's_length' ? '<p class="st-warn">Full length from the top of the waist to the hem. Not the inseam.</p>' : ''}
      <label class="st-big"><span>${esc(f.label)}</span><span class="st-row"><input type="number" inputmode="decimal" step="any" min="0" data-big="${id}" value="${fmt(v)}"${readOnly ? ' readonly' : ''}><b>${state.unit === 'cm' ? 'cm' : 'inches'}</b></span></label>
      <p class="err" data-err="${id}" role="alert"></p>
      <div class="st-nav"><button type="button" class="btn ghost" data-step="-1">Previous</button><button type="button" class="btn" data-step="1">${numOf(id) === F.length ? 'Done' : 'Next'}</button></div>`;
    draw();
    root.querySelectorAll('[data-li]').forEach(li => li.classList.toggle('on', li.dataset.li === id));
    const big = panel.querySelector('[data-big]');
    if (focus && big && !readOnly && matchMedia('(min-width: 760px)').matches) big.focus({ preventScroll: true });
    check(id);
  }

  function check(id) {
    const f = byId[id], v = state.vals[id], e = root.querySelector(`[data-err="${id}"]`), inp = root.querySelectorAll(`[data-val="${id}"], [data-big="${id}"]`);
    let msg = '';
    if (v != null) {
      const inch = state.unit === 'cm' ? v / IN_CM : v;
      if (!(inch >= f.min && inch <= f.max)) msg = `That looks mistyped. ${f.label} is usually between ${toUnit(f.min, 'in', state.unit)} and ${toUnit(f.max, 'in', state.unit)} ${state.unit}.`;
    }
    if (e) e.textContent = msg;
    inp.forEach(i => i.setAttribute('aria-invalid', msg ? 'true' : 'false'));
    return !msg;
  }

  function setVal(id, raw) {
    const n = raw === '' ? null : Number(raw);
    if (n == null || !Number.isFinite(n)) delete state.vals[id]; else state.vals[id] = n;
    // a typed value becomes the new original, in the unit it was typed in
    if (state.unit === typed.unit) { if (n == null) delete typed.vals[id]; else typed.vals[id] = n; }
    else { typed.unit = state.unit; typed.vals = { ...state.vals }; }
    root.querySelectorAll(`[data-val="${id}"]`).forEach(i => { if (document.activeElement !== i) i.value = fmt(state.vals[id]); });
    const big = panel.querySelector(`[data-big="${id}"]`); if (big && document.activeElement !== big) big.value = fmt(state.vals[id]);
    check(id); draw(); if (opts.onChange) opts.onChange(state);
  }

  function setUnit(u) {
    if (u === state.unit) return;
    state.vals = {};
    for (const [k, v] of Object.entries(typed.vals)) state.vals[k] = toUnit(v, typed.unit, u);
    state.unit = u;
    root.querySelectorAll('[data-unit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.unit === u));
    root.querySelectorAll('.st-u').forEach(s => { s.textContent = u; });
    root.querySelectorAll('[data-val]').forEach(i => { i.value = fmt(state.vals[i.dataset.val]); });
    if (sel) select(sel); else draw();
    if (opts.onChange) opts.onChange(state);
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('[data-view],[data-unit],[data-mk],[data-pick],[data-step]');
    if (!t) return;
    if (t.dataset.view) { view = t.dataset.view; sel = null; panel.innerHTML = ''; draw(); }
    else if (t.dataset.unit) setUnit(t.dataset.unit);
    else if (t.dataset.mk) select(t.dataset.mk, true);
    else if (t.dataset.pick) { select(t.dataset.pick, true); root.querySelector('.st-fig').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (t.dataset.step) {
      const i = F.findIndex(f => f.id === sel) + Number(t.dataset.step);
      if (i >= 0 && i < F.length) select(F[i].id, true); else if (i >= F.length && opts.onDone) opts.onDone();
    }
  });
  root.addEventListener('keydown', e => { const g = e.target.closest('[data-mk]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(g.dataset.mk, true); } });
  root.addEventListener('input', e => { const id = e.target.dataset.val || e.target.dataset.big; if (id && !readOnly) setVal(id, e.target.value); });
  // phones fire "resize" while scrolling (the address bar hides); redraw only when the width really changes
  let lastW = root.clientWidth, rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (root.isConnected && root.clientWidth !== lastW) { lastW = root.clientWidth; draw(); } }, 150); });

  draw();
  if (opts.start) select(opts.start);
  return {
    state, setMethod(m) { state.method = m; if (sel) select(sel); },
    valid: () => F.every(f => check(f.id)),
    filled: () => F.filter(f => state.vals[f.id] != null).length,
    total: F.length
  };
}

/* ---------- collar and sleeve drawings for the design gallery ---------- */
const ART = {
  collar: {
    band: '<path class="g-fill g-line" d="M20 70 Q60 50 100 70 L100 52 Q60 34 20 52 Z"/><path class="g-line" d="M60 46 L60 96"/><path class="g-line" d="M10 96 L20 70 M110 96 L100 70"/>',
    shirt: '<path class="g-fill g-line" d="M22 66 Q60 50 98 66 L98 52 Q60 38 22 52 Z"/><path class="g-fill g-line" d="M58 60 L28 50 L16 82 L46 74 Z M62 60 L92 50 L104 82 L74 74 Z"/><path class="g-line" d="M60 60 L60 100"/>',
    'band-round': '<path class="g-fill g-line" d="M24 70 Q60 54 96 70 L96 58 Q96 48 86 46 Q60 36 34 46 Q24 48 24 58 Z"/><path class="g-line" d="M60 46 L60 98"/><path class="g-line" d="M12 96 L24 70 M108 96 L96 70"/>',
    cutaway: '<path class="g-fill g-line" d="M22 70 Q60 52 98 70 L96 54 Q60 38 24 54 Z"/><path class="g-thin" d="M26 58 Q60 44 94 58"/><path class="g-line" d="M52 58 L60 98 L68 58"/><path class="g-line" d="M10 96 L22 70 M110 96 L98 70"/>',
    custom: '<path class="g-fill g-line" d="M22 70 Q60 52 98 70 L98 54 Q60 38 22 54 Z" stroke-dasharray="4 4"/><text class="g-cap" x="60" y="94" text-anchor="middle">YOUR DESIGN</text>'
  },
  sleeve: {
    straight: '<path class="g-fill g-line" d="M30 10 L90 10 L96 100 L24 100 Z"/><path class="g-line" d="M24 90 L96 90"/>',
    button: '<path class="g-fill g-line" d="M30 10 L90 10 L94 74 L26 74 Z"/><path class="g-fill g-line" d="M24 74 L96 74 L96 104 L24 104 Z"/><circle class="g-btn" cx="84" cy="89" r="3.5"/>',
    angled: '<path class="g-fill g-line" d="M30 10 L90 10 L94 70 L26 70 Z"/><path class="g-fill g-line" d="M24 70 L96 70 L96 96 L40 106 L24 98 Z"/><circle class="g-btn" cx="74" cy="84" r="3.2"/><circle class="g-btn" cx="86" cy="84" r="3.2"/>',
    contrast: '<path class="g-fill g-line" d="M30 10 L90 10 L94 74 L26 74 Z"/><path class="g-dark" d="M24 74 L96 74 L96 104 L24 104 Z"/><circle class="g-btnw" cx="84" cy="89" r="3.5"/>',
    custom: '<path class="g-fill g-line" d="M30 10 L90 10 L96 100 L24 100 Z" stroke-dasharray="4 4"/><text class="g-cap" x="60" y="60" text-anchor="middle">YOUR DESIGN</text>'
  }
};
export const designArt = d => d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" width="120" height="120">` : `<svg viewBox="0 0 120 120" aria-hidden="true">${(ART[d.kind] || {})[d.art] || ART[d.kind].custom}</svg>`;
export { NS };
