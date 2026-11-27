const { z } = require('zod');
const { uuid, pagination } = require('./common.schemas');

const escalationIdParamSchema = z.object({ id: uuid });

const listEscalationsQuerySchema = z.object({
  // 'active' = open + info_requested
  status: z.enum(['active', 'open', 'info_requested', 'resolved']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  reason: z.enum(['refund_above_limit', 'customer_request', 'policy_exception', 'ai_unable_to_resolve', 'other']).optional(),
  ...pagination,
});

const note = z.string().transform((s) => s.replace(/\u0000/g, '').trim()).pipe(z.string().max(2000));

const decisionSchema = z
  .strictObject({
    decision: z.enum(['approve', 'reject', 'request_info']),
    note: note.optional(),
  })
  .superRefine((body, ctx) => {
    // Rejections and questions are shown to the customer, so they need text.
    if (body.decision !== 'approve' && (!body.note || body.note.length < 5)) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'is required (at least 5 characters) to reject or request information' });
    }
  });

module.exports = { escalationIdParamSchema, listEscalationsQuerySchema, decisionSchema };
