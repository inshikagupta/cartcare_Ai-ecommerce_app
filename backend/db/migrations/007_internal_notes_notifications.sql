-- 007: Staff-only internal notes and in-app notifications.

CREATE TABLE internal_notes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id      UUID        NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  escalation_id  UUID        REFERENCES escalations (id) ON DELETE SET NULL,
  author_id      UUID        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  body           TEXT        NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_internal_notes_ticket ON internal_notes (ticket_id, created_at);

CREATE TABLE notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type        VARCHAR(40)  NOT NULL,
  title       VARCHAR(200) NOT NULL,
  body        TEXT,
  link        VARCHAR(300),
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user_created ON notifications (user_id, created_at DESC);
-- Fast "unread count" badge.
CREATE INDEX idx_notifications_user_unread ON notifications (user_id) WHERE read_at IS NULL;
