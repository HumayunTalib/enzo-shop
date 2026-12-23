/* The enzolhr.com page with given content applied, for the admin's full-page preview.
   This is the same logic as tools/site-blocks.js in the enzo-platform repository (which runs when enzolhr.com is
   rebuilt), narrowed to one page and working on text instead of files. test-site-preview.mjs checks the two give the
   same page. Keep them in step: a change to one is a change to both.

   blocks: { announcement, hero, 'meta:<path>' } as published (or as drafted, for a preview of drafts).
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

export function announcementBar(a) {
  a = a || {};
  const link = safeLink(a.link);
  return a.text ? '<style>body{padding-bottom:48px}</style><div class="enzo-announce" role="region" aria-label="Announcement" style="position:fixed;left:0;right:0;bottom:0;z-index:90;background:#1E3585;color:#fff;font-size:14px;line-height:1.4;padding:12px 16px;text-align:center">' +
    esc(a.text) + (link ? ' <a href="' + esc(link) + '" style="color:#fff;font-weight:600;text-decoration:underline">' + esc(a.link_text || 'Read more') + '</a>' : '') + '</div>' : '';
}

export function renderPage(html, path, blocks, orig) {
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

  // announcement bar
  const re = /<!--#announcement-->[\s\S]*?<!--\/#announcement-->/;
  if (re.test(html)) html = html.replace(re, () => '<!--#announcement-->' + announcementBar(blocks.announcement) + '<!--/#announcement-->');
  return html;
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
