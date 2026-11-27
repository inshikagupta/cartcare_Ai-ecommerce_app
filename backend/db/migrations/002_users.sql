-- 002: Users (customers, support agents, admins).
-- Users are deactivated (is_active = false), never hard-deleted, because
-- orders, tickets, refunds and audit logs reference them.

CREATE TABLE users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           VARCHAR(100) NOT NULL CHECK (length(btrim(name)) > 0),
  email          CITEXT       NOT NULL UNIQUE CHECK (length(email) <= 254),
  password_hash  TEXT         NOT NULL,
  role           VARCHAR(20)  NOT NULL DEFAULT 'customer'
                 CHECK (role IN ('customer', 'agent', 'admin')),
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_role ON users (role);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
