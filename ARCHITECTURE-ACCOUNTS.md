# ENZO customer accounts, ENZO Bespoke and ENZO HQ — architecture, verification and go-live

Branch `accounts-bespoke`, 9–10 December 2026. Scope: shop.enzolhr.com only. enzolhr.com is not touched.

## 1. What existed before (audit, milestone 1)

| Part | Technology | Notes |
|---|---|---|
| Storefront | Static pages built by `scripts/build.js` (Node + Tailwind), served by GitHub Pages | 21 pages, vanilla `src/shop.js`, strict meta CSP, no cookies |
| Server | Cloudflare Worker (`worker/`), routes `shop.enzolhr.com/api/*` and `/secure-admin-portal*` | Deploys automatically on push to `main` (Workers Builds) |
| Database | Cloudflare D1 (SQLite), schema v3 | products, images, orders, order_items, payments, stock_moves, thaans, customers (built from orders by phone), users (staff), sessions, audit, notifications, settings |
| Admin | `/secure-admin-portal`, 16 modules, 6 staff roles, server-checked permissions, audit log | Owner signs in with `ADMIN_PASSWORD`; staff with PBKDF2 passwords |
| Checkout | Reserve on WhatsApp, pay by Raast, recorded by hand | No payment gateway |
| Customer identity | **None.** No Firebase, no accounts | — |

There was no Firebase anywhere in the code. A Firebase project `enzo-viewer` exists on the owner's Google account; it holds two sign-ins (info@enzolhr.com, enzopk3696@gmail.com) and a Firestore database for another ENZO app, so it was **left untouched** (shop customers in the same project could sign in to that app if it only checks "is signed in").

## 2. Decision (approved by the owner)

**Firebase Authentication for identity; all customer data in the existing D1 database.**

- One database for orders, stock, customers, measurements and bespoke orders: no second inventory, no sync jobs, one audit log, one admin.
- The Worker checks every Firebase ID token itself (RS256 against Google's published keys, audience and issuer = project, expiry, auth time). No Firebase Admin key or service account is needed or stored anywhere.
- Firestore, Firebase Storage and Cloud Functions are therefore **not used**. Security rules for them are not needed because they hold no data; the trusted backend is the Worker.

Firebase project created for this: **ENZO Shop** (`enzo-shop-c4fee`), Spark (free) plan, Google Analytics off.
Configured: Email/Password ✓, Google ✓ (public name "ENZO Textiles"), authorised domain `shop.enzolhr.com` ✓, password policy enforced, minimum 8 characters ✓, web app `shop.enzolhr.com` registered ✓.

```
Browser (shop.enzolhr.com)                          Cloudflare Worker                     D1
 ├─ Firebase JS SDK (served from /acct/vendor) ──►  Google signs ID token
 └─ fetch /api/account/*  Authorization: Bearer ─►  verifyIdToken (firebase.js)  ──►  accounts, measurement_profiles,
                                                     account.js (own rows only)         tailoring_orders, saved_items …
ENZO HQ (/secure-admin-portal) ── staff cookie ──►  hq.js (permission per route) ──►  same tables + audit
```

## 3. Data model (`worker/migrate-v4-accounts.sql`, additive)

| Table | Purpose |
|---|---|
| `accounts` | One row per Firebase UID. `customer_no` is a generated column `ENZO-000001…` from the row id, so it can never be duplicated. Status, revoke time, tier, points, staff notes |
| `account_addresses`, `saved_items`, `account_notes`, `points_ledger`, `account_events` | Addresses, collections, in-account messages, append-only points ledger, security events (sign-ins, refusals, suspensions; IP stored only as a salted hash) |
| `measurement_profiles` | Values exactly as typed, in the profile's unit (3 decimals: eighths of an inch are exact); draft or complete; soft delete |
| `tailoring_designs` | Collar and sleeve options (10 seeded with built-in drawings; new ones need a photo before they can be shown) |
| `tailoring_orders`, `tailoring_events` | Bespoke orders with **immutable snapshots** of fabric, prices, measurements, collar, sleeve and customer; `request_key` makes double submits one order; production history (public or staff-only) |
| `orders.account_id`, `stock_moves.tailoring_id` | Links. Guest orders stay unlinked; they are never matched by phone number |
| `users` (rebuilt) | Same rows; role list extended |
| settings `bespoke`, `membership` | Package prices and wording; membership tiers. Edited in ENZO HQ |

## 4. What was built

**Customers (shop.enzolhr.com)** — `/account/login`, `/register`, `/forgot`, `/verify`, `/account/` (overview, orders, bespoke, measurements, collections, membership), `/account/settings/`, `/account/save/`, public `/bespoke/` page. Header account icon; menu links; "Save to my collection" and "Have it stitched" on product pages; checkout links orders to the signed-in account (guest checkout unchanged).

**Measurement studio** (`src/studio.js`) — SVG drawings of a men's kameez (front, back) and shalwar (front, side); 23 numbered, clickable points (13 kameez, 10 shalwar); start/end/tape/posture text per point for body and for garment measuring; animated line showing where the tape runs; inseam on the inner leg with an explicit "not the length" note; inches/cm conversion always from the typed value (30.125 in → 76.52 cm → 30.125 in); range checks against mistyping; slim/regular/relaxed/custom fit plus notes (raw values never altered). Wide screens: labels in margins with leader lines; phones: only the chosen point is labelled, nothing overflows.

**ENZO Bespoke** — 8-step order (fabric in stock → package → profile → read-only check → collar/sleeve for designer → suits → server-priced summary → submit). Prices from ENZO HQ (PKR 2,500 / 3,200 per suit seeded). 1 piece = 1 suit. Submitting does not take stock; stock leaves at "Fabric allocated" (database check stops overselling), and goes back if cancelled before cutting.

**ENZO HQ** (inside the existing admin) — dashboard panels (customers, bespoke pipeline, system health, recent activity, all from the database); Customer accounts (search by ENZO ID, name, email, mobile, UID; filters; pagination; CSV export, audited); account page (edit, suspend with reason, reactivate, sign out everywhere, password-reset email sent by Firebase, account message, points/tier, measurements, orders, activity); Bespoke orders (9-stage production, tailor, staff/public notes, charges, payments, printable measurement sheet); Tailoring settings (prices, wording, designs with photo upload); Membership (tiers, manual points); Security centre; Firebase & integrations (status, live connection check).

**Roles** (server-checked): Super Administrator, System Administrator, Store, Inventory, Order, Finance, Content, Customer Manager, Sales Manager, Tailoring Manager, Support Staff, Viewer/Auditor. Only the owner account can grant or remove Super Administrator; nobody can change their own role. Measurement values reach only roles with `measurements`; every view, print and export of customer data is audited.

## 5. Verification (all run 9–10 Dec 2026)

| Check | Result |
|---|---|
| Existing admin tests (`worker/test-admin.mjs`) | **107 / 107** |
| New server tests (`worker/test-accounts.mjs`): token forgery, wrong project, expiry, edited user id, simultaneous registration → one ID, customer isolation (addresses, profiles, orders), prices 2,500 / 5,000 / 6,400 tailoring, browser-sent prices ignored, idempotent orders, snapshots, suspension, revocation, roles, stock allocation race (2 orders, 1 piece → exactly 1), audit entries | **115 / 115** |
| Browser journey (`scripts/test-accounts-e2e.js`) with the real Firebase JS SDK against the Firebase Auth emulator: register → ENZO number → dashboard → studio → bespoke order → reload (session) → sign out → wrong password → sign in; phone layout; ENZO HQ screens; no CSP or page errors | **31 / 31** |
| Existing storefront test (`npm test`): 60 links, guest reservation, sold piece removed, no page errors | **pass** |
| **Real Firebase** (project `enzo-shop-c4fee`): sign-up from the owner's browser returned UID `HyE8EDps7lgkr25r9z9PRkCYPb92` and a Google-signed RS256 token; the Worker code accepted it, created ENZO-000005 in a local D1 copy, refused the same token with an edited user id (401) and requests without a token (401). Test user then deleted from Firebase (HTTP 200) | **pass** |

**Live, 10 Dec 2026 00:20 PKT:** registration on shop.enzolhr.com (Firebase) → ENZO-000001 → complete measurement profile → designer order (PKR 3,200 + 3,569 = 6,769) → stored and alerted in ENZO HQ; unsigned/forged token refused on the live server (401). Test account, order, alerts and Firebase user then deleted; customer counter reset so the first real customer is ENZO-000001. Not yet tried live: Google sign-in popup and delivery of the password-reset email.

## 6. Go-live (done 10 Dec 2026; D1 restore bookmark before the upgrade: `00000045-00000002-0000513c-cf7fdda855ec3561f58ddee38c75c7e8`)

1. **Back up D1**: Cloudflare → D1 → enzo-shop → Console, type `/bookmark` (restore point).
2. **Run the migration**: paste `worker/migrate-v4-accounts.sql` into the D1 console and run. Check: `SELECT value FROM meta WHERE key='schema_version'` → `4`.
3. **Merge `accounts-bespoke` into `main`**. Cloudflare deploys the Worker; GitHub Actions publishes the pages (~2 min). (Guest checkout keeps working even if step 3 happens first; only the account features need step 2.)
4. **Live checks** (5 minutes): register a test account on shop.enzolhr.com; sign in with Google; save a profile; place a bespoke order; see it in ENZO HQ; ENZO HQ → Firebase & integrations → *Run connection check*; suspend and reactivate the test account; delete it.
5. Rollback if needed: revert the merge on GitHub (pages and Worker redeploy). The new tables can stay; nothing old depends on them.

## 6a. Reservations need an account (10 Dec 2026)

On the bag page the reservation form creates the customer's ENZO account from the email and phone they type (or signs them in if the email already has one), emails a confirmation link, notices when it is clicked, then reserves. The server refuses `/api/orders` without a signed-in active account (401, `need: account`) or with an unconfirmed email (403, `need: verify`); Google sign-ins count as confirmed. Switch: admin > Delivery & payment > Who can reserve (audited). If the shop server is down, the WhatsApp fallback still works. SMS codes are not used (Firebase paid plan).

## 7. Open items (not done, and why)

| Item | Status / reason | Suggested next step |
|---|---|---|
| **MFA for administrators** | Not built into the admin. | Put **Cloudflare Access** (free ≤ 50 users, email one-time code) in front of `/secure-admin-portal*` — already listed in REVIEW-2026-12. ~15 minutes in the Cloudflare dashboard. |
| Permissions editable in ENZO HQ | 12 fixed roles with granular permissions, checked on the server; changing a role's permissions is a code change. | Add a role editor if staff needs differ from the 12 roles. |
| Phone (SMS) sign-in | Needs the Firebase Blaze (paid) plan for SMS. | Enable once billing is acceptable; the code path is the standard Firebase one. |
| App Check | Needs reCAPTCHA Enterprise setup; tokens are already verified server-side and sign-ups rate-limited. | Optional hardening later. |
| API key restriction | Key is public by design. | Google Cloud → Credentials → restrict the browser key to `shop.enzolhr.com/*` and `enzo-shop-c4fee.firebaseapp.com/*`, APIs: Identity Toolkit + Token Service. |
| Customer invoices in the account | Account links to a WhatsApp invoice request. | Add a customer-facing invoice page reusing the admin invoice. |
| Self-service account deletion | Requested on WhatsApp; staff can suspend. | Add a delete-with-retention flow once the retention rule is decided. |
| Customer photo uploads, Storage | Not built (no Storage used). | Only if garment photos are wanted for bespoke. |
| Email / WhatsApp notifications | Customers get in-account messages; no outgoing email/WhatsApp. | Needs a sending provider and consent wording. |
| Automatic loyalty rewards, referrals | Foundation only (ledger, tiers, manual points); rules undefined. | Decide the rules first. |

## 8. Changelog

- `worker/migrate-v4-accounts.sql` — new tables and columns above; staff roles extended.
- `worker/src/firebase.js` — ID-token verification without an Admin key.
- `worker/src/account.js` — customer API `/api/account/*` and bespoke ordering.
- `worker/src/hq.js`, `worker/src/admin/hq.ui.js` — ENZO HQ server routes and screens; `app.ui.js` gains a plug-in hook; `app.ui.css` gains HQ and measurement-sheet styles.
- `worker/src/lib.js` — 12 roles. `worker/src/admin.js` — owner-only Super Administrator, no self role change, `saveImage` exported. `worker/src/index.js` — routes, order ↔ account link, bespoke prices in the hourly export.
- `worker/wrangler.toml` — public `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`.
- `data/firebase.json`, `data/measurements.json` — public web config; one source of measurement definitions.
- `src/enzo-auth.js`, `src/account.js`, `src/studio.js`, `src/styles.css` — account pages, studio, styles. `src/shop.js` — checkout sends the sign-in token when signed in.
- `scripts/build.js` — account and bespoke pages, self-hosted Firebase SDK, per-page CSP, menu and header links. `scripts/test.js` — crawler status-checks account pages. New tests: `worker/test-accounts.mjs`, `scripts/test-accounts-e2e.js`.
- `package.json` — `firebase` (build-time copy of the browser SDK).

Local test setup: see the headers of `worker/test-accounts.mjs` and `scripts/test-accounts-e2e.js`.
