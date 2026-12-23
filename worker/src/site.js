/* Website content for enzolhr.com, edited in the admin (Website section).
   Every save is a new revision; nothing is overwritten. Publishing marks a revision as the live one and bumps the
   content version. enzolhr.com's "Website content" workflow reads /api/site-content every 15 minutes, rebuilds the
   changed pages and commits them (tools/site-blocks.js there), so the site itself never depends on this server.

   Blocks: announcement { text, link, link_text } · hero { kicker, headline, lead } · meta:<page path> { title, description }
           menu { items: [{ label, link, hidden }], cta_text, cta_link, cta_off } · switches { hide: [home section ids] } */
import { Bad, json, text, longText, auditStmt, can, need } from './lib.js';
import { countedMainPath } from './visit-rules.js';
import { renderPage, previewDocument, PREVIEW_HEADERS, HOME_SECTIONS, ownMenuParts } from './site-render.js';

const SITE = 'https://enzolhr.com';
const PARTIALS = 'https://raw.githubusercontent.com/HumayunTalib/enzo-platform/main/partials/';   // public repository
let ready = false;
export async function ensureSite(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS site_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, block_key TEXT NOT NULL, body_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'replaced', 'discarded')),
      author TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), published_at TEXT, published_by TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS site_revisions_key ON site_revisions (block_key, status)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS site_publishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, block_key TEXT NOT NULL, revision_id INTEGER NOT NULL, user TEXT NOT NULL,
      at TEXT NOT NULL DEFAULT (datetime('now')), rollback_of INTEGER)`)
  ]);
  ready = true;
}

const LINK = /^(\/[a-z0-9\-./?=&#%_]*|https:\/\/[^\s"<>]+)$/i;
const one = (s, max) => text(s, max + 1).replace(/\s+/g, ' ').trim();
// checks a block's content and returns it cleaned, or throws a plain message
export function cleanBlock(key, b) {
  b = b && typeof b === 'object' ? b : {};
  const tooLong = (v, max, name) => { if (v.length > max) throw new Bad(400, `${name} can be up to ${max} characters.`); return v; };
  if (key === 'announcement') {
    const out = { text: tooLong(one(b.text, 160), 160, 'The announcement'), link: one(b.link, 200), link_text: tooLong(one(b.link_text, 30), 30, 'The link words') };
    if (out.link && !LINK.test(out.link)) throw new Bad(400, 'The link must be a page on the site, starting with /, or a full address starting with https://');
    if (out.link && !out.text) throw new Bad(400, 'Add the announcement text, or clear the link.');
    return out;
  }
  if (key === 'hero') {
    const lines = longText(b.headline, 200).split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (lines.length > 3) throw new Bad(400, 'The headline can have up to 3 lines.');
    return { kicker: tooLong(one(b.kicker, 80), 80, 'The small line'), headline: tooLong(lines.join('\n'), 120, 'The headline'), lead: tooLong(one(b.lead, 400), 400, 'The paragraph') };
  }
  if (key === 'menu') {
    const items = (Array.isArray(b.items) ? b.items : []).map(i => ({ label: one(i && i.label, 30), link: one(i && i.link, 200), hidden: !!(i && i.hidden) })).filter(i => i.label || i.link);
    const cta_off = !!b.cta_off, cta_text = cta_off ? '' : one(b.cta_text, 30), cta_link = cta_off ? '' : one(b.cta_link, 200);
    if (!items.length && !cta_text && !cta_link) return { items: [], cta_text: '', cta_link: '', cta_off: false };   // the site's own menu
    if (items.length > 8) throw new Bad(400, 'The menu can have up to 8 links.');
    for (const i of items) {
      if (!i.label || !i.link) throw new Bad(400, 'Every menu link needs its words and where it goes.');
      tooLong(i.label, 30, 'A menu link');
      if (!LINK.test(i.link)) throw new Bad(400, 'Menu links must be a page on the site, starting with /, or a full address starting with https://');
    }
    if (!items.some(i => !i.hidden)) throw new Bad(400, 'Show at least one menu link.');
    if (!cta_off && (!cta_text || !cta_link)) throw new Bad(400, 'Give the header button its words and where it goes, or switch it off.');
    if (cta_link && !LINK.test(cta_link)) throw new Bad(400, 'The button link must be a page on the site, starting with /, or a full address starting with https://');
    return { items, cta_text, cta_link, cta_off };
  }
  if (key === 'switches') {
    const hide = Array.isArray(b.hide) ? b.hide.map(String) : [];
    if (hide.some(x => !HOME_SECTIONS.includes(x))) throw new Bad(400, 'Unknown part of the home page.');
    return { hide: HOME_SECTIONS.filter(x => hide.includes(x)) };
  }
  if (key.startsWith('meta:')) {
    if (!countedMainPath(key.slice(5))) throw new Bad(400, 'Choose a page of enzolhr.com.');
    return { title: tooLong(one(b.title, 70), 70, 'The title'), description: tooLong(one(b.description, 170), 170, 'The description') };
  }
  throw new Bad(400, 'Unknown part of the site.');
}
const isEmpty = body => !Object.values(body).some(v => Array.isArray(v) ? v.length : Boolean(v));

async function state(env) {
  const rows = (await env.DB.prepare("SELECT id, block_key, body_json, status, author, created_at, published_at, published_by FROM site_revisions WHERE status IN ('draft', 'published') ORDER BY id").all()).results;
  const blocks = {};
  for (const r of rows) (blocks[r.block_key] = blocks[r.block_key] || {})[r.status] = { id: r.id, body: JSON.parse(r.body_json), by: r.status === 'published' ? r.published_by : r.author, at: r.status === 'published' ? r.published_at : r.created_at };
  const v = await env.DB.prepare('SELECT MAX(id) AS v FROM site_publishes').first();
  return { blocks, version: (v && v.v) || 0 };
}

// public: what enzolhr.com's workflow builds from
export async function siteContent(env) {
  await ensureSite(env);
  const { blocks, version } = await state(env), out = {};
  for (const [k, b] of Object.entries(blocks)) if (b.published && !isEmpty(b.published.body)) out[k] = b.published.body;
  return json({ version, blocks: out }, 200, { 'cache-control': 'no-store' });
}

const decode = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&middot;/g, '·').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&times;/g, '×').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
async function getSite(path) {
  const r = await fetch(SITE + path, { headers: { 'user-agent': 'ENZO admin (site editor)' }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Bad(502, 'enzolhr.com did not answer just now. Try again in a minute.');
  return r.text();
}

export async function siteApi(req, env, route, m, user, body) {
  if (!route.startsWith('/site') && route !== '/print/site-preview') return null;
  if (!can(user, 'site.content') && !can(user, 'site.publish')) need(user, 'site.content');
  await ensureSite(env);
  const DB = env.DB, who = user.username, q = new URL(req.url).searchParams;

  /* Full-page preview: the live enzolhr.com page with the drafts (or only what is live) applied, the same way
     enzolhr.com applies published content. Opened in a frame inside the admin; it runs no scripts. */
  if (route === '/print/site-preview' && m === 'GET') {
    const p = q.get('path') || '/', mode = q.get('mode') === 'live' ? 'live' : 'draft';
    if (!countedMainPath(p)) throw new Bad(400, 'Choose a page of enzolhr.com.');
    const [{ blocks: B }, page, orig] = await Promise.all([state(env), getSite(p), getSite('/content/site-originals.json').then(JSON.parse).catch(() => ({}))]);
    // going back to the site's own menu: take it from the site's partials, as the build does
    let ownMenu = null;
    if (mode === 'draft' && B.menu && B.menu.draft && isEmpty(B.menu.draft.body) && B.menu.published && !isEmpty(B.menu.published.body)) {
      const depth = (p.endsWith('/') ? p.slice(1) + 'index.html' : p.slice(1)).split('/').length - 1;
      ownMenu = await Promise.all(['header', 'mobile-nav'].map(n => fetch(PARTIALS + n + '.html', { cf: { cacheTtl: 0 } }).then(r => r.ok ? r.text() : '')))
        .then(([h, mo]) => ownMenuParts(h, mo, '../'.repeat(depth))).catch(() => null);
    }
    const use = {}, drafts = [];
    for (const [k, b] of Object.entries(B)) {
      const pick = mode === 'draft' && b.draft ? b.draft : b.published;
      if (mode === 'draft' && b.draft && (k === 'announcement' || k === 'menu' || k === 'meta:' + p || (p === '/' && (k === 'hero' || k === 'switches')))) drafts.push(k);
      if (pick && !isEmpty(pick.body)) use[k] = pick.body;
    }
    const label = mode === 'live' ? 'Preview of enzolhr.com' + p + ' as it is live now' : drafts.length ? 'Preview with your drafts. Visitors don’t see this until it is published.' : 'Preview: no drafts on this page, so this is what visitors see';
    return new Response(previewDocument(renderPage(page, p, use, orig, ownMenu), p, label), { headers: PREVIEW_HEADERS });
  }
  if (route === '/site' && m === 'GET') {
    const s = await state(env);
    let live = null; try { live = JSON.parse(await getSite('/content/site-blocks.json')).version; } catch (e) { live = 0; }
    return json({ ...s, live_version: live, can_publish: can(user, 'site.publish') });
  }
  if (route === '/site/pages' && m === 'GET') {
    const xml = await getSite('/sitemap.xml');
    const pages = [...xml.matchAll(/<loc>https:\/\/enzolhr\.com([^<]*)<\/loc>/g)].map(x => x[1] || '/').filter(countedMainPath);
    return json({ pages });
  }
  if (route === '/site/page' && m === 'GET') {   // the page's own title and description today, to start from
    const p = q.get('path') || '/';
    if (!countedMainPath(p)) throw new Bad(400, 'Choose a page of enzolhr.com.');
    const h = await getSite(p);
    const out = { path: p, title: decode((h.match(/<title>([\s\S]*?)<\/title>/) || [])[1]), description: decode((h.match(/<meta name="description" content="([^"]*)">/) || [])[1]) };
    const mm = h.match(/<!--#menu-->([\s\S]*?)<!--\/#menu-->/), cm = h.match(/<!--#menu-cta-->([\s\S]*?)<!--\/#menu-cta-->/);
    if (mm) {
      const abs = href => { try { const u = new URL(href, SITE + p); return u.origin === SITE ? u.pathname.replace(/index\.html$/, '') : u.href; } catch (e) { return href; } };
      out.menu = [...mm[1].matchAll(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(x => ({ label: decode(x[2]), link: abs(x[1].replace(/&amp;/g, '&')), hidden: false }));
      const c = cm && cm[1].match(/<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
      out.cta = c ? { text: decode(c[2]), link: abs(c[1].replace(/&amp;/g, '&')), off: false } : { text: '', link: '', off: !!cm };
    }
    if (p === '/') out.sections = HOME_SECTIONS.map(id => {
      const sec = h.match(new RegExp('<section[^>]*id="' + id + '"[^>]*aria-labelledby="([^"]+)"'));
      const t = sec && h.match(new RegExp('id="' + sec[1] + '"[^>]*>([\\s\\S]*?)</h[1-6]>'));
      return sec ? { id, title: t ? decode(t[1]) : id } : null;
    }).filter(Boolean);   // only sections the page has
    if (p === '/') for (const k of ['kicker', 'headline', 'lead']) {
      const mm = h.match(new RegExp('<!--#hero-' + k + '-->([\\s\\S]*?)<!--/#hero-' + k + '-->'));
      out['hero_' + k] = mm ? (k === 'headline' ? [...mm[1].matchAll(/<span class="hx-l">([\s\S]*?)<\/span>/g)].map(x => decode(x[1])).join('\n') || decode(mm[1]) : decode(mm[1])) : '';
    }
    return json(out);
  }
  if (route === '/site/history' && m === 'GET') {
    const key = text(q.get('key'), 120);
    const rows = (await DB.prepare(`SELECT p.id, p.block_key, p.revision_id, p.user, p.at, p.rollback_of, r.body_json FROM site_publishes p JOIN site_revisions r ON r.id = p.revision_id ${key ? 'WHERE p.block_key = ?' : ''} ORDER BY p.id DESC LIMIT 100`).bind(...(key ? [key] : [])).all()).results;
    return json({ history: rows.map(r => ({ ...r, body: JSON.parse(r.body_json), body_json: undefined })) });
  }

  // save a draft, or save and publish in one step
  if ((route === '/site/draft' || route === '/site/publish') && (m === 'PUT' || m === 'POST')) {
    const b = await body(req, 5000), key = text(b.key, 120), clean = cleanBlock(key, b.body);
    const publish = route === '/site/publish';
    if (publish) need(user, 'site.publish');
    const live = await DB.prepare("SELECT body_json FROM site_revisions WHERE block_key = ? AND status = 'published'").bind(key).first();
    if (publish && live && live.body_json === JSON.stringify(clean)) throw new Bad(409, 'That is already live.');
    if (publish && !live && isEmpty(clean)) throw new Bad(409, 'There is nothing to publish yet.');
    const stmts = [
      DB.prepare("UPDATE site_revisions SET status = 'replaced' WHERE block_key = ? AND status = 'draft'").bind(key),
      DB.prepare('INSERT INTO site_revisions (block_key, body_json, status, author) VALUES (?, ?, ?, ?)').bind(key, JSON.stringify(clean), 'draft', who)
    ];
    if (publish) stmts.push(
      DB.prepare("UPDATE site_revisions SET status = 'replaced' WHERE block_key = ? AND status = 'published'").bind(key),
      DB.prepare("UPDATE site_revisions SET status = 'published', published_at = datetime('now'), published_by = ? WHERE id = (SELECT MAX(id) FROM site_revisions WHERE block_key = ?)").bind(who, key),
      DB.prepare("INSERT INTO site_publishes (block_key, revision_id, user) VALUES (?, (SELECT MAX(id) FROM site_revisions WHERE block_key = ?), ?)").bind(key, key, who)
    );
    stmts.push(auditStmt(env, user, publish ? (isEmpty(clean) ? 'Removed from enzolhr.com' : 'Published to enzolhr.com') : 'Saved website draft', 'site', key, JSON.stringify(clean).slice(0, 500)));
    await DB.batch(stmts);
    return json({ ok: true, ...(await state(env)) });
  }
  if (route === '/site/discard' && m === 'POST') {
    const b = await body(req, 500), key = text(b.key, 120);
    await DB.batch([DB.prepare("UPDATE site_revisions SET status = 'discarded' WHERE block_key = ? AND status = 'draft'").bind(key), auditStmt(env, user, 'Discarded website draft', 'site', key)]);
    return json({ ok: true, ...(await state(env)) });
  }
  // put an earlier published version back: it is published again as a new revision, so history stays complete
  if (route === '/site/rollback' && m === 'POST') {
    need(user, 'site.publish');
    const b = await body(req, 500), pid = Number(b.publish_id) || 0;
    const p = await DB.prepare('SELECT p.id, p.block_key, r.body_json FROM site_publishes p JOIN site_revisions r ON r.id = p.revision_id WHERE p.id = ?').bind(pid).first();
    if (!p) throw new Bad(404, 'That version does not exist.');
    const live = await DB.prepare("SELECT body_json FROM site_revisions WHERE block_key = ? AND status = 'published'").bind(p.block_key).first();
    if (live && live.body_json === p.body_json) throw new Bad(409, 'That version is already live.');
    await DB.batch([
      DB.prepare("UPDATE site_revisions SET status = 'replaced' WHERE block_key = ? AND status IN ('published', 'draft')").bind(p.block_key),
      DB.prepare("INSERT INTO site_revisions (block_key, body_json, status, author, published_at, published_by) VALUES (?, ?, 'published', ?, datetime('now'), ?)").bind(p.block_key, p.body_json, who, who),
      DB.prepare("INSERT INTO site_publishes (block_key, revision_id, user, rollback_of) VALUES (?, (SELECT MAX(id) FROM site_revisions WHERE block_key = ?), ?, ?)").bind(p.block_key, p.block_key, who, p.id),
      auditStmt(env, user, 'Rolled back on enzolhr.com', 'site', p.block_key, 'to version ' + p.id)
    ]);
    return json({ ok: true, ...(await state(env)) });
  }
  throw new Bad(404, 'Not found.');
}
