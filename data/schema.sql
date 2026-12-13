-- Target database schema for when you move off data/catalog.json.
-- Each top-level array in catalog.json maps 1:1 to a table below,
-- and each JSON field maps to the column of the same name (camelCase -> snake_case).
-- Written for PostgreSQL; adjust types slightly for MySQL/SQLite.

CREATE TABLE brands (
  id          TEXT PRIMARY KEY,            -- e.g. 'aurora'
  name        TEXT NOT NULL,
  logo_url    TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE sub_brands (
  id          TEXT PRIMARY KEY,            -- e.g. 'aurora-classic'
  brand_id    TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX idx_sub_brands_brand ON sub_brands(brand_id);

CREATE TABLE products (
  id                    TEXT PRIMARY KEY,  -- stable id, usually the SKU lower-cased
  sku                   TEXT NOT NULL UNIQUE,
  sub_brand_id          TEXT NOT NULL REFERENCES sub_brands(id) ON DELETE CASCADE,
  category              TEXT,              -- group inside a sub-brand, e.g. 'Sockets'
  name                  TEXT NOT NULL,
  spec                  TEXT,              -- 'C series 10kA', '6 mtr x 17 mm'
  unit                  TEXT,              -- '1 pc', 'Packet of 100', 'Box of 30 pcs'
  mrp                   NUMERIC(12,2),
  image_url             TEXT,
  note                  TEXT,
  tags                  TEXT[] NOT NULL DEFAULT '{}',
  attributes            JSONB NOT NULL DEFAULT '{}',  -- extra sheet columns: {"Points": "2", ...}
  partner_discount_pct  NUMERIC(5,2) CHECK (partner_discount_pct BETWEEN 0 AND 100),
  active                BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX idx_products_sub_brand ON products(sub_brand_id);

-- One row per product, per tier, per effective date.
-- Keeps price history: the current price is the latest row with effective_from <= today.
-- 'customer' rows hold the sheet price. 'partner' rows are only needed for a fixed
-- partner price; otherwise partner = customer x (1 - products.partner_discount_pct/100).
CREATE TABLE product_prices (
  product_id      TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  tier            TEXT NOT NULL CHECK (tier IN ('customer', 'partner')),
  amount          NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  effective_from  DATE NOT NULL,
  PRIMARY KEY (product_id, tier, effective_from)
);

-- Convenience view: current price per product and tier.
CREATE VIEW current_prices AS
SELECT DISTINCT ON (product_id, tier)
       product_id, tier, amount, effective_from
FROM   product_prices
WHERE  effective_from <= CURRENT_DATE
ORDER  BY product_id, tier, effective_from DESC;

-- Saved quotes (data/quotes.json today). Line prices are a snapshot taken at save time.
CREATE TABLE quotes (
  id          TEXT PRIMARY KEY,               -- 16 hex chars
  name        TEXT NOT NULL DEFAULT '',
  tier        TEXT NOT NULL CHECK (tier IN ('customer', 'partner')),
  total       NUMERIC(14,2) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE quote_lines (
  quote_id    TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  line_no     INTEGER NOT NULL,
  product_id  TEXT NOT NULL,                  -- no FK: a quote outlives a deleted product
  sku         TEXT NOT NULL,
  name        TEXT NOT NULL,
  spec        TEXT,
  unit        TEXT,
  qty         INTEGER NOT NULL CHECK (qty > 0),
  unit_price  NUMERIC(12,2),                  -- NULL = no price for this tier at save time
  PRIMARY KEY (quote_id, line_no)
);
