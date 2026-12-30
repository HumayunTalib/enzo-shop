/* Google Merchant Center product feed (RSS 2.0 with the g: namespace), built from the same data as the shop pages.
   Published at /google-merchant-feed.xml, so Merchant Center can fetch it ("Enter a link to your file").
   The hourly build pulls the admin panel first, so prices and stock in the feed follow the admin within the hour.
   Spec: https://support.google.com/merchants/answer/7052112 */
const xml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const FABRIC = 47;   // Arts & Entertainment > Hobbies & Creative Arts > Arts & Crafts > Art & Crafting Materials > Textiles > Fabric
const PHOTO = /\.(jpe?g|webp|png)(\?|$)/i;   // Google takes no SVG, so the drawn weave pattern is never sent

// specOf(p) gives the checked fabric facts shown on the product page (fibre, weave, width, length)
function merchantFeed(products, S, specOf) {
  const abs = u => /^https?:\/\//.test(u) ? u : S.site + u;
  const items = [], skipped = [];
  for (const p of products) {
    const sp = specOf(p);
    const photos = (p.images || []).map(i => i.src).filter(u => u && PHOTO.test(u));
    // main image: the square og.jpg when the product has its own, else the first photo
    const main = p.og && p.og.includes(`/images/products/${p.slug}/`) ? p.og : photos[0];
    if (!main) { skipped.push(`${p.title}: no photo`); continue; }
    const length = p.length_m ? `${p.length_m} m` : (sp.length || '4 m');
    const pv = /\bPV\b/.test(sp.fibre || '') || /PV/.test(p.quality);
    const title = [p.title, p.finish, "Men's Unstitched", pv ? 'PV' : '', `Fabric, ${length} Piece`].filter(Boolean).join(' ').slice(0, 150);
    const facts = [sp.fibre && `Fabric: ${sp.fibre}.`, sp.weave && `Weave: ${sp.weave}.`, p.finish && `Finish: ${p.finish}.`, sp.width && `Width: ${sp.width}.`, `Piece length: ${length}.`].filter(Boolean).join(' ');
    const description = [p.description, facts, 'You receive unstitched fabric, not a stitched suit.'].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 5000);
    const tags = [
      ['g:id', p.code],
      ['g:title', title],
      ['g:description', description],
      ['g:link', `${S.site}/products/${p.slug}/`],
      ['g:image_link', abs(main)],
      ...photos.filter(u => abs(u) !== abs(main)).slice(0, 10).map(u => ['g:additional_image_link', abs(u)]),
      ['g:availability', p.status === 'available' ? 'in_stock' : 'out_of_stock'],
      ['g:price', `${Number(p.metres_left !== undefined ? (p.per_m || Math.round(p.price_pkr / (Number(p.length_m) || 4))) : p.price_pkr).toFixed(2)} PKR`],
      ...(p.metres_left !== undefined ? [['g:unit_pricing_measure', '1 m'], ['g:unit_pricing_base_measure', '1 m']] : []),
      ['g:brand', 'ENZO'],
      ['g:condition', 'new'],
      ['g:identifier_exists', 'no'],
      ['g:google_product_category', FABRIC],
      ['g:product_type', `Men's unstitched fabric > Poly-Viscose (PV) Blend > ${p.collection || p.quality}`],
      ['g:item_group_id', slugify(p.article || p.quality)],
      ['g:color', p.colour],
      pv ? ['g:material', 'Polyester/Viscose'] : null
    ].filter(Boolean);
    items.push(`<item>\n${tags.map(([k, v]) => `  <${k}>${xml(v)}</${k}>`).join('\n')}\n</item>`);
  }
  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>ENZO Textiles Shop</title>
<link>${xml(S.site)}/</link>
<description>Men's unstitched fabric from ENZO Textiles, Lahore. Prices in PKR.</description>
${items.join('\n')}
</channel>
</rss>
`;
  return { feed, count: items.length, skipped };
}

module.exports = { merchantFeed };
