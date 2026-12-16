-- ENZO shop database (Cloudflare D1). Run with: npx wrangler d1 execute enzo-shop --remote --file=schema.sql
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  article TEXT,
  quality TEXT NOT NULL,
  finish TEXT,
  colour TEXT NOT NULL,
  colour_hex TEXT NOT NULL,
  length_m REAL,
  price_pkr INTEGER NOT NULL CHECK (price_pkr > 0),          -- price for the whole piece (suit)
  price_per_m INTEGER CHECK (price_per_m IS NULL OR price_per_m > 0), -- optional price per metre
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),         -- whole pieces in stock
  stock_m REAL NOT NULL DEFAULT 0 CHECK (stock_m >= 0),        -- metres in stock, for sale by the metre
  show_stock INTEGER NOT NULL DEFAULT 0,                       -- 1 = show the count on the product page
  visible INTEGER NOT NULL DEFAULT 1,                          -- 0 = hidden from the shop
  description TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  video TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
  tag TEXT,            -- 'hero' or 'hero-m' for homepage banner photos; NULL for product photos
  pos INTEGER NOT NULL DEFAULT 0,
  url TEXT,            -- set for photos kept in the website repo
  small_url TEXT,
  big BLOB,            -- set for photos uploaded in the admin (1600 px WebP)
  small BLOB,          -- 800 px WebP
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS images_product ON images(product_id, pos);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL      -- JSON
);

CREATE TABLE IF NOT EXISTS customers (
  phone TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT,
  address TEXT,
  orders INTEGER NOT NULL DEFAULT 0,
  spent INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  first_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discounts (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value INTEGER NOT NULL CHECK (value > 0),
  min_total INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  max_uses INTEGER,
  used INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (max_uses IS NULL OR used <= max_uses),
  CHECK (kind = 'fixed' OR value <= 100)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL CHECK (method IN ('delivery', 'pickup')),
  note TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL,
  discount_code TEXT,
  discount INTEGER NOT NULL DEFAULT 0,
  shipping INTEGER NOT NULL DEFAULT 0,
  shipping_note TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
  payment_method TEXT NOT NULL DEFAULT '',
  paid_amount INTEGER NOT NULL DEFAULT 0,
  payment_ref TEXT NOT NULL DEFAULT '',
  refunded INTEGER NOT NULL DEFAULT 0,
  courier TEXT NOT NULL DEFAULT '',
  tracking TEXT NOT NULL DEFAULT '',
  admin_notes TEXT NOT NULL DEFAULT '',
  hold_until TEXT,
  CHECK (refunded <= paid_amount)
);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS orders_phone ON orders(phone);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('piece', 'metre')),
  qty REAL NOT NULL CHECK (qty > 0),
  price INTEGER NOT NULL,
  line_total INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  product TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'replied', 'closed'))
);

-- Shop-only visit counts. No cookies, no IP addresses: one row per day, page, source, country and device.
-- (The separate visit_log table below does keep IP addresses, for the owner's Visitors page.)
CREATE TABLE IF NOT EXISTS visits (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  source TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, source, country, device)
);

-- Visitor log for the owner (admin > Visitors): one row per page view with IP address, country, region, city and device.
-- Personal data: owner only, deleted after 90 days, skipped when the browser sends Do Not Track or Global Privacy Control.
-- The Worker also creates this table itself (worker/src/visitors.js), so no hand-run change is needed.
CREATE TABLE IF NOT EXISTS visit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  path TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS visit_log_at ON visit_log (at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  agent TEXT NOT NULL DEFAULT ''
);

-- Failed logins and order attempts, keyed by a salted hash of the address, never the address itself.
CREATE TABLE IF NOT EXISTS limits (
  key TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS limits_key ON limits(key, at);
