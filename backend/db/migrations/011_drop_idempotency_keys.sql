-- 011: Remove the standalone idempotency_keys table.
-- Refund idempotency is enforced by refunds.idempotency_key (UNIQUE), checked
-- inside the SAME transaction that creates the refund, while the order row is
-- locked. That is atomic, whereas a separate key table would need its own
-- write that could succeed or fail independently of the refund.

DROP TABLE IF EXISTS idempotency_keys;
