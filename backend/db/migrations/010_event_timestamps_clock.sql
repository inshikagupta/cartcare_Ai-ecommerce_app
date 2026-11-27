-- 010: Use clock_timestamp() for event-style rows.
-- now() returns the time the TRANSACTION started, so several messages
-- inserted in one transaction (e.g. a customer reply + a system message, or
-- AI tool-call records + the AI reply) would share the same created_at and
-- display in random order. clock_timestamp() is the actual insert time.

ALTER TABLE messages       ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE internal_notes ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE notifications  ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE audit_logs     ALTER COLUMN created_at SET DEFAULT clock_timestamp();
