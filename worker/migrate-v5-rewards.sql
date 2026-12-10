-- v5: loyalty points that turn into vouchers (ENZO's own, or a partner brand's).
-- Adds tables only, plus one column on orders. Nothing existing is changed or removed.
-- Run once: npx wrangler d1 execute enzo-shop --remote --file=migrate-v5-rewards.sql (take a /bookmark first)

-- What a customer can spend points on. Set up in ENZO HQ > Membership.
CREATE TABLE IF NOT EXISTS rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('enzo', 'partner')),   -- enzo: money off ENZO products; partner: a code from another brand
  name TEXT NOT NULL,                                        -- what the customer sees, e.g. "Rs 100 off ENZO fabric"
  partner TEXT NOT NULL DEFAULT '',                          -- partner brand name, partner rewards only
  value_pkr INTEGER NOT NULL DEFAULT 0 CHECK (value_pkr >= 0),   -- money off, ENZO rewards only
  min_total INTEGER NOT NULL DEFAULT 0 CHECK (min_total >= 0),   -- smallest bag total the voucher works on
  cost_points INTEGER NOT NULL CHECK (cost_points > 0),
  valid_days INTEGER NOT NULL DEFAULT 90 CHECK (valid_days BETWEEN 1 AND 730),
  terms TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Codes received from a partner brand, given out one per redemption.
CREATE TABLE IF NOT EXISTS partner_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reward_id INTEGER NOT NULL REFERENCES rewards(id),
  code TEXT NOT NULL,
  voucher_code TEXT UNIQUE,                                  -- set when a customer receives it
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (reward_id, code)
);

-- A voucher a customer holds. Copies the reward's terms so later edits to the reward never change it.
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,                                 -- EV-xxxxxxxx (ENZO) or PV-xxxxxxxx (partner)
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  reward_id INTEGER REFERENCES rewards(id),
  kind TEXT NOT NULL CHECK (kind IN ('enzo', 'partner')),
  name TEXT NOT NULL,
  partner TEXT NOT NULL DEFAULT '',
  partner_code TEXT NOT NULL DEFAULT '',
  value_pkr INTEGER NOT NULL DEFAULT 0,
  min_total INTEGER NOT NULL DEFAULT 0,
  terms TEXT NOT NULL DEFAULT '',
  cost_points INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'used', 'cancelled')),
  order_ref TEXT,
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS vouchers_account ON vouchers (account_id, status);

-- One row per voucher used on an order: the primary key makes a second use of the same code fail.
CREATE TABLE IF NOT EXISTS voucher_uses (
  code TEXT PRIMARY KEY,
  order_ref TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Points already given for an order, so marking it delivered twice never pays twice.
ALTER TABLE orders ADD COLUMN points_awarded INTEGER NOT NULL DEFAULT 0;
