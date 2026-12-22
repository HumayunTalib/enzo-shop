/* Unit tests for the page-view counting rules (worker/src/visit-rules.js). No server or database needed:
     node test-visits.mjs
   Checks that every page the shop build writes is counted, made-up paths are not, and sources are named consistently. */
import fs from 'fs';
import { countedPath, isBotUa, sourceOf, deviceOf } from './src/visit-rules.js';

let pass = 0, failed = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } };

console.log('\nPages that are counted');
for (const p of ['/', '/bag/', '/bespoke/', '/mens-unstitched-fabric-lahore/', '/404.html', '/account/', '/account/register/', '/account/forgot/', '/account/verify/', '/account/save/',
  '/collections/all/', '/collections/navy-unstitched-fabric/', '/products/ayrish-black/', '/pages/privacy/'])
  ok(countedPath(p), p);

console.log('\nPaths that are not counted');
for (const p of ['/offline/', '/api/hit', '/secure-admin-portal/', '/products/ayrish-black', '/account/other/', '/collections/../x/', '/x/', '/products/Ayrish/', '//', '/products/a/b/'])
  ok(!countedPath(p), p);

console.log('\nEvery page the build writes is in the list');
// page({ url: '/x/' }) and acct('/x/', ...) calls in scripts/build.js with a fixed address
const build = fs.readFileSync(new URL('../scripts/build.js', import.meta.url), 'utf8');
const fixed = [...build.matchAll(/(?:url: |acct\(|const url = )'(\/[a-z0-9/._-]*)'/g)].map(m => m[1]).filter(u => u !== '/offline/');
ok(fixed.length >= 8, 'found the fixed page addresses in build.js', fixed);
for (const u of fixed) ok(countedPath(u), 'build page ' + u);

console.log('\nRobots and link previews are skipped');
ok(isBotUa('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), 'Googlebot');
ok(isBotUa('WhatsApp/2.23.20.0'), 'WhatsApp preview');
ok(isBotUa('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36'), 'headless Chrome');
ok(!isBotUa('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'), 'Android Chrome is a person');

console.log('\nSources');
ok(sourceOf('ig', '') === 'Instagram', 'utm_source=ig is Instagram', sourceOf('ig', ''));
ok(sourceOf('instagram', '') === 'Instagram', 'utm_source=instagram is Instagram');
ok(sourceOf('', 'l.instagram.com') === 'Instagram', 'Instagram link is Instagram');
ok(sourceOf('', 'www.google.com') === 'Google', 'Google search');
ok(sourceOf('', '') === 'Direct', 'no referrer is Direct');
ok(sourceOf('', 'shop.enzolhr.com') === 'Inside the shop', 'shop page to shop page');
ok(sourceOf('', 'www.enzolhr.com') === 'enzolhr.com', 'from the main site');
ok(sourceOf('', 'chatgpt.com') === 'chatgpt.com', 'other sites by name');
ok(sourceOf('Newsletter<x>', '') === 'newsletterx', 'odd characters are removed', sourceOf('Newsletter<x>', ''));

console.log('\nDevices');
ok(deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)') === 'Tablet', 'iPad');
ok(deviceOf('Mozilla/5.0 (Linux; Android 14) Mobile') === 'Phone', 'Android phone');
ok(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)') === 'Computer', 'Windows');

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
