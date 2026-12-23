/* The enzolhr.com page with given content applied, for the admin's full-page preview.
   This is the same logic as tools/site-blocks.js in the enzo-platform repository (which runs when enzolhr.com is
   rebuilt), narrowed to one page and working on text instead of files. test-site-preview.mjs checks the two give the
   same page. Keep them in step: a change to one is a change to both.

   blocks: { announcement, hero, 'meta:<path>', menu, switches } as published (or as drafted, for a preview of drafts).
   orig:   content/site-originals.json from enzolhr.com: what each page had before content was applied, so a block
           that is emptied shows the page's own text again. */

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeLink = u => /^(\/[a-z0-9\-./?=&#%_]*|https:\/\/[^\s"<>]+)$/i.test(String(u || '')) ? String(u) : '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const META = {
  title: [/<title>([\s\S]*?)<\/title>/, v => '<title>' + v + '</title>'],
  description: [/<meta name="description" content="([^"]*)">/, v => '<meta name="description" content="' + v + '">'],
  og_title: [/<meta property="og:title" content="([^"]*)">/, v => '<meta property="og:title" content="' + v + '">'],
  og_description: [/<meta property="og:description" content="([^"]*)">/, v => '<meta property="og:description" content="' + v + '">'],
  tw_title: [/<meta name="twitter:title" content="([^"]*)">/, v => '<meta name="twitter:title" content="' + v + '">'],
  tw_description: [/<meta name="twitter:description" content="([^"]*)">/, v => '<meta name="twitter:description" content="' + v + '">']
};
const readFields = (html, keys) => Object.fromEntries(keys.map(k => [k, ((html.match(META[k][0]) || [])[1])]));
function writeFields(html, vals) {
  for (const [k, v] of Object.entries(vals)) if (v !== undefined && META[k][0].test(html)) html = html.replace(META[k][0], () => META[k][1](v));
  return html;
}
// one managed spot: put `want` in (or the original back when want is null); orig is copied, never changed
function manage(orig, id, current, want, write) {
  const rec = orig[id];
  if (want) { if (!same(current, want)) write(want); }
  else if (rec && same(current, rec.applied)) write(rec.original);
}

/* The menu and the home switches: the same functions as tools/site-blocks.js in enzo-platform. Keep them the same. */
export const HOME_SECTIONS = ['qualities', 'products', 'orders', 'stock', 'model', 'story', 'contact'];
export function menuParts(m) {
  const items = (m && m.items || []).filter(i => i && !i.hidden && i.label && safeLink(i.link));
  if (!items.length) return null;   // no menu set: the page keeps the partial's own
  const a = (i, cls) => '<a href="' + esc(safeLink(i.link)) + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(i.label) + '</a>';
  const cta = !m.cta_off && m.cta_text && safeLink(m.cta_link) ? { label: m.cta_text, link: m.cta_link } : null;
  return {
    menu: '\n' + items.map(i => '      ' + a(i) + '\n').join('') + '    ',
    'menu-mobile': '\n' + items.map(i => '  ' + a(i) + '\n').join('') + (cta ? '  ' + a(cta, 'btn btn-primary btn-block') + '\n' : ''),
    'menu-cta': cta ? a(cta, 'btn btn-primary header-cta') : ''
  };
}
export function switchesStyle(s) {
  const ids = HOME_SECTIONS.filter(x => s && Array.isArray(s.hide) && s.hide.includes(x));
  return ids.length ? '<style>' + ids.map(x => '#' + x).join(',') + '{display:none!important}</style>' : '';
}
/* Home page parts set in the ENZO admin: the price board (with the rows beside the banner photo and the quick-enquiry
   items), the figures under the banner, the two home photos and the section headings. Returns, for each marker on the
   home page, the markup to put in, or null to keep the page's own. photoSrc(id) gives a photo's address, or null when
   it is not there (the page then keeps its own photo). */
const WA_NUMBER = '923126418414';
const waLink = t => 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(t);
export function homeParts(blocks, photoSrc) {
  const out = {};
  const board = (blocks.board && Array.isArray(blocks.board.items) ? blocks.board.items : []).filter(i => i && i.name && i.price);
  out['home-board'] = board.length ? '\n' + board.map(i => {
    const fin = i.kind === 'finished';
    return '      <div class="hq-item" role="listitem">\n' +
      '        <div class="hq-top"><span class="hq-tag' + (fin ? ' hq-tag-f' : '') + '">' + (fin ? 'Finished' : 'Greige') + '</span>' + (i.stock ? '<span class="hq-stock">' + esc(i.stock) + '</span>' : '') + '</div>\n' +
      '        <h3>' + esc(i.name) + '</h3>\n' +
      (i.spec ? '        <p class="hq-spec">' + esc(i.spec) + '</p>\n' : '') +
      '        <p class="hq-price"><b>Rs ' + esc(i.price) + '</b><small>per metre</small></p>\n' +
      '        <div class="hq-links">\n' +
      '          <a href="#contact" class="btn btn-primary btn-sm" data-quality="' + esc(i.name) + '">Quote this quality</a>\n' +
      '          <a href="' + esc(waLink('Hi ENZO, is ' + i.name + ' available in stock?')) + '" class="hs-link" target="_blank" rel="noopener noreferrer">Check stock on WhatsApp</a>\n' +
      '        </div>\n      </div>\n';
  }).join('') : null;
  out['home-form-items'] = board.length ? board.map(i => '<option>' + esc(i.name) + '</option>').join('') : null;
  const rows = board.filter(i => i.banner).slice(0, 4);
  out['home-banner-rows'] = rows.length ? '\n' + rows.map(i => '        <a class="hx-row" href="' + esc(waLink('Hi ENZO, is ' + i.name + ' available? Please send the lot details.')) + '" target="_blank" rel="noopener noreferrer" data-track="whatsapp_cta_clicked" data-track-label="home_chip"><span><b>' + esc(i.name) + '</b>' + (i.short ? '<small>' + esc(i.short) + '</small>' : '') + '</span><em>' + esc(i.price) + '</em></a>\n').join('') : null;

  const facts = (blocks.facts && Array.isArray(blocks.facts.items) ? blocks.facts.items : []).filter(f => f && f.figure && f.label);
  out['home-facts'] = facts.length ? '\n' + facts.map(f => '    <div><b>' + esc(f.figure) + '</b><span>' + esc(f.label) + '</span></div>\n').join('') : null;

  const ph = blocks.photos || {}, img = (p, extra) => {
    const src = p && p.id ? photoSrc(p.id) : null;
    return src ? '<img src="' + esc(src) + '" alt="' + esc(p.alt || '') + '" width="' + (Number(p.w) || 1600) + '" height="' + (Number(p.h) || 1200) + '"' + extra + '>' : null;
  };
  out['home-photo-hero'] = img(ph.hero, ' fetchpriority="high"');
  out['home-photo-board'] = img(ph.board, ' loading="lazy" decoding="async"');

  const hd = blocks.headings || {};
  for (const id of HOME_SECTIONS) out['home-h-' + id] = hd[id] ? esc(hd[id]) : null;
  return out;
}

export function applyMenu(html, parts) {
  if (!parts) return html;
  for (const k of Object.keys(parts)) {
    const re = new RegExp('(<!--#' + k + '-->)[\\s\\S]*?(<!--/#' + k + '-->)');
    if (re.test(html)) html = html.replace(re, (x, o, c) => o + parts[k] + c);
  }
  return html;
}
/* The site's own menu from its partials (the build writes these when no menu is published), for a preview of going
   back to it. base is the ../ the build puts in front of links on deeper pages. */
export function ownMenuParts(header, mobile, base) {
  const take = (src, k) => ((src.match(new RegExp('<!--#' + k + '-->([\\s\\S]*?)<!--/#' + k + '-->')) || [])[1]);
  const out = { menu: take(header, 'menu'), 'menu-cta': take(header, 'menu-cta'), 'menu-mobile': take(mobile, 'menu-mobile') };
  for (const k of Object.keys(out)) { if (out[k] === undefined) return null; out[k] = out[k].replace(/\{\{BASE\}\}/g, base); }
  return out;
}

export function announcementBar(a) {
  a = a || {};
  const link = safeLink(a.link);
  return a.text ? '<style>body{padding-bottom:48px}</style><div class="enzo-announce" role="region" aria-label="Announcement" style="position:fixed;left:0;right:0;bottom:0;z-index:90;background:#1E3585;color:#fff;font-size:14px;line-height:1.4;padding:12px 16px;text-align:center">' +
    esc(a.text) + (link ? ' <a href="' + esc(link) + '" style="color:#fff;font-weight:600;text-decoration:underline">' + esc(a.link_text || 'Read more') + '</a>' : '') + '</div>' : '';
}

export function renderPage(html, path, blocks, orig, ownMenu, photoSrc) {
  blocks = blocks || {}; orig = orig || {};
  // page title and description
  const b = blocks['meta:' + path];
  const keys = Object.keys(META).filter(k => META[k][0].test(html));
  const current = readFields(html, keys);
  let want = null;
  if (b && (b.title || b.description)) {
    want = { ...current };
    if (b.title) { const t = esc(b.title); for (const k of ['title', 'og_title', 'tw_title']) if (k in want) want[k] = t; }
    if (b.description) { const d = esc(b.description); for (const k of ['description', 'og_description', 'tw_description']) if (k in want) want[k] = d; }
  }
  manage(orig, 'meta:' + path, current, want, v => { html = writeFields(html, v); });

  // home page banner
  if (path === '/') {
    const h = blocks.hero || {}, parts = {
      kicker: h.kicker ? '<span class="hx-dot" aria-hidden="true"></span>' + esc(h.kicker) : null,
      headline: h.headline ? String(h.headline).split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => '<span class="hx-l">' + esc(l) + '</span>').join(' ') : null,
      lead: h.lead ? esc(h.lead) : null
    };
    for (const k of Object.keys(parts)) {
      const re = new RegExp('(<!--#hero-' + k + '-->)([\\s\\S]*?)(<!--/#hero-' + k + '-->)');
      const m = html.match(re); if (!m) continue;
      manage(orig, 'hero:' + k, m[2], parts[k], v => { html = html.replace(re, (a, x, y, z) => x + v + z); });
    }
  }

  // home page parts: price board, figures, photos, headings
  if (path === '/') {
    const parts = homeParts(blocks, photoSrc || (() => null));
    for (const k of Object.keys(parts)) {
      const re = new RegExp('(<!--#' + k + '-->)([\\s\\S]*?)(<!--/#' + k + '-->)');
      const m = html.match(re); if (!m) continue;
      manage(orig, 'home:' + k, m[2], parts[k], v => { html = html.replace(re, (a, x, y, z) => x + v + z); });
    }
  }

  // home page switches
  if (path === '/') {
    const sw = /<!--#home-switches-->[\s\S]*?<!--\/#home-switches-->/;
    if (sw.test(html)) html = html.replace(sw, () => '<!--#home-switches-->' + switchesStyle(blocks.switches) + '<!--/#home-switches-->');
  }

  // announcement bar
  const re = /<!--#announcement-->[\s\S]*?<!--\/#announcement-->/;
  if (re.test(html)) html = html.replace(re, () => '<!--#announcement-->' + announcementBar(blocks.announcement) + '<!--/#announcement-->');
  // menu: the one set in the admin, or (for a preview of going back) the site's own
  return applyMenu(html, menuParts(blocks.menu) || ownMenu || null);
}

/* The page as a stand-alone preview: links and files point at enzolhr.com, the page's own security rule is taken out
   (the preview's own rule, sent with it, replaces it), and a slim strip says it is a preview. Scripts do not run:
   the preview's rule allows none, and the page is shown as a sandbox with no access to the admin. */
export function previewDocument(html, path, label) {
  const base = '<base href="https://enzolhr.com' + esc(path) + '" target="_blank">';
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/gi, '');
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + base) : base + html;
  const strip = '<div style="position:sticky;top:0;z-index:2147483647;background:#FFF4DD;color:#5A3B00;font:600 13px/1.3 system-ui,sans-serif;padding:8px 12px;text-align:center;border-bottom:1px solid #E8C774">' + esc(label) + '</div>';
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, m => m + strip) : strip + html;
}

export const PREVIEW_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'; img-src https://enzolhr.com https: data:; style-src https://enzolhr.com https://fonts.googleapis.com 'unsafe-inline'; font-src https://enzolhr.com https://fonts.gstatic.com data:; media-src https://enzolhr.com; script-src 'none'; form-action 'none'; base-uri https://enzolhr.com; frame-ancestors 'self'; sandbox allow-popups allow-popups-to-escape-sandbox",
  'x-frame-options': 'SAMEORIGIN', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store'
};
