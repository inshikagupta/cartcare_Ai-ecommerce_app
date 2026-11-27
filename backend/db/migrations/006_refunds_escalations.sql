-- 006: Refunds and escalations.
-- Refund lifecycle:
--   ≤ ₹5,000 and eligible : approved → completed (simulated gateway)  [or failed]
--   > ₹5,000              : pending_review → (staff) approved → completed | rejected

CREATE TABLE refunds (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id           UUID          NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
  ticket_id          UUID          REFERENCES tickets (id) ON DELETE SET NULL,
  requested_by       UUID          NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  amount_paise       BIGINT        NOT NULL CHECK (amount_paise > 0),
  reason             TEXT          NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  status             VARCHAR(20)   NOT NULL DEFAULT 'pending_review'
                     CHECK (status IN ('pending_review', 'approved', 'rejected', 'completed', 'failed')),
  source             VARCHAR(20)   NOT NULL CHECK (source IN ('ai_agent', 'customer_form')),
  reviewed_by        UUID          REFERENCES users (id) ON DELETE RESTRICT,
  reviewed_at        TIMESTAMPTZ,
  review_note        TEXT,
  gateway_reference  VARCHAR(64)   UNIQUE,
  idempotency_key    VARCHAR(128)  UNIQUE,
  processed_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
  -- A completed refund must carry its (simulated) payment reference.
  CONSTRAINT chk_refunds_completed_has_reference
    CHECK (status <> 'completed' OR (gateway_reference IS NOT NULL AND processed_at IS NOT NULL)),
  CONSTRAINT chk_refunds_rejected_is_reviewed
    CHECK (status <> 'rejected' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

-- DUPLICATE PROTECTION (database level): at most ONE in-flight refund per
-- order. A second concurrent request fails with a unique violation even if
-- application checks were somehow bypassed.
CREATE UNIQUE INDEX uq_refunds_one_open_per_order
  ON refunds (order_id)
  WHERE status IN ('pending_review', 'approved');

CREATE INDEX idx_refunds_order ON refunds (order_id);
CREATE INDEX idx_refunds_requested_by ON refunds (requested_by, created_at DESC);
CREATE INDEX idx_refunds_status ON refunds (status, created_at DESC);
CREATE INDEX idx_refunds_ticket ON refunds (ticket_id);

CREATE TRIGGER trg_refunds_updated_at
  BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE escalations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id        UUID        NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  refund_id        UUID        REFERENCES refunds (id) ON DELETE SET NULL,
  summary          TEXT        NOT NULL CHECK (length(summary) BETWEEN 1 AND 4000),
  reason           VARCHAR(30) NOT NULL
                   CHECK (reason IN ('refund_above_limit', 'customer_request', 'policy_exception',
                                     'ai_unable_to_resolve', 'other')),
  priority         VARCHAR(10) NOT NULL DEFAULT 'medium'
                   CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status           VARCHAR(20) NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open', 'info_requested', 'resolved')),
  created_by_type  VARCHAR(10) NOT NULL CHECK (created_by_type IN ('ai', 'system', 'agent')),
  assigned_to      UUID        REFERENCES users (id) ON DELETE SET NULL,
  decision         VARCHAR(20) CHECK (decision IN ('approved', 'rejected', 'info_requested')),
  decision_note    TEXT,
  decided_by       UUID        REFERENCES users (id) ON DELETE RESTRICT,
  decided_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_escalations_resolved_is_decided
    CHECK (status <> 'resolved' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);

-- One escalation per refund, and one open escalation per ticket (stops the
-- AI from creating duplicates if it calls escalate_to_human repeatedly).
CREATE UNIQUE INDEX uq_escalations_refund ON escalations (refund_id) WHERE refund_id IS NOT NULL;
CREATE UNIQUE INDEX uq_escalations_one_open_per_ticket
  ON escalations (ticket_id)
  WHERE status IN ('open', 'info_requested');

CREATE INDEX idx_escalations_status ON escalations (status, priority, created_at DESC);
CREATE INDEX idx_escalations_ticket ON escalations (ticket_id);

CREATE TRIGGER trg_escalations_updated_at
  BEFORE UPDATE ON escalations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
