# Audit of enzolhr.com, 4 December 2026

## Current store
- `store.html` (with `js/store.js`, `js/store-config.js`, `js/articles.js`, `css/store.css`) and `admin.html`.
- The Apps Script URL was blank, so the store ran on the catalogue in `js/articles.js`. No Sheet was connected. The script source is `tools/store-backend/Code.gs`.
- Real stock: Moses, PV Blend, seven colours, PKR 3,969. Three other entries were empty samples.

## Retail references on the main site
- 120 files mention the store. Most come from the shared header, mobile menu and footer in `partials/`.
- Others: home page, products, international buyers, PV suiting, the ready-stock Knowledge Centre article, and Journal articles linking to Moses.
- `sitemap.xml` lists `store.html`. No `Offer` schema exists. `Product` schema on wholesale pages has no prices.
- Two Journal posts are queued: Incoterms and payment terms.

## Decisions
- The shop lists only pieces with real data. No Google Sheet or Apps Script. Reservations go through WhatsApp.
- The main site is wholesale only and keeps its Bulk Greige link.
- General words such as "buyer", "order" and "price" stay in wholesale pages and educational articles.
