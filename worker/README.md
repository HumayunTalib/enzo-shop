# ENZO shop server and admin panel

A free Cloudflare Worker with a D1 database. It answers only:

- `shop.enzolhr.com/api/*`: stock, prices, checkout, discount codes, delivery charges, contact form and visit counts
- `shop.enzolhr.com/secure-admin-portal`: the private admin panel

Everything else on shop.enzolhr.com is still served by GitHub Pages. enzolhr.com and other addresses are not touched.

## First setup (once)

```
cd worker
npm install
npx wrangler login
npx wrangler d1 create enzo-shop          # copy the database_id into wrangler.toml
npx wrangler d1 execute enzo-shop --remote --file=schema.sql
npx wrangler d1 execute enzo-shop --remote --file=migrate-v2.sql
node seed.js
npx wrangler d1 execute enzo-shop --remote --file=seed.sql
npx wrangler secret put ADMIN_PASSWORD    # type a long password; it is never stored in the code
npx wrangler deploy
```

Then in Cloudflare DNS, switch the `shop` record to Proxied (orange cloud).

Optional, for the admin's "Publish now" button: create a fine-grained GitHub token for the enzo-shop repo with
"Actions: read and write", then `npx wrangler secret put GH_TOKEN`. Without it, the shop pages rebuild within an hour.

## How it fits together

- The admin saves to D1. Prices and stock show in the shop straight away (`/api/stock`).
- Every hour, GitHub Actions pulls `/api/export`, rebuilds the pages and publishes them if anything changed.
- If the server is down, the shop falls back to `/products.json` and reservations still go through WhatsApp.
- Orders start as Pending and Unpaid. Record payments by hand on the order page until a payment gateway is chosen.
- Staff sign in with their own username (Staff & roles). The owner leaves the username empty and uses ADMIN_PASSWORD.
- What changed in v2, how figures are defined, and what was tested: see `ADMIN.md`.
- Before any database change: `npx wrangler d1 export enzo-shop --remote --output=../../enzo-backups/<name>.sql` (never commit backups).
- Admin tests, local only: run `npx wrangler dev --local --port 8799 --ip 127.0.0.1`, then `node test-admin.mjs`.

## Local test

```
cd worker
npm run db:local
echo ADMIN_PASSWORD=some-local-test-password > .dev.vars
npx wrangler dev --local --port 8799
# in another terminal, from the shop folder:
npm run build && API=http://127.0.0.1:8799 node scripts/serve.js
```
