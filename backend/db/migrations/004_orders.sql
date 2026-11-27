-- 004: Orders and order items (mock commerce data).
-- Money is stored in paise (BIGINT). Human-readable order numbers (ORD-10001)
-- are what customers type in chat; UUIDs stay internal.

CREATE SEQUENCE order_number_seq START WITH 50001;

CREATE TABLE orders (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number        VARCHAR(20) NOT NULL UNIQUE
                      DEFAULT ('ORD-' || nextval('order_number_seq')),
  customer_id         UUID        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status              VARCHAR(20) NOT NULL DEFAULT 'placed'
                      CHECK (status IN ('placed', 'shipped', 'delivered', 'cancelled', 'returned')),
  total_amount_paise  BIGINT      NOT NULL CHECK (total_amount_paise >= 0),
  currency            CHAR(3)     NOT NULL DEFAULT 'INR',
  shipping_city       VARCHAR(80),
  ordered_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A delivered order must have a delivery date (return windows depend on it).
  CONSTRAINT chk_orders_delivered_has_date CHECK (status <> 'delivered' OR delivered_at IS NOT NULL),
  CONSTRAINT chk_orders_delivery_after_order CHECK (delivered_at IS NULL OR delivered_at >= ordered_at)
);

ALTER SEQUENCE order_number_seq OWNED BY orders.order_number;

-- "My orders, newest first" — the most common customer query.
CREATE INDEX idx_orders_customer_ordered ON orders (customer_id, ordered_at DESC);
CREATE INDEX idx_orders_status ON orders (status);

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE order_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          UUID         NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_name      VARCHAR(200) NOT NULL,
  sku               VARCHAR(40)  NOT NULL,
  -- FK guarantees every item has a refund policy.
  category          VARCHAR(30)  NOT NULL REFERENCES refund_policies (category) ON UPDATE CASCADE,
  quantity          INTEGER      NOT NULL CHECK (quantity > 0),
  unit_price_paise  BIGINT       NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise  BIGINT       GENERATED ALWAYS AS (quantity * unit_price_paise) STORED,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_items_order ON order_items (order_id);
CREATE INDEX idx_order_items_category ON order_items (category);
