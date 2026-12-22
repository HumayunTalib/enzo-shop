/* Website content (enzolhr.com) through the real Worker with an in-memory database: drafts, publish, the public feed
   enzolhr.com builds from, roll back, checks on what can be saved, and who may publish.
     node --import ./test-loader.mjs test-site.mjs */
import { call, db, net } from './test-harness.mjs';
let pass = 0, failed = 0;
const ok = (c, n, x) => { if (c) { pass++; console.log('  ok   ' + n); } else { failed++; console.log('  FAIL ' + n + (x !== undefined ? '  → ' + JSON.stringify(x).slice(0, 300) : '')); } };
const feed = async () => (await call('GET', '/../../api/site-content')).d;

let r = await call('POST', '/login', { username: '', password: 'owner-test-password-123' });
const owner = r.cookie;

console.log('\nNothing published yet');
r = await call('GET', '/site', undefined, owner);
ok(r.status === 200 && r.d.version === 0 && r.d.can_publish === true, 'owner can open Website content', r.d);
let f = await feed();
ok(f.version === 0 && Object.keys(f.blocks).length === 0, 'public feed is empty', f);

console.log('\nDrafts change nothing for visitors');
r = await call('PUT', '/site/draft', { key: 'announcement', body: { text: 'PV suiting in stock', link: '/products/pv-suiting-fabrics/', link_text: 'See it' } }, owner);
ok(r.status === 200 && r.d.blocks.announcement.draft, 'draft saved', r.d);
f = await feed();
ok(Object.keys(f.blocks).length === 0, 'draft is not in the public feed', f);

console.log('\nPublishing');
r = await call('POST', '/site/publish', { key: 'announcement', body: { text: 'PV suiting in stock', link: '/products/pv-suiting-fabrics/', link_text: 'See it' } }, owner);
ok(r.status === 200 && r.d.version === 1 && !r.d.blocks.announcement.draft, 'published, version 1, no draft left', r.d);
f = await feed();
ok(f.version === 1 && f.blocks.announcement.text === 'PV suiting in stock', 'public feed has it', f);
r = await call('POST', '/site/publish', { key: 'announcement', body: { text: 'PV suiting in stock', link: '/products/pv-suiting-fabrics/', link_text: 'See it' } }, owner);
ok(r.status === 409, 'publishing the same thing again is refused', r);
r = await call('POST', '/site/publish', { key: 'announcement', body: { text: 'Eid lots ready', link: '', link_text: '' } }, owner);
ok(r.status === 200 && r.d.version === 2, 'second version published');
r = await call('POST', '/site/publish', { key: 'meta:/about.html', body: { title: 'About ENZO Textiles, Lahore', description: 'Weaving since 1996.' } }, owner);
ok(r.status === 200, 'page title published');
r = await call('POST', '/site/publish', { key: 'hero', body: { kicker: 'Lahore', headline: 'One\nTwo\nThree', lead: 'Hello' } }, owner);
ok(r.status === 200, 'home banner published');
f = await feed();
ok(f.blocks['meta:/about.html'].title === 'About ENZO Textiles, Lahore' && f.blocks.hero.headline === 'One\nTwo\nThree' && f.version === 4, 'feed has all three parts', f);

console.log('\nWhat cannot be saved');
for (const [name, key, body] of [
  ['a link to another kind of address', 'announcement', { text: 'x', link: 'javascript:alert(1)' }],
  ['an http link', 'announcement', { text: 'x', link: 'http://example.com' }],
  ['a link with no text', 'announcement', { text: '', link: '/quote/' }],
  ['a title over 70 characters', 'meta:/about.html', { title: 'x'.repeat(71) }],
  ['a page that is not on the site', 'meta:/../secret', { title: 'x' }],
  ['a page path with odd characters', 'meta:/About.HTML', { title: 'x' }],
  ['four headline lines', 'hero', { headline: 'a\nb\nc\nd' }],
  ['an unknown part', 'footer', { text: 'x' }]
]) { r = await call('PUT', '/site/draft', { key, body }, owner); ok(r.status === 400, 'refused: ' + name, r); }
r = await call('PUT', '/site/draft', { key: 'announcement', body: { text: '<script>alert(1)</script> Sale' } }, owner);
ok(r.status === 200, 'angle brackets are saved as plain text (the site escapes them)');
await call('POST', '/site/discard', { key: 'announcement' }, owner);
ok(!db.prepare("SELECT 1 FROM site_revisions WHERE block_key = 'announcement' AND status = 'draft'").get(), 'draft discarded');

console.log('\nPutting an earlier version back');
r = await call('GET', '/site/history?key=announcement', undefined, owner);
const first = r.d.history.find(h => h.body.text === 'PV suiting in stock');
ok(r.d.history.length === 2 && first, 'history lists both announcement versions', r.d);
r = await call('POST', '/site/rollback', { publish_id: first.id }, owner);
ok(r.status === 200, 'rolled back', r);
f = await feed();
ok(f.blocks.announcement.text === 'PV suiting in stock' && f.version === 5, 'feed shows the earlier version, as a new version number', f);
ok((await call('GET', '/site/history?key=announcement', undefined, owner)).d.history.length === 3, 'history keeps all three');
r = await call('POST', '/site/rollback', { publish_id: first.id }, owner);
ok(r.status === 409, 'putting back what is already live is refused');

console.log('\nRemoving a part');
r = await call('POST', '/site/publish', { key: 'meta:/about.html', body: { title: '', description: '' } }, owner);
ok(r.status === 200, 'published empty');
f = await feed();
ok(!('meta:/about.html' in f.blocks), 'it leaves the feed, so the page gets its own title back', f);

console.log('\nWho may do what');
await call('POST', '/users', { username: 'editor', name: 'Ed', role: 'web_editor', password: 'editor-pass-123' }, owner);
await call('POST', '/users', { username: 'orders', name: 'Or', role: 'orders', password: 'orders-pass-123' }, owner);
net.ip++;
const ed = (await call('POST', '/login', { username: 'editor', password: 'editor-pass-123' })).cookie;
const ord = (await call('POST', '/login', { username: 'orders', password: 'orders-pass-123' })).cookie;
r = await call('PUT', '/site/draft', { key: 'hero', body: { kicker: 'Draft by editor', headline: 'H', lead: '' } }, ed);
ok(r.status === 200 && r.d.can_publish === undefined, 'Website Editor can save a draft');
ok((await call('GET', '/site', undefined, ed)).d.can_publish === false, 'Website Editor sees no Publish');
r = await call('POST', '/site/publish', { key: 'hero', body: { kicker: 'x', headline: 'H', lead: '' } }, ed);
ok(r.status === 403, 'Website Editor cannot publish', r);
r = await call('POST', '/site/rollback', { publish_id: first.id }, ed);
ok(r.status === 403, 'Website Editor cannot roll back', r);
r = await call('GET', '/site', undefined, ord);
ok(r.status === 403, 'Order Manager cannot open Website content', r);
ok(db.prepare("SELECT COUNT(*) AS n FROM audit WHERE entity = 'site'").get().n >= 8, 'every save, publish and roll back is in the audit log');

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
