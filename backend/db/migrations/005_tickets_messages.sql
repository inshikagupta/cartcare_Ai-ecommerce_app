-- 005: Support tickets and their conversation messages.
-- Every AI chat belongs to a ticket, so escalations always have a ticket.

CREATE SEQUENCE ticket_number_seq START WITH 1001;

CREATE TABLE tickets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number  VARCHAR(20)  NOT NULL UNIQUE
                 DEFAULT ('TKT-' || lpad(nextval('ticket_number_seq')::text, 6, '0')),
  customer_id    UUID         NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  order_id       UUID         REFERENCES orders (id) ON DELETE SET NULL,
  subject        VARCHAR(200) NOT NULL CHECK (length(btrim(subject)) > 0),
  description    TEXT         NOT NULL CHECK (length(description) BETWEEN 1 AND 5000),
  category       VARCHAR(20)  NOT NULL
                 CHECK (category IN ('order_issue', 'refund', 'delivery', 'product', 'account', 'general')),
  status         VARCHAR(20)  NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open', 'in_progress', 'awaiting_customer', 'escalated', 'resolved', 'closed')),
  priority       VARCHAR(10)  NOT NULL DEFAULT 'medium'
                 CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  assigned_to    UUID         REFERENCES users (id) ON DELETE SET NULL,
  resolved_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

ALTER SEQUENCE ticket_number_seq OWNED BY tickets.ticket_number;

CREATE INDEX idx_tickets_customer_created ON tickets (customer_id, created_at DESC);
CREATE INDEX idx_tickets_status_priority ON tickets (status, priority, created_at DESC);
CREATE INDEX idx_tickets_order ON tickets (order_id);
CREATE INDEX idx_tickets_assigned_to ON tickets (assigned_to);
-- Admin search box: subject ILIKE '%term%'
CREATE INDEX idx_tickets_subject_trgm ON tickets USING gin (subject gin_trgm_ops);

CREATE TRIGGER trg_tickets_updated_at
  BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    UUID        NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  -- customer/agent: written by a person; ai: model reply; system: status
  -- events; tool: record of a backend tool call (hidden from customers).
  sender_type  VARCHAR(10) NOT NULL
               CHECK (sender_type IN ('customer', 'ai', 'agent', 'system', 'tool')),
  sender_id    UUID        REFERENCES users (id) ON DELETE RESTRICT,
  content      TEXT        NOT NULL CHECK (length(content) BETWEEN 1 AND 20000),
  metadata     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Human messages must say who wrote them; machine messages must not.
  CONSTRAINT chk_messages_sender CHECK (
    (sender_type IN ('customer', 'agent') AND sender_id IS NOT NULL)
    OR (sender_type IN ('ai', 'system', 'tool') AND sender_id IS NULL)
  )
);

-- Load a conversation in order.
CREATE INDEX idx_messages_ticket_created ON messages (ticket_id, created_at);
