const { z } = require('zod');
const { uuid, pagination } = require('./common.schemas');
const { parseOrderRef } = require('../utils/orderRef');

const REFUND_STATUSES = ['pending_review', 'approved', 'rejected', 'completed', 'failed'];
const MAX_REFUND_PAISE = 10_000_000_00; // ₹1 crore — sanity cap, real limits come from the order

const text = (min, max) =>
  z.string().transform((s) => s.replace(/\u0000/g, '').trim()).pipe(z.string().min(min, `must be at least ${min} characters`).max(max));

const refundIdParamSchema = z.object({ id: uuid });

const createRefundSchema = z.strictObject({
  orderRef: z.string().trim().refine((v) => parseOrderRef(v) !== null, 'must be an order number like ORD-10001'),
  // Integer paise (₹1,499.00 = 149900). The frontend converts rupees → paise.
  amountPaise: z.number().int('must be a whole number of paise').positive().max(MAX_REFUND_PAISE),
  reason: text(5, 1000),
  ticketId: uuid.optional(),
});

// Required on POST /api/refunds: the browser generates one key per refund
// attempt, so double-clicks and network retries cannot create duplicates.
const idempotencyHeaderSchema = z.object({
  'idempotency-key': z
    .string({ error: 'Idempotency-Key header is required' })
    .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Idempotency-Key must be 8–100 characters of letters, digits, - or _'),
});

const listMyRefundsQuerySchema = z.object({
  status: z.enum(REFUND_STATUSES).optional(),
  ...pagination,
});

const adminListRefundsQuerySchema = z.object({
  status: z.enum(REFUND_STATUSES).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  ...pagination,
});

const approveRefundSchema = z.strictObject({
  note: text(1, 2000).optional(), // internal note
});

const rejectRefundSchema = z.strictObject({
  note: text(5, 2000), // shown to the customer — required
});

module.exports = {
  REFUND_STATUSES, refundIdParamSchema, createRefundSchema, idempotencyHeaderSchema,
  listMyRefundsQuerySchema, adminListRefundsQuerySchema, approveRefundSchema, rejectRefundSchema,
};
