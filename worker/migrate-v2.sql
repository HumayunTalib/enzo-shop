-- ENZO shop database upgrade, version 1 -> 2. Run once, after a backup:
--   npx wrangler d1 export enzo-shop --remote --output ../../enzo-backups/before-v2.sql
--   npx wrangler d1 execute enzo-shop --remote --file=migrate-v2.sql
-- Keeps every existing row. Adds: product status, grade, cost, SEO; thaan (bolt) inventory;
-- an auditable stock log; payments ledger; expenses; staff accounts and roles; audit log; notifications;
-- and the eight order statuses (pending ... refunded).
PRAGMA defer_foreign_keys = true;

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

/* ---------- products ---------- */
ALTER TABLE products ADD COLUMN status TEXT NOT NULL DEFAULT 'active';   -- active, draft, archived
ALTER TABLE products ADD COLUMN grade TEXT;                              -- 'A', 'B' or NULL (not set)
ALTER TABLE products ADD COLUMN fabric_type TEXT;
ALTER TABLE products ADD COLUMN cost_price INTEGER;                      -- cost of one whole piece, PKR
ALTER TABLE products ADD COLUMN cost_per_m INTEGER;                      -- cost of one metre, PKR
ALTER TABLE products ADD COLUMN seo_title TEXT;
ALTER TABLE products ADD COLUMN seo_desc TEXT;
UPDATE products SET status = CASE WHEN visible = 1 THEN 'active' ELSE 'draft' END;

ALTER TABLE customers ADD COLUMN email TEXT NOT NULL DEFAULT '';

/* ---------- orders: rebuilt with the new statuses ---------- */
CREATE TABLE orders_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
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
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'processing', 'ready', 'dispatched', 'delivered', 'cancelled', 'refunded')),
  payment_method TEXT NOT NULL DEFAULT '',
  paid_amount INTEGER NOT NULL DEFAULT 0,
  payment_ref TEXT NOT NULL DEFAULT '',
  refunded INTEGER NOT NULL DEFAULT 0,
  courier TEXT NOT NULL DEFAULT '',
  tracking TEXT NOT NULL DEFAULT '',
  admin_notes TEXT NOT NULL DEFAULT '',
  hold_until TEXT,
  cancel_reason TEXT NOT NULL DEFAULT '',
  CHECK (refunded <= paid_amount)
);
INSERT INTO orders_v2 (id, ref, created_at, updated_at, name, phone, city, address, method, note, subtotal, discount_code, discount, shipping, shipping_note, total, status, payment_method, paid_amount, payment_ref, refunded, courier, tracking, admin_notes, hold_until)
  SELECT id, ref, created_at, updated_at, name, phone, city, address, method, note, subtotal, discount_code, discount, shipping, shipping_note, total,
    CASE status WHEN 'new' THEN 'pending' WHEN 'packed' THEN 'ready' WHEN 'shipped' THEN 'dispatched' ELSE status END,
    payment_method, paid_amount, payment_ref, refunded, courier, tracking, admin_notes, hold_until
  FROM orders;

CREATE TABLE order_items_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders_v2(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  article TEXT,
  category TEXT,
  colour TEXT,
  grade TEXT,
  unit TEXT NOT NULL CHECK (unit IN ('piece', 'metre')),
  qty REAL NOT NULL CHECK (qty > 0),
  price INTEGER NOT NULL,
  unit_cost INTEGER,             -- cost per piece or metre when the order was placed, if known
  line_total INTEGER NOT NULL
);
INSERT INTO order_items_v2 (id, order_id, product_id, code, title, article, category, colour, grade, unit, qty, price, unit_cost, line_total)
  SELECT oi.id, oi.order_id, oi.product_id, oi.code, oi.title, p.article, p.quality, p.colour, NULL, oi.unit, oi.qty, oi.price, NULL, oi.line_total
  FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id;

CREATE TABLE order_events_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders_v2(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  text TEXT NOT NULL,
  user TEXT NOT NULL DEFAULT ''
);
INSERT INTO order_events_v2 (id, order_id, at, text) SELECT id, order_id, at, text FROM order_events;

DROP TABLE order_items;
DROP TABLE order_events;
DROP TABLE orders;
ALTER TABLE orders_v2 RENAME TO orders;
ALTER TABLE order_items_v2 RENAME TO order_items;
ALTER TABLE order_events_v2 RENAME TO order_events;
CREATE INDEX IF NOT EXISTS orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS order_items_product ON order_items(product_id);
CREATE INDEX IF NOT EXISTS order_events_order ON order_events(order_id);

/* ---------- textile inventory ---------- */
CREATE TABLE IF NOT EXISTS thaans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,                       -- thaan number written on the roll
  grade TEXT NOT NULL DEFAULT 'A' CHECK (grade IN ('A', 'B')),
  metres_in REAL NOT NULL CHECK (metres_in > 0),
  metres_left REAL NOT NULL CHECK (metres_left >= 0),
  cost_per_m INTEGER CHECK (cost_per_m IS NULL OR cost_per_m >= 0),
  location TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS thaans_product ON thaans(product_id, received_at);

-- Every change to stock, signed: + adds stock, - removes it.
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  thaan_id INTEGER REFERENCES thaans(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'receive', 'sale', 'release', 'damage', 'wastage', 'adjust', 'return', 'transfer')),
  unit TEXT NOT NULL CHECK (unit IN ('piece', 'metre')),
  qty REAL NOT NULL,
  order_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  user TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS stock_moves_product ON stock_moves(product_id, at);
CREATE INDEX IF NOT EXISTS stock_moves_order ON stock_moves(order_id);
CREATE INDEX IF NOT EXISTS stock_moves_at ON stock_moves(at);

-- opening balance = stock now + what open orders already took, so the log adds up to today's stock
INSERT INTO stock_moves (at, product_id, kind, unit, qty, note, user)
  SELECT '2000-01-01 00:00:00', p.id, 'opening', 'piece', p.stock + COALESCE((SELECT SUM(oi.qty) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND oi.unit = 'piece' AND o.status != 'cancelled'), 0), 'Stock when the inventory log started', 'system'
  FROM products p WHERE p.stock > 0 OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id AND oi.unit = 'piece');
INSERT INTO stock_moves (at, product_id, kind, unit, qty, note, user)
  SELECT '2000-01-01 00:00:00', p.id, 'opening', 'metre', p.stock_m + COALESCE((SELECT SUM(oi.qty) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND oi.unit = 'metre' AND o.status != 'cancelled'), 0), 'Stock when the inventory log started', 'system'
  FROM products p WHERE p.stock_m > 0 OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id AND oi.unit = 'metre');
-- the one sale already placed before the log started, so sold figures stay right
INSERT INTO stock_moves (at, product_id, kind, unit, qty, order_id, note, user)
  SELECT o.created_at, oi.product_id, 'sale', oi.unit, -oi.qty, o.id, 'Order ' || o.ref || ' (before the log started)', 'system'
  FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled';

/* ---------- money ---------- */
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'refund', 'failed')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  method TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  user TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS payments_at ON payments(at);
INSERT INTO payments (order_id, at, kind, amount, method, reference, user)
  SELECT id, updated_at, 'payment', paid_amount, payment_method, payment_ref, 'system' FROM orders WHERE paid_amount > 0;
INSERT INTO payments (order_id, at, kind, amount, user)
  SELECT id, updated_at, 'refund', refunded, 'system' FROM orders WHERE refunded > 0;

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  note TEXT NOT NULL DEFAULT '',
  user TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS expenses_day ON expenses(day);

/* ---------- people and accountability ---------- */
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super', 'store', 'inventory', 'orders', 'finance', 'content')),
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
ALTER TABLE sessions ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0;   -- 0 = the owner account
DELETE FROM sessions;                                                  -- everyone signs in again

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS audit_at ON audit(at);
CREATE INDEX IF NOT EXISTS audit_entity ON audit(entity, entity_id);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS notifications_at ON notifications(read, at);

INSERT INTO audit (user, action, detail) VALUES ('system', 'Database upgraded to version 2', 'Order statuses: new -> pending, packed -> ready, shipped -> dispatched');
INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '2');
