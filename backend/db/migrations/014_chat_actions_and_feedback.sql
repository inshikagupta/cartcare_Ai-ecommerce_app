-- 014: Chat improvements.
--
-- chat_actions: actions the AI PROPOSES but the CUSTOMER must confirm
-- (e.g. "Refund ₹1,499 for ORD-50001? [Confirm] [Cancel]"). The AI can never
-- execute these itself; the confirm endpoint runs the normal RefundService
-- (all rules re-checked). Single use: pending → confirmed | cancelled | expired.
CREATE TABLE chat_actions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    UUID        NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  customer_id  UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type         VARCHAR(30) NOT NULL CHECK (type IN ('refund_confirmation')),
  payload      JSONB       NOT NULL,
  status       VARCHAR(20) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
  result       JSONB,
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 minutes'),
  decided_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT chk_chat_actions_decided CHECK (status = 'pending' OR decided_at IS NOT NULL)
);

CREATE INDEX idx_chat_actions_ticket ON chat_actions (ticket_id, created_at DESC);
-- At most one pending confirmation per ticket (a newer proposal replaces it).
CREATE UNIQUE INDEX uq_chat_actions_one_pending ON chat_actions (ticket_id) WHERE status = 'pending';

-- message_feedback: 👍/👎 on AI replies, reviewed by staff ("AI quality").
CREATE TABLE message_feedback (
  message_id   UUID PRIMARY KEY REFERENCES messages (id) ON DELETE CASCADE,
  ticket_id    UUID        NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  customer_id  UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  rating       VARCHAR(4)  NOT NULL CHECK (rating IN ('up', 'down')),
  comment      TEXT        CHECK (comment IS NULL OR length(comment) <= 1000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_message_feedback_rating ON message_feedback (rating, created_at DESC);

CREATE TRIGGER trg_message_feedback_updated_at
  BEFORE UPDATE ON message_feedback
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
