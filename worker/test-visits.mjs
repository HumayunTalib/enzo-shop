/* Unit tests for the page-view counting rules (worker/src/visit-rules.js). No server or database needed:
     node test-visits.mjs
   Checks that every page the shop build writes is counted, made-up paths are not, and sources are named consistently. */
import fs from 'fs';
import { countedPath, countedMainPath, isBotUa, sourceOf, deviceOf, likelyBot } from './src/visit-rules.js';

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


console.log('\nenzolhr.com pages');
for (const p of ['/', '/about.html', '/journal.html', '/journal/best-fabric-shalwar-kameez.html', '/products/', '/products/pv-suiting-fabrics/', '/tools/gsm-calculator/', '/knowledge-centre/cover-factor-and-fabric-balance/', '/quote/', '/international-buyers/'])
  ok(countedMainPath(p), 'main ' + p);
for (const p of ['/api/hit', '/journal/a/b.html', '/x/y/', '/products/a/b/c/', '/About.html', '/wp-admin/', '/index.php'])
  ok(!countedMainPath(p), 'main not ' + p);
// every page in enzolhr.com's sitemap, when the enzo-platform repo sits beside this one (MAIN_SITEMAP=path to override)
const smPath = process.env.MAIN_SITEMAP || new URL('../../humayuntalib/enzo-platform/sitemap.xml', import.meta.url);
if (fs.existsSync(smPath)) {
  const locs = [...fs.readFileSync(smPath, 'utf8').matchAll(/<loc>https:\/\/enzolhr\.com([^<]*)<\/loc>/g)].map(m => m[1] || '/');
  const miss = locs.filter(u => !countedMainPath(u));
  ok(locs.length > 50 && !miss.length, `all ${locs.length} enzolhr.com sitemap pages are counted`, miss.slice(0, 5));
} else console.log('  skip enzolhr.com sitemap check (repo not beside this one)');

console.log('\nLikely robots');
ok(likelyBot(15169, '66.249.93.41') === 1, 'Google network');
ok(likelyBot(396982, '34.67.187.248') === 1, 'Google Cloud test browser');
ok(likelyBot(16509, '3.5.1.1') === 1, 'Amazon');
ok(likelyBot(0, '74.125.150.67') === 1, 'older row from a Google address');
ok(likelyBot(17557, '39.45.107.179') === 0, 'PTCL home line is a person');
ok(likelyBot(45669, '182.183.126.158') === 0, 'Jazz mobile is a person');
ok(likelyBot(13335, '172.70.1.1') === 0, 'Cloudflare (iCloud Private Relay, WARP) is not flagged');
ok(likelyBot(0, '139.135.44.68') === 0, 'older row from a Pakistani address');

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
