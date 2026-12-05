/* Writes seed.sql: the shop's current products, photos and settings, for the first load of the database.
   Run once: node seed.js && npx wrangler d1 execute enzo-shop --remote --file=seed.sql */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const products = JSON.parse(fs.readFileSync(path.join(root, 'data/products.json'), 'utf8'));
const settings = JSON.parse(fs.readFileSync(path.join(root, 'data/settings.json'), 'utf8'));
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
settings.shipping = settings.shipping || { default_fee: null, free_over: null, rates: [] };
settings.low_stock = settings.low_stock ?? 0; // warn when a product sells out
const sql = [`INSERT INTO settings (key, value) VALUES ('shop', ${q(JSON.stringify(settings))}) ON CONFLICT(key) DO NOTHING;`];
products.forEach((p, i) => {
  // stock: one whole piece each, the way the shop sells today ("one piece, one buyer"); sold pieces start at 0
  const stock = p.status === 'available' ? (p.pieces || 1) : 0;
  sql.push(`INSERT INTO products (slug, code, title, article, quality, finish, colour, colour_hex, length_m, price_pkr, stock, show_stock, description, note, sort) VALUES (${[p.slug, p.code, p.title, p.article, p.quality, p.finish, p.colour, p.colour_hex, p.length_m, p.price_pkr, stock, p.pieces ? 1 : 0, p.description || '', p.note || '', i].map(q).join(', ')}) ON CONFLICT(slug) DO NOTHING;`);
  const dir = path.join(root, 'images/products', p.slug);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  files.filter(f => /^\d+\.webp$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).forEach((f, pos) => {
    const small = f.replace('.webp', '-800.webp');
    sql.push(`INSERT INTO images (product_id, pos, url, small_url) SELECT id, ${pos}, ${q(`/images/products/${p.slug}/${f}`)}, ${q(files.includes(small) ? `/images/products/${p.slug}/${small}` : null)} FROM products WHERE slug = ${q(p.slug)} AND NOT EXISTS (SELECT 1 FROM images WHERE url = ${q(`/images/products/${p.slug}/${f}`)});`);
  });
});
fs.writeFileSync(path.join(__dirname, 'seed.sql'), sql.join('\n') + '\n');
console.log(`seed.sql: ${products.length} products, settings.`);
