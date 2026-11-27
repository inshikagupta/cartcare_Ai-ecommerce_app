-- 008: Audit trail and idempotency keys.

CREATE TABLE audit_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     UUID        REFERENCES users (id) ON DELETE SET NULL,
  actor_type   VARCHAR(10) NOT NULL CHECK (actor_type IN ('user', 'ai', 'system')),
  action       VARCHAR(60) NOT NULL,          -- e.g. refund.requested, escalation.created
  entity_type  VARCHAR(40) NOT NULL,          -- e.g. refund, ticket, escalation
  entity_id    UUID,
  metadata     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  ip_address   INET,
  request_id   VARCHAR(64),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX idx_audit_logs_actor ON audit_logs (actor_id, created_at DESC);
CREATE INDEX idx_audit_logs_action ON audit_logs (action, created_at DESC);
CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);

-- Audit logs are append-only: block UPDATE and DELETE at the database level.
-- (TRUNCATE, used only by dev seed/test reset, is a separate privilege.)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% not allowed)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Stores the outcome of a request made with an Idempotency-Key so a retry
-- with the same key returns the original result instead of repeating it.
CREATE TABLE idempotency_keys (
  user_id          UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  scope            VARCHAR(60)  NOT NULL,     -- e.g. refund.create
  idempotency_key  VARCHAR(128) NOT NULL CHECK (length(idempotency_key) >= 8),
  request_hash     CHAR(64)     NOT NULL,     -- SHA-256 of the request body
  status           VARCHAR(20)  NOT NULL DEFAULT 'in_progress'
                   CHECK (status IN ('in_progress', 'completed')),
  response_code    INTEGER,
  response_body    JSONB,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ  NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  PRIMARY KEY (user_id, scope, idempotency_key)
);

CREATE INDEX idx_idempotency_keys_expires ON idempotency_keys (expires_at);
