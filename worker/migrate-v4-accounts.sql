-- ENZO shop database v4: customer accounts and ENZO Bespoke (December 2026).
-- Adds new tables only. Existing products, orders, payments, customers and stock are not changed.
-- The one rebuilt table is `users` (staff), so its role list can include the new roles; every staff row is copied as it is.
--
-- Before running on the live database:
--   1. Back up:  npx wrangler d1 export enzo-shop --remote --output=../../enzo-backups/enzo-shop-before-v4.sql
--      (or type /bookmark in Cloudflare > D1 > enzo-shop > Console)
--   2. Run:      npx wrangler d1 execute enzo-shop --remote --file=migrate-v4-accounts.sql
-- Running it twice fails at the users step and changes nothing (it is one transaction in D1).

/* ---------- staff roles: Customer, Sales, Tailoring, Support, Viewer and System roles ---------- */
CREATE TABLE users_v4 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super', 'system', 'store', 'inventory', 'orders', 'finance', 'content', 'customer', 'sales', 'tailoring', 'support', 'viewer')),
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
INSERT INTO users_v4 (id, username, name, role, pass_hash, pass_salt, active, created_at, last_login_at)
  SELECT id, username, name, role, pass_hash, pass_salt, active, created_at, last_login_at FROM users;
DROP TABLE users;
ALTER TABLE users_v4 RENAME TO users;

/* ---------- customer accounts: identity comes from Firebase Authentication ---------- */
-- customer_no is worked out from the row number, so two sign-ups can never get the same ENZO number.
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,                          -- Firebase UID, permanent
  customer_no TEXT GENERATED ALWAYS AS ('ENZO-' || printf('%06d', id)) VIRTUAL,
  email TEXT NOT NULL DEFAULT '',
  email_verified INTEGER NOT NULL DEFAULT 0,
  sign_in TEXT NOT NULL DEFAULT '',                  -- password, google.com
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'individual' CHECK (category IN ('individual', 'retailer', 'wholesaler', 'manufacturer', 'other')),
  business_name TEXT NOT NULL DEFAULT '',
  business_address TEXT NOT NULL DEFAULT '',
  news_ok INTEGER NOT NULL DEFAULT 0,                -- agreed to new-arrival messages
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  suspended_reason TEXT NOT NULL DEFAULT '',
  tokens_valid_after TEXT,                           -- sign-ins older than this are refused (session revoke)
  tier TEXT NOT NULL DEFAULT '',                     -- membership tier key, from settings
  points INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',                    -- staff only, never sent to the customer
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
CREATE INDEX IF NOT EXISTS accounts_created ON accounts(created_at);
CREATE INDEX IF NOT EXISTS accounts_email ON accounts(email);
CREATE INDEX IF NOT EXISTS accounts_phone ON accounts(phone);

CREATE TABLE IF NOT EXISTS account_addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS account_addresses_acc ON account_addresses(account_id);

-- Security events per account: sign-ins, refused requests, suspensions. Written by the server only.
CREATE TABLE IF NOT EXISTS account_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  uid TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now')),
  kind TEXT NOT NULL,                                -- signin, refused, suspended, reactivated, revoked, profile
  detail TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS account_events_acc ON account_events(account_id, at);
CREATE INDEX IF NOT EXISTS account_events_at ON account_events(kind, at);

CREATE TABLE IF NOT EXISTS saved_items (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  list TEXT NOT NULL DEFAULT 'Saved',                -- the customer's own collection name
  slug TEXT NOT NULL,                                -- product slug; the product itself is never copied
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, list, slug)
);

CREATE TABLE IF NOT EXISTS account_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS account_notes_acc ON account_notes(account_id, read, at);

-- Loyalty points: append-only ledger; accounts.points is its running total.
CREATE TABLE IF NOT EXISTS points_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  points INTEGER NOT NULL,
  reason TEXT NOT NULL,
  user TEXT NOT NULL DEFAULT ''
);

/* ---------- ENZO Bespoke ---------- */
CREATE TABLE IF NOT EXISTS measurement_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'body' CHECK (method IN ('body', 'garment')),
  unit TEXT NOT NULL DEFAULT 'in' CHECK (unit IN ('in', 'cm')),
  vals TEXT NOT NULL DEFAULT '{}',                   -- JSON {field id: number in this profile's unit}, as the customer typed it
  fit TEXT NOT NULL DEFAULT 'regular' CHECK (fit IN ('slim', 'regular', 'relaxed', 'custom')),
  prefs TEXT NOT NULL DEFAULT '{}',                  -- JSON notes: shirt, sleeve, shalwar, length, other
  complete INTEGER NOT NULL DEFAULT 0,               -- every measurement filled in
  deleted INTEGER NOT NULL DEFAULT 0,                -- removed by the customer; kept because orders may point at it
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS measurement_profiles_acc ON measurement_profiles(account_id, deleted);

CREATE TABLE IF NOT EXISTS tailoring_designs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('collar', 'sleeve')),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  art TEXT NOT NULL DEFAULT '',                      -- built-in drawing key, used when no photo is uploaded
  image_id INTEGER,                                  -- uploaded photo (images table)
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO tailoring_designs (kind, name, description, art, sort) VALUES
  ('collar', 'Classic band collar', 'A standing band of even height, no points.', 'band', 1),
  ('collar', 'Traditional collar', 'Turn-down shirt collar with points, on a band.', 'shirt', 2),
  ('collar', 'Modern band collar', 'A slimmer band with rounded front corners.', 'band-round', 3),
  ('collar', 'Designer collar', 'Cut-away band with a contrast edge line.', 'cutaway', 4),
  ('collar', 'Custom collar', 'Describe it in your notes, or send a photo on WhatsApp.', 'custom', 5),
  ('sleeve', 'Standard straight cuff', 'A plain straight sleeve end, hemmed.', 'straight', 1),
  ('sleeve', 'Button cuff', 'A shirt cuff closed with one button.', 'button', 2),
  ('sleeve', 'Designer cuff', 'Angled cuff with two buttons.', 'angled', 3),
  ('sleeve', 'Contrast cuff', 'Cuff faced in a contrast shade.', 'contrast', 4),
  ('sleeve', 'Custom sleeve', 'Describe it in your notes, or send a photo on WhatsApp.', 'custom', 5);

-- A bespoke order keeps its own copy (snapshot) of the fabric, prices, measurements and designs,
-- so later changes to a product, a price or a saved profile never change an order already placed.
CREATE TABLE IF NOT EXISTS tailoring_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,                          -- BSP-YYMMDD-XXXX
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  request_key TEXT NOT NULL,                         -- sent by the browser; the same request twice makes one order
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'verifying', 'allocated', 'cutting', 'stitching', 'qc', 'ready', 'dispatched', 'delivered', 'cancelled')),
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  fabric TEXT NOT NULL,                              -- JSON snapshot: code, slug, title, article, colour, grade, price
  suits INTEGER NOT NULL CHECK (suits BETWEEN 1 AND 10),
  package TEXT NOT NULL CHECK (package IN ('standard', 'designer')),
  package_price INTEGER NOT NULL CHECK (package_price >= 0),
  tailoring_total INTEGER NOT NULL,
  fabric_total INTEGER NOT NULL,
  other_charges INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  paid_amount INTEGER NOT NULL DEFAULT 0,
  measurements TEXT NOT NULL,                        -- JSON snapshot: profile name, method, unit, values, fit, notes
  profile_id INTEGER,                                -- the saved profile it was copied from (for reference only)
  collar TEXT NOT NULL DEFAULT '',                   -- JSON snapshot of the chosen design
  sleeve TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL,                            -- JSON snapshot: name, phone, city, address, customer_no
  note TEXT NOT NULL DEFAULT '',
  tailor TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  fabric_allocated INTEGER NOT NULL DEFAULT 0,       -- pieces taken from stock for this order
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (account_id, request_key)
);
CREATE INDEX IF NOT EXISTS tailoring_orders_acc ON tailoring_orders(account_id, created_at);
CREATE INDEX IF NOT EXISTS tailoring_orders_status ON tailoring_orders(status, created_at);

CREATE TABLE IF NOT EXISTS tailoring_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES tailoring_orders(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  user TEXT NOT NULL DEFAULT '',
  public INTEGER NOT NULL DEFAULT 1                  -- 0 = staff note, never shown to the customer
);
CREATE INDEX IF NOT EXISTS tailoring_events_order ON tailoring_events(order_id);

-- shop orders placed while signed in are linked to the account (orders placed as a guest stay unlinked:
-- they are never matched by phone number, because anyone can type someone else's number).
ALTER TABLE orders ADD COLUMN account_id INTEGER;
CREATE INDEX IF NOT EXISTS orders_account ON orders(account_id);

-- stock moves can now point at a bespoke order (kind 'sale', note says so); release uses kind 'release'.
ALTER TABLE stock_moves ADD COLUMN tailoring_id INTEGER;

/* ---------- settings: bespoke prices and membership (edited in ENZO HQ) ---------- */
INSERT OR IGNORE INTO settings (key, value) VALUES ('bespoke', json('{"enabled":true,"standard_price":2500,"designer_price":3200,"standard_includes":["Custom stitching","Standard collar","Standard sleeves","Your own measurements","Your fitting preferences"],"designer_includes":["Custom stitching","Designer collar of your choice","Designer sleeve of your choice","Your own measurements","Your fitting preferences","Premium finishing"],"max_suits":10}'));
INSERT OR IGNORE INTO settings (key, value) VALUES ('membership', json('{"enabled":false,"tiers":[],"points_per_100_pkr":0}'));

INSERT INTO audit (user, action, detail) VALUES ('system', 'Database upgraded to version 4', 'Customer accounts, ENZO Bespoke, new staff roles');
INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '4');
