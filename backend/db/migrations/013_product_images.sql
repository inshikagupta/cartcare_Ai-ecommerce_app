-- 013: Optional product image URL.
-- HTTPS only (no http:, javascript: or data: URLs) — enforced here as a
-- backstop and again by request validation.

ALTER TABLE products
  ADD COLUMN image_url VARCHAR(500)
    CHECK (image_url IS NULL OR image_url ~ '^https://[^\s"''<>]+$');
