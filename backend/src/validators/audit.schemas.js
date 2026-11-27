const { z } = require('zod');
const { uuid } = require('./common.schemas');

const listAuditLogsQuerySchema = z.object({
  action: z.string().trim().regex(/^[a-z_]+\.[a-z_]+$/, 'must look like refund.approved').optional(),
  entityType: z.string().trim().regex(/^[a-z_]+$/).optional(),
  entityId: uuid.optional(),
  actorType: z.enum(['user', 'ai', 'system']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

module.exports = { listAuditLogsQuerySchema };
