/* Health check for both ENZO sites and the admin server. Run every 30 minutes by .github/workflows/health.yml;
   a failed check fails the workflow, which GitHub reports as a failed run (and by email, under GitHub's notification
   settings). Reads public addresses only: no sign-in, nothing is changed, and no page view is counted. */
const checks = [
  ['Shop home page', 'https://shop.enzolhr.com/', async r => r.status === 200 && /ENZO/.test(await r.text())],
  ['Shop live stock and prices', 'https://shop.enzolhr.com/api/stock', async r => r.status === 200 && (await r.json()).length > 0],
  ['Shop admin sign-in page', 'https://shop.enzolhr.com/secure-admin-portal/', async r => r.status === 200 && /login-form/.test(await r.text())],
  ['enzolhr.com home page', 'https://enzolhr.com/', async r => r.status === 200 && /hx-h1/.test(await r.text())],
  ['enzolhr.com Privacy page', 'https://enzolhr.com/privacy.html', async r => r.status === 200],
  ['enzolhr.com visit counter', 'https://enzolhr.com/api/hit', async r => r.status === 204],
  ['Website content feed', 'https://shop.enzolhr.com/api/site-content', async r => r.status === 200 && typeof (await r.json()).version === 'number']
];
(async () => {
  const lines = [], failed = [];
  for (const [name, url, test] of checks) {
    let ok = false, note = '';
    for (let attempt = 1; attempt <= 2 && !ok; attempt++) {   // one retry, so a single slow answer is not an alarm
      try {
        const r = await fetch(url, { headers: { 'user-agent': 'ENZO health check (bot)' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
        ok = await test(r); note = 'HTTP ' + r.status;
      } catch (e) { note = e.message; }
      if (!ok && attempt === 1) await new Promise(r => setTimeout(r, 10000));
    }
    lines.push(`${ok ? 'OK  ' : 'FAIL'} ${name} (${note})`);
    if (!ok) failed.push(name);
  }
  // published website content should reach enzolhr.com within about 15 minutes; a gap here is a note, not a failure
  try {
    const want = (await (await fetch('https://shop.enzolhr.com/api/site-content')).json()).version;
    const have = (await (await fetch('https://enzolhr.com/content/site-blocks.json', { cache: 'no-store' })).json()).version;
    lines.push(`${want === have ? 'OK  ' : 'NOTE'} Website content on enzolhr.com: version ${have} of ${want}`);
  } catch (e) { lines.push('NOTE Website content version could not be compared (' + e.message + ')'); }
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### ENZO health check\n\n```\n' + lines.join('\n') + '\n```\n');
  if (failed.length) { console.error('\nNot working: ' + failed.join(', ')); process.exit(1); }
})();
