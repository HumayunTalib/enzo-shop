/* Browser test of customer accounts and ENZO Bespoke, on this computer only:
     firebase emulators:start --only auth --project enzo-shop-c4fee     (Auth emulator on 127.0.0.1:9099)
     cd worker && npx wrangler dev --local --port 8799 --ip 127.0.0.1   (.dev.vars with ENZO_DEV, FIREBASE_AUTH_EMULATOR)
     FIREBASE_EMULATOR=1 npm run build && API=http://127.0.0.1:8799 node scripts/serve.js
     node scripts/test-accounts-e2e.js
   Real Firebase JS SDK, real sign-up and sign-in against the emulator, real server checks. Saves screenshots to shots/. */
const { chromium } = require('playwright-core');
const fs = require('fs');
const BASE = 'http://127.0.0.1:4173', OUT = 'shots';
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, failed = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  → ' + String(extra).slice(0, 300) : '')); } };
const M = JSON.parse(fs.readFileSync('data/measurements.json', 'utf8'));

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('response', r => { if (r.status() >= 400) console.log('    (http ' + r.status() + ' ' + r.request().method() + ' ' + r.url() + ')'); });
  const email = `e2e-${Date.now()}@example.com`, pw = 'enzo-test-1234';

  console.log('\nRegistration (Firebase Auth + ENZO account)');
  await page.goto(BASE + '/account/register/');
  await page.waitForSelector('#f');
  await page.fill('input[name=name]', 'Hamza Test');
  await page.fill('input[name=email]', email);
  await page.fill('input[name=phone]', '0312 6418414');
  await page.fill('input[name=password]', pw);
  await page.fill('input[name=city]', 'Lahore');
  await page.click('text=Retailer');
  ok(await page.isVisible('[data-biz]'), 'business fields appear for a retailer');
  await page.fill('input[name=business_name]', 'Hamza Cloth House');
  await page.screenshot({ path: OUT + '/01-register.png', fullPage: true });
  await page.click('button:has-text("Create account")');
  await page.waitForURL(/\/account\/verify\//, { timeout: 20000 });
  const no = new URL(page.url()).searchParams.get('new');
  ok(/^ENZO-\d{6}$/.test(no || ''), 'account created with an ENZO customer number: ' + no);
  await page.waitForSelector('text=Check your email');
  await page.screenshot({ path: OUT + '/02-verify.png' });

  console.log('\nDashboard');
  await page.goto(BASE + '/account/');
  await page.waitForSelector('.idcard b');
  ok((await page.textContent('.idcard b')).trim() === no, 'dashboard shows the same customer number');
  ok(/Hamza/.test(await page.textContent('.acct-hi')), 'personal greeting');
  await page.screenshot({ path: OUT + '/03-dashboard.png', fullPage: true });

  console.log('\nMeasurement studio');
  await page.goto(BASE + '/account/#measurements/new');
  await page.waitForSelector('.st-svg .mk-dot');
  await page.fill('#pf input[name=name]', 'My measurements');
  ok(await page.locator('.st-svg .mk-dot').count() === 10, 'kameez front shows its 10 measurement points');
  // click the inseam point on the shalwar drawing
  await page.click('[data-view=sf]');
  await page.click('[data-mk=s_inseam] .mk-dot');
  ok(/inside/.test(await page.textContent('.st-warn')), 'inseam explains it runs down the inside of the leg');
  ok(await page.locator('[data-mk=s_inseam].on .mk-run').count() === 1, 'inseam line is highlighted and animated from crotch to ankle');
  await page.screenshot({ path: OUT + '/04-studio-inseam.png', fullPage: false });
  await page.fill('[data-big=s_inseam]', '30.125');
  ok(await page.inputValue('[data-val=s_inseam]') === '30.125', 'value typed beside the drawing also appears in the list');
  // fill the rest from the list
  for (const f of M.fields) if (f.id !== 's_inseam') await page.fill(`[data-val=${f.id}]`, String((f.min + f.max) / 2));
  await page.click('[data-unit=cm]');
  ok(await page.inputValue('[data-val=s_inseam]') === '76.52', 'switch to cm: 30.125 in = 76.52 cm');
  await page.click('[data-unit=in]');
  ok(await page.inputValue('[data-val=s_inseam]') === '30.125', 'switch back to inches: exactly 30.125 again, nothing rounded away');
  await page.fill('[data-val=k_chest]', '400');
  ok(await page.getAttribute('[data-val=k_chest]', 'aria-invalid') === 'true', 'a chest of 400 inches is flagged as mistyped');
  await page.fill('[data-val=k_chest]', '40');
  await page.click('text=Slim fit');
  await page.fill('textarea[name=sleeve]', 'Half an inch longer');
  await page.click('button:has-text("Save measurements")');
  await page.waitForSelector('.prof');
  ok(/Complete/.test(await page.textContent('.prof')), 'profile saved as complete');
  await page.screenshot({ path: OUT + '/05-profiles.png' });

  console.log('\nBespoke order wizard');
  await page.goto(BASE + '/account/#bespoke/new');
  await page.waitForSelector('.fab label');
  await page.locator('.fab label').first().click();
  await page.click('[data-next]');
  await page.waitForSelector('.pk-pick');
  ok(/3,200/.test(await page.textContent('.pk2')) && /2,500/.test(await page.textContent('.pk2')), 'both packages show their prices from the server');
  await page.locator('.pk-pick').nth(1).click();
  await page.click('[data-next]');
  await page.locator('.pick label').first().click();
  await page.click('[data-next]');
  await page.waitForSelector('#studio .st-svg');
  ok(await page.getAttribute('#studio [data-val=s_inseam]', 'readonly') !== null, 'review step shows the saved measurements read-only');
  await page.click('[data-next]');
  await page.waitForSelector('.dz');
  ok(await page.locator('.dz svg').count() >= 10, 'collar and sleeve designs each have a drawing');
  await page.screenshot({ path: OUT + '/06-designs.png', fullPage: true });
  await page.click('.dz label:has-text("Designer collar")');
  await page.click('.dz label:has-text("Button cuff")');
  await page.click('[data-next]');
  await page.click('[data-q="1"]');
  await page.click('[data-next]');
  await page.waitForSelector('.sum');
  const sum = await page.textContent('.sum');
  ok(/PKR 6,400/.test(sum), '2 designer suits: tailoring PKR 6,400 on the summary', sum);
  await page.screenshot({ path: OUT + '/07-summary.png', fullPage: true });
  await page.click('button:has-text("Send my order to ENZO")');
  await page.waitForURL(/#bespoke\/BSP-/, { timeout: 15000 });
  await page.waitForSelector('.track');
  const ref = page.url().split('#bespoke/')[1];
  ok(/^BSP-/.test(ref), 'order placed: ' + ref);
  ok((await page.textContent('.track .now')).includes('Order received'), 'tracker shows "Order received"');
  await page.screenshot({ path: OUT + '/08-order.png', fullPage: true });

  console.log('\nSessions');
  await page.reload();
  await page.waitForSelector('.track');
  ok(true, 'still signed in after reloading (session restored)');
  await page.goto(BASE + '/account/settings/');
  await page.waitForSelector('#pf');
  await page.click('[data-out2]');
  await page.waitForURL(BASE + '/');
  await page.goto(BASE + '/account/');
  await page.waitForURL(/\/account\/login\//);
  ok(true, 'signed out: account page sends you to sign in');
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', 'wrong-password-1');
  await page.click('button:has-text("Sign in")');
  await page.waitForSelector('.err:not(:empty)');
  ok(/wrong/i.test(await page.textContent('.err')), 'wrong password shows a clear message');
  await page.fill('input[name=password]', pw);
  await page.click('button:has-text("Sign in")');
  await page.waitForURL(BASE + '/account/');
  await page.waitForSelector('.idcard b');
  ok((await page.textContent('.idcard b')).trim() === no, 'signing in again opens the same account');

  console.log('\nPhone layout');
  const m = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: await ctx.storageState() });
  const mp = await m.newPage();
  mp.on('pageerror', e => errors.push(String(e)));
  await mp.goto(BASE + '/account/#measurements');
  await mp.waitForSelector('.prof');
  await mp.click('.prof a:has-text("Open")');
  await mp.waitForSelector('.st-svg .mk-dot');
  ok(await mp.locator('.st-svg .mk-lab').count() <= 1, 'phone: only the chosen point has a label, so labels never overlap');
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'phone: nothing wider than the screen', await mp.evaluate(() => document.documentElement.scrollWidth));
  await mp.tap('[data-mk=k_chest] .mk-dot');
  ok(await mp.locator('.st-svg .mk-lab').count() === 1, 'phone: tapping a point shows just its label');
  const box = await mp.locator('.st-svg').boundingBox();
  ok(box.width <= 375, 'phone: drawing fits the screen width');
  await mp.screenshot({ path: OUT + '/09-phone-studio.png', fullPage: false });
  await mp.goto(BASE + '/account/');
  await mp.waitForSelector('.idcard');
  await mp.screenshot({ path: OUT + '/10-phone-dashboard.png', fullPage: true });
  await mp.goto(BASE + '/bespoke/');
  await mp.screenshot({ path: OUT + '/11-phone-bespoke-page.png', fullPage: true });

  console.log('\nENZO HQ (admin)');
  const ap = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
  ap.on('pageerror', e => errors.push('admin: ' + e));
  await ap.goto(BASE + '/secure-admin-portal/');
  await ap.fill('input[name=password]', fs.readFileSync('worker/.dev.vars', 'utf8').match(/ADMIN_PASSWORD=(.*)/)[1]);
  await ap.click('button:has-text("Sign in")');
  await ap.waitForSelector('#nav a[data-nav=accounts]');
  await ap.waitForSelector('.hq', { timeout: 15000 });
  ok(/Registered customers/.test(await ap.textContent('.hq')), 'dashboard shows ENZO HQ panels');
  await ap.screenshot({ path: OUT + '/12-hq-dashboard.png', fullPage: true });
  await ap.goto(BASE + '/secure-admin-portal/#/accounts?q=' + no);
  await ap.waitForSelector('tr.click');
  ok((await ap.textContent('tbody')).includes('Hamza Test'), 'new customer appears in Customer accounts');
  await ap.click('tr.click');
  await ap.waitForSelector('#apf');
  await ap.screenshot({ path: OUT + '/13-hq-account.png', fullPage: true });
  await ap.goto(BASE + '/secure-admin-portal/#/bespoke/' + ref);
  await ap.waitForSelector('.steps');
  await ap.screenshot({ path: OUT + '/14-hq-bespoke.png', fullPage: true });
  await ap.goto(BASE + '/secure-admin-portal/print/measure/' + ref);
  ok(/Tailoring measurement sheet/.test(await ap.textContent('h1')), 'measurement sheet opens');
  await ap.screenshot({ path: OUT + '/15-measurement-sheet.png', fullPage: true });
  for (const p of ['tailoring', 'security', 'system', 'membership']) { await ap.goto(BASE + '/secure-admin-portal/#/' + p); await ap.waitForSelector('.head h1'); }
  await ap.goto(BASE + '/secure-admin-portal/#/tailoring'); await ap.waitForSelector('#tcf'); await ap.screenshot({ path: OUT + '/16-hq-tailoring.png', fullPage: true });
  ok(true, 'tailoring, security, system and membership screens open');

  console.log('\nReserving needs an account (bag page)');
  const bctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const bp = await bctx.newPage();
  bp.on('pageerror', e => errors.push('bag: ' + e));
  bp.on('popup', pop => pop.close().catch(() => {}));   // the WhatsApp window
  const bemail = `bag-${Date.now()}@example.com`;
  await bp.goto(BASE + '/products/ayrish-navy/');
  await bp.click('[data-add]'); await bp.waitForSelector('#bag .line');
  await bp.click('[data-bag-go]'); await bp.waitForSelector('#reserve:not([hidden])');
  await bp.waitForSelector('.acct-in');
  ok(true, 'signed-out visitor sees "Your ENZO account" in the reservation form');
  await bp.fill('[name=name]', 'Bilal Bag'); await bp.fill('[name=phone]', '03211234567'); await bp.fill('[name=city]', 'Lahore');
  await bp.click('#reserve button[type=submit]');
  ok(await bp.waitForFunction(() => /email/i.test(document.querySelector('#reserve .err').textContent), null, { timeout: 10000 }).then(() => true, () => false), 'reserving without an email asks for one');
  await bp.fill('[name=email]', bemail); await bp.fill('[name=password]', 'enzo-bag-1234');
  await bp.click('#reserve button[type=submit]');
  await bp.waitForSelector('.gate .verify', { timeout: 20000 });
  ok(/Confirm your email/.test(await bp.textContent('.gate')), 'account created from the form; asked to confirm the email before reserving');
  await bp.screenshot({ path: OUT + '/17-bag-verify.png', fullPage: true });
  // open the confirmation link the "email" contains (Firebase Auth emulator keeps it)
  const codes = await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/enzo-shop-c4fee/oobCodes')).json();
  const link = codes.oobCodes.filter(c => c.email === bemail && c.requestType === 'VERIFY_EMAIL').pop();
  ok(!!link, 'confirmation email was sent to ' + bemail);
  await fetch(link.oobLink);
  await bp.waitForFunction(() => /Email confirmed/.test(document.querySelector('#reserve .err').textContent), null, { timeout: 20000 });
  ok(true, 'page notices the confirmed email by itself');
  await bp.click('#reserve button[type=submit]');
  await bp.waitForSelector('#wa-send', { timeout: 20000 });
  const bref = (await bp.textContent('.ref')).trim();
  ok(/^ENZO-\d{6}-/.test(bref), 'reservation placed after confirming: ' + bref);
  await bp.screenshot({ path: OUT + '/18-bag-done.png', fullPage: true });
  await bp.goto(BASE + '/account/#orders');
  await bp.waitForSelector('.ord');
  ok((await bp.textContent('.acct-main')).includes(bref), 'the reservation shows in My account > My orders');
  // returning customer, signed out: same email + password signs in and reserves straight away
  await bp.goto(BASE + '/account/settings/'); await bp.waitForSelector('[data-out2]'); await bp.click('[data-out2]'); await bp.waitForURL(BASE + '/');
  await bp.goto(BASE + '/products/ayrish-black/');
  await bp.click('[data-add]'); await bp.waitForSelector('#bag .line');
  await bp.click('[data-bag-go]'); await bp.waitForSelector('.acct-in');
  await bp.fill('[name=name]', 'Bilal Bag'); await bp.fill('[name=phone]', '03211234567'); await bp.fill('[name=city]', 'Lahore');
  await bp.fill('[name=email]', bemail); await bp.fill('[name=password]', 'wrong-pass-999');
  await bp.click('#reserve button[type=submit]');
  await bp.waitForFunction(() => /does not match/.test(document.querySelector('#reserve .err').textContent), null, { timeout: 20000 });
  ok(true, 'existing email with the wrong password: clear message, nothing reserved');
  await bp.fill('[name=password]', 'enzo-bag-1234');
  await bp.click('#reserve button[type=submit]');
  await bp.waitForSelector('#wa-send', { timeout: 20000 });
  ok(true, 'existing customer signs in from the form and reserves');
  await bctx.close();

  const real = errors.filter(e => !/Failed to load resource.*(404|401|400)/.test(e));   // 400 = the deliberate wrong-password attempt
  ok(!real.length, 'no page errors or blocked scripts (CSP)', real.join(' | '));
  await browser.close();
  console.log(`\n${pass} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
