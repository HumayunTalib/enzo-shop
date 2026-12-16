# ENZO retail administration: change record (v2, 6 December 2026)

The admin at `shop.enzolhr.com/secure-admin-portal` was rebuilt into a full retail system.
The storefront and the main site (enzolhr.com) keep working as before.

## Files changed

| File | Change |
|---|---|
| `worker/migrate-v2.sql` | New. Database upgrade from v1 to v2 (see below). |
| `worker/src/lib.js` | New. Shared helpers: validation, date ranges in Pakistan time, roles, password hashing, audit and notification statements, catalogue, quote, FIFO thaan allocation. |
| `worker/src/admin.js` | New. Admin API: products, bulk edit, inventory, thaans, orders, payments, refunds, cancellation, customers, expenses, discounts, enquiries, settings, staff, audit, notifications, invoice and packing slip. |
| `worker/src/reports.js` | New. Dashboard, analytics and finance figures, and CSV exports. |
| `worker/src/index.js` | Rewritten. Public API, staff sign-in, sessions per user, thaan-aware checkout inside one transaction. |
| `worker/src/admin/index.html`, `app.ui.css`, `app.ui.js` | Rewritten interface: charcoal navigation, light workspace, icons, 16 modules. |
| `worker/test-admin.mjs` | New. 107 functional checks. Local server only. |
| `scripts/build.js` | Product pages use the SEO title and description when they are set. |

## Database changes (`migrate-v2.sql`)

Backed up first: `enzo-backups/enzo-shop-before-v2-20261206-1428.sql` (not in git; holds customer data).

- Products: `status` (active, draft, archived), `grade` (A, B), `fabric_type`, `cost_price`, `cost_per_m`, `seo_title`, `seo_desc`.
- Orders: statuses are now Pending, Confirmed, Processing, Ready for dispatch, Dispatched, Delivered, Cancelled, Refunded
  (old new → pending, packed → ready, shipped → dispatched). Added `email`, `cancel_reason`.
- Order lines keep a snapshot of article, category, shade, grade and cost at the time of sale.
- New tables: `thaans`, `stock_moves` (the movement log), `payments`, `expenses`, `users`, `audit`, `notifications`, `meta`.
- Opening balances were written so the movement log adds up to current stock. Verified on the live database: 9 pieces = 9 in the log.
- All sessions were cleared, so everyone signs in again.

## Features

- **Dashboard**: revenue, net sales, gross profit (only where cost is known, with coverage), collected, outstanding, refunds, expenses, average order; order counts by stage, items per order, conversion; metres and pieces in stock, value at retail and cost, articles, shades, low and out of stock, B-quality; customers, new, returning, retention. Today, 7, 30, 90 days or custom dates, each compared with the period before. Revenue and order charts, best articles and shades, stock by category, recent orders and payments, low-stock list, top customers.
- **Products**: SKU, article, category, fabric type, finish, shade and swatch, grade, piece and metre prices, private cost prices, status, shop visibility, SEO title, description and web address, photos. Bulk status, visibility, category, grade and price changes. Products with orders cannot be deleted, only archived.
- **Inventory**: pieces and metres per shade; reserved, sold, damaged and wastage; value. Thaans with number, grade, metres received and left, cost, location; moving a thaan is logged. Receive, damage, wastage, adjustment (reason required) and customer returns. Metre sales take from the oldest thaan first. Stock never goes below zero, and simultaneous orders cannot sell the same piece or metre twice.
- **Orders**: filters by stage, payment, dates and text; CSV export; edit customer and delivery details (logged); forward-only stage changes; record payment, failed payment and refund; cancel with stock returned once; invoice and packing slip to print.
- **Customers**: built from orders by phone number; orders, paid, average order, last purchase, first purchase; segments new, returning, top 10% and lapsed (no order for 90 days); notes and email; CSV.
- **Finance**: gross, discounts, refunds, net, delivery, collected, receivable; by method; transactions with CSV; reconciliation of each order's paid amount against its payment records and missing references; failed payments; expenses.
- **Analytics**: revenue by day, article, category, shade, weekday and city, with margin where cost is known; cancellations and refunds with reasons; days of stock left at the current pace, slow movers, turnover; shop traffic by source, page, country and device. Every table downloads as CSV for the chosen dates.
- **Notifications**: new order, payment, failed payment, refund, cancellation, low and out of stock (once a day per product), unusual stock changes, enquiries. Each links to its record. Optional desktop alerts.
- **Staff and roles**: Super Administrator, Store Manager, Inventory Manager, Order Manager, Finance Manager, Content Manager. Checked on the server for every request.
- **Audit log**: sign-ins, failed sign-ins, price and product changes, stock changes, payments, refunds, cancellations, settings, staff changes. Searchable, CSV.

## Security

- Owner signs in with the `ADMIN_PASSWORD` secret (username empty or `owner`). Staff passwords: PBKDF2-SHA256, 100,000 rounds, random salt per user.
- Session cookie: HttpOnly, Secure, SameSite=Strict, limited to the admin path, 12 hours. Deactivating a user or changing their role or password ends their sessions.
- Five failed sign-ins in 15 minutes block sign-in from that connection.
- Changes need a custom header and the shop's own origin (blocks cross-site requests). All SQL uses bound parameters. Input is validated on the server.
- The admin page sends `noindex`, a strict Content-Security-Policy and no secrets. Cost prices and bank details only reach roles allowed to see them; the storefront export never contains costs.

## Definitions

- Gross sales = item value of orders not cancelled. Net sales = gross − discounts − refunds. Revenue = order totals including delivery.
- Collected = payments recorded in the period. Outstanding / receivable = balance due on every open order.
- Conversion = orders per 100 shop page views. Retention = share of the previous period's customers who ordered again.
- Days of stock left = current stock ÷ average daily sales in the chosen period (a forecast).

## Tests

- `node worker/test-admin.mjs` against the local server: 107 passed, 0 failed (twice). Covers sign-in, header and origin checks, SQL text in searches, product CRUD and storefront sync, bulk prices, thaans, FIFO, damage, below-zero refusal, stage rules, payments, refunds with restock, cancellation, 6 simultaneous buyers of one piece (exactly 1 succeeds), 4 simultaneous buyers of 20 m from 48 m (exactly 2 succeed), notifications, invoice, packing slip, every CSV, dashboard and finance figures against direct database queries, every role's access, password storage, deactivation, rate limit.
- `node scripts/test.js` (storefront): links, reservation, sold piece removed, no page errors.
- All 23 admin screens opened in a browser at desktop and phone width with no console errors.
- Live after upgrade: order kept (now Pending), stock log matches stock, shop pages and API answer, admin answers 401 without sign-in, enzolhr.com unchanged.

## Limitations and decisions to confirm

- No cost prices exist yet, so profit and cost value show "—" until costs are entered.
- Grade is "not set" on existing products; nothing was guessed.
- Each product row is one shade; an article groups shades by its article name. To sell B grade separately, add it as its own product.
- Payments are confirmed by hand. No payment gateway is connected (planned separately).
- Customers are matched by phone number. Customer accounts on the shop are not built.
- Low-stock levels start at 0 (off). Set them under Delivery & payment.
- Page-view numbers count shop pages only, without cookies.

## Fabric specs (Homepage & content)

One set of specs per article (fibre, blend, construction, yarn, loom, dyeing & finish, width, weight, piece length, what one piece makes, care). Every colour of the article shows them on its product page.

- Fill in only what you have checked. Empty boxes are not shown on the shop.
- A new article appears in the list as soon as its first product is saved.
- Press **Publish now** after saving, or wait for the hourly update.

## Server updates

Cloudflare deploys the server automatically on every push to `main` (Workers & Pages > enzo-shop > Settings > Builds, connected to this repo, path `/worker`, deploy command `npx wrangler deploy`). No tokens or GitHub secrets are needed.

A one-off database change (like `migrate-v3-copy.sql`) is run by hand in Cloudflare > D1 > enzo-shop > Console. Type `/bookmark` first to save a restore point.

## Refinement pass (13 Dec 2026)

No database or permission changes. Every existing feature kept.

### Words we use
| Word | Means |
|---|---|
| Fabric | One shade of one article, sold on the shop (was "Product" in the admin) |
| Article | The family name shared by shades, e.g. Moses |
| Shade | The colour of a fabric, e.g. Navy |
| Fabric quality | The category, e.g. PV Blend |
| Grade | A or B quality of a piece or thaan |
| Piece | A whole cut sold as one, e.g. 4.5 m |
| Thaan | A roll received from the mill, tracked by its number and metres left |
| Metres | Loose fabric sold by length, taken from the oldest thaan first |

### Buttons
- One filled blue button per form for the main action, named with a verb and object: "Create fabric", "Record payment", "Mark dispatched".
- Outlined buttons for secondary actions; red outline for destructive ones. Inside a confirm box the destructive button is solid red, and the way out says what it keeps ("Keep order", "Go back").
- While a request runs, the button is disabled and says what is happening ("Saving…", "Publishing…", "Signing in…").
- Dialogs stay open until the server answers; errors appear inside them.

### Feedback
- Success: a dark toast with a tick that names what changed ("ENZO-… is now dispatched.").
- Error: a red toast, or red text under the form, in plain words saying what to do next.
- Empty lists say why they are empty and offer the next step.

### Fields
- Required fields carry a red star. Grey help text under a field explains it once.
- Placeholders show a real example (e.g. "0300 1234567", "e.g. MOSES-002"), never the label again.

### Tables
- Click a column heading with ↕ to sort; numbers sort largest first.

### Dashboard
Order: Needs attention → Sales performance → where orders are now → Money → Stock → best sellers → recent activity. Each figure appears once.

### Shop
- "Add to bag" on fabric pages, "Continue to reserve" in the bag.
- The reserve button shows "Checking stock…" then "Sending your order…".
- The contact form checks name, number and message before sending and shows "Sending…".
- Search says how many fabrics match, and suggests colours when nothing does.
- Terms: a piece is sold whole unless its page offers it by the metre.

### Release notes for this pass
- Always `git pull` before `npx wrangler deploy`. On 13 Dec an older copy was deployed over the 10 Dec version, which took customer accounts, rewards and tailoring off the live server until this merged release.
- Customer account search: a search containing letters no longer also matches phone numbers by its digits.
- Tested locally on the merged code: admin 107, accounts 122, rewards 36, and the shop tests. Use a fresh `wrangler dev` for each of the accounts and rewards suites, because the server keeps the first test signing key.

## Visitors page (16 Dec 2026)

Owner asked to see the country, IP address, location and device of every shop visit in the admin.

- New table `visit_log`: time, page, source, IP address, country, region, city (from Cloudflare's lookup of the IP address), device, operating system, browser. The Worker creates it itself on first use (`worker/src/visitors.js`); no hand-run database change.
- Filled by the existing `/api/hit` call from shop pages. Not filled for bots, or when the browser sends Do Not Track or Global Privacy Control.
- Rows older than 90 days are deleted as new visits arrive.
- Admin > Overview > **Visitors**: totals, top countries (click to filter), cities, devices, every visit newest first, filter by IP address, CSV export. Permission `visitors`, which only the Super Administrator (owner) has. Each CSV download is written to the audit log.
- The shop's Privacy page now says what is recorded, why, who sees it, how long it is kept, and how to ask for it to be deleted.
- The older `visits` table (daily counts without IP addresses) and the Analytics traffic charts are unchanged.
