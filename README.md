# ENZO shop

The retail shop at https://shop.enzolhr.com. Every saved change to this repo goes live in about two minutes.

## Mark a piece reserved or sold

1. Open [data/products.json](data/products.json) on GitHub and click the pencil.
2. Change the piece's `"status"` to `"reserved"`, `"sold"` or `"available"`.
3. Click **Commit changes**.

Reservations arrive on WhatsApp. Nothing changes on the site until you edit the status, so do this as soon as you confirm a piece. If it is not paid for in 24 hours, set it back to `"available"`.

## Add a product

1. Copy a block in `data/products.json` and change its values. `slug` must be unique. `length_m` can stay `null`. Pieces with the same `article` show each other's colours.
2. Add photos (optional, see below). Without photos the shop draws a fabric pattern in the piece's colour.
3. Commit. A new `quality` gets its own collection page automatically.

If a value is missing or wrong, the build stops and the live shop stays as it was. The reason is in the **Actions** tab.

## Collections, shade families and seasons

Every fabric is a Poly-Viscose (PV) Blend, so the shop groups fabric by line, not by fibre. [data/taxonomy.json](data/taxonomy.json) names each collection (Signature, Matte, Core), the articles in it, the short line on its product cards, its intro and its tile picture. It also puts each colour in a shade family (Neutrals, Earth Tones, Deep Hues) for the By Shade page.

- A new article that is not in a collection gets its own collection, named after its quality.
- Seasons: each collection has a `"season"`: `"Four Season"`, `"Summer"` or `"Winter"` (Core, Signature and Matte, set Jan 1 2027). The By Season page and its menu link show while at least one collection has a season.
- Old collection addresses (`/collections/ayrish/`, `/collections/pv-blend/`, `/collections/f16/`) forward to the new ones.

## Add photos

Put JPG or PNG files in `images/raw/<slug>/`, run `npm run images`, and commit `images/products/`.

A product can also have a video: add `video.mp4`, `video.webp` (cover picture) and `video.vtt` (captions) to `images/products/<slug>/`.

## Change the home page banner

Edit `hero` and `film` in `data/settings.json`. The banner pictures are `static/img/hero.webp` (computers) and `static/img/hero-m.webp` (phones).

## Change prices, Raast details or announcements

- Prices: `price_pkr` in `data/products.json`.
- Raast: `raast` in [data/settings.json](data/settings.json). While it is blank, customers are told you will send the details on WhatsApp.
- Bank account: `bank` in the same file. It is shown once `iban` or `account_no` is filled in. A mistyped IBAN stops the build.
- Stock count: add `"pieces": 4` to a product to show "In stock: 4 pieces". Use the real number and update it after each sale.
- Announcements, phone and Instagram: also in `data/settings.json`.

## Work on it locally

```
npm install
npm run build
npm run serve
npm test
```

`npm test` needs Google Chrome.

## Google Merchant Center feed

Every build writes https://shop.enzolhr.com/google-merchant-feed.xml from the same product data (code in `scripts/merchant-feed.js`). Merchant Center reads it once a day, so prices and stock there follow the admin panel. Products with no photo are left out, because Google needs one.

Google needs AI-generated photos to carry the IPTC "AI-generated" tag (DigitalSourceType trainedAlgorithmicMedia). The model photos in `images/products/` carry it. Re-running `npm run images` writes new files without it, so add the tag again afterwards.
