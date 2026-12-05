/* In the build only: take the newest products, photos and settings from the shop server (the admin panel),
   so the pages match what was saved there. If the server cannot be reached, the files in data/ are used. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const url = process.env.SHOP_API || 'https://shop.enzolhr.com/api/export';
(async () => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!Array.isArray(d.products) || !d.products.length || !d.settings || !d.settings.site) throw new Error('empty answer');
    const dir = path.join(__dirname, '../data');
    fs.writeFileSync(path.join(dir, 'products.json'), JSON.stringify(d.products, null, 2));
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(d.settings, null, 2));
    const version = crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex').slice(0, 16);
    console.log(`Using the shop server: ${d.products.length} products (version ${version}).`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  } catch (e) {
    console.log(`Shop server not reachable (${e.message}). Using data/ from the repository.`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=repo-${Date.now()}\n`);
  }
})();
