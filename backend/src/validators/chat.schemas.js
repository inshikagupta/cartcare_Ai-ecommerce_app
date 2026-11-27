const { z } = require('zod');
const { parseOrderRef } = require('../utils/orderRef');

// Customer chat text: NUL removed, trimmed, max 2,000 characters (limits
// prompt-stuffing and token cost).
const chatText = z
  .string()
  .transform((s) => s.replace(/\u0000/g, '').trim())
  .pipe(z.string().min(1, 'cannot be empty').max(2000, 'must be at most 2000 characters'));

const chatMessageSchema = z.strictObject({ message: chatText });

const startChatSchema = z.strictObject({
  message: chatText,
  orderRef: z.string().trim().refine((v) => parseOrderRef(v) !== null, 'must be an order number like ORD-10001').optional(),
});

const { uuid } = require('./common.schemas');

const actionParamsSchema = z.object({ id: uuid, actionId: uuid });
const messageParamsSchema = z.object({ id: uuid, messageId: uuid });

const feedbackSchema = z.strictObject({
  rating: z.enum(['up', 'down']),
  comment: z.string().transform((s) => s.replace(/\u0000/g, '').trim()).pipe(z.string().max(1000)).optional(),
});

const aiQualityQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

module.exports = { chatMessageSchema, startChatSchema, actionParamsSchema, messageParamsSchema, feedbackSchema, aiQualityQuerySchema };
