-- 012: Product catalog + customer self-service ordering.
-- Customers place their own orders from products managed by the admin.
-- Prices ALWAYS come from this table (never from the browser); order_items
-- keep a snapshot of name/category/price so later catalog edits never change
-- past orders or their refund eligibility.

CREATE TABLE products (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku          VARCHAR(40)  NOT NULL UNIQUE CHECK (sku ~ '^[A-Z0-9-]{3,40}$'),
  name         VARCHAR(200) NOT NULL CHECK (length(btrim(name)) > 0),
  description  TEXT         CHECK (description IS NULL OR length(description) <= 2000),
  category     VARCHAR(30)  NOT NULL REFERENCES refund_policies (category) ON UPDATE CASCADE,
  price_paise  BIGINT       NOT NULL CHECK (price_paise > 0),
  stock        INTEGER      NOT NULL DEFAULT 0 CHECK (stock >= 0),
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_products_active_category ON products (is_active, category);
CREATE INDEX idx_products_name_trgm ON products USING gin (name gin_trgm_ops);

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Link order lines to the catalog (NULL for legacy/demo rows).
ALTER TABLE order_items
  ADD COLUMN product_id UUID REFERENCES products (id) ON DELETE RESTRICT;
CREATE INDEX idx_order_items_product ON order_items (product_id);

ALTER TABLE orders
  ADD COLUMN shipped_at        TIMESTAMPTZ,
  ADD COLUMN cancelled_at      TIMESTAMPTZ,
  -- Simulated checkout payment reference (no real payment is taken).
  ADD COLUMN payment_reference VARCHAR(64) UNIQUE,
  -- Prevents a double-clicked "Place order" from creating two orders.
  ADD COLUMN idempotency_key   VARCHAR(128) UNIQUE,
  ADD CONSTRAINT chk_orders_shipped_after_order CHECK (shipped_at IS NULL OR shipped_at >= ordered_at),
  ADD CONSTRAINT chk_orders_cancelled_has_date CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL OR payment_reference IS NULL);

-- Fulfilment job scans by status + timestamps.
CREATE INDEX idx_orders_status_ordered ON orders (status, ordered_at);
