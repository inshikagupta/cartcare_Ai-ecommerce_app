-- 003: Category-specific refund policies.
-- This table is the SOURCE OF TRUTH for eligibility checks in RefundService.
-- backend/policies/return-policy.md (Phase 9) explains the same rules in prose
-- for the AI; a test keeps the two consistent.
-- Policies are reference data, so they live in a migration (not the seed)
-- and survive re-seeding.

CREATE TABLE refund_policies (
  category            VARCHAR(30) PRIMARY KEY CHECK (category ~ '^[a-z_]+$'),
  display_name        VARCHAR(60) NOT NULL,
  return_window_days  INTEGER     NOT NULL CHECK (return_window_days >= 0),
  is_returnable       BOOLEAN     NOT NULL,
  description         TEXT        NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A non-returnable category cannot have a return window.
  CONSTRAINT chk_refund_policies_window CHECK (is_returnable OR return_window_days = 0)
);

CREATE TRIGGER trg_refund_policies_updated_at
  BEFORE UPDATE ON refund_policies
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO refund_policies (category, display_name, return_window_days, is_returnable, description) VALUES
  ('electronics', 'Electronics',        7,  TRUE,  'Returnable within 7 days of delivery.'),
  ('apparel',     'Apparel & Footwear', 30, TRUE,  'Returnable within 30 days of delivery.'),
  ('home',        'Home & Kitchen',     15, TRUE,  'Returnable within 15 days of delivery.'),
  ('books',       'Books',              10, TRUE,  'Returnable within 10 days of delivery.'),
  ('beauty',      'Beauty & Personal Care', 0, FALSE, 'Non-returnable for hygiene reasons. Damaged or defective items are reviewed by support staff.'),
  ('groceries',   'Groceries',          0,  FALSE, 'Non-returnable (perishable). Damaged or incorrect items are reviewed by support staff.');
