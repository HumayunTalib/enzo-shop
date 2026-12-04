/* Turns photos in images/raw/<product-slug>/ into web images in images/products/<product-slug>/. */
const fs = require('fs'), path = require('path'), sharp = require('sharp');
const raw = path.join(__dirname, '../images/raw'), dest = path.join(__dirname, '../images/products');
(async () => {
  const slugs = fs.readdirSync(raw).filter(d => fs.statSync(path.join(raw, d)).isDirectory());
  if (!slugs.length) console.log('Put photos in images/raw/<product-slug>/ first.');
  for (const slug of slugs) {
    const files = fs.readdirSync(path.join(raw, slug)).filter(f => /\.(jpe?g|png)$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    fs.mkdirSync(path.join(dest, slug), { recursive: true });
    for (const [i, f] of files.entries()) for (const [w, end] of [[1600, ''], [800, '-800']])
      await sharp(path.join(raw, slug, f)).rotate().resize({ width: w, height: w * 1.25, fit: 'cover' }).webp({ quality: 78 }).toFile(path.join(dest, slug, `${i + 1}${end}.webp`));
    console.log(`${slug}: ${files.length} photo(s)`);
  }
})();
