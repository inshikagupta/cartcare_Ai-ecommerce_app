const { z } = require('zod');
const { pagination, uuid } = require('./common.schemas');

const listUsersQuerySchema = z.object({
  role: z.enum(['customer', 'agent', 'admin']).optional(),
  ...pagination,
});

// Staff accounts get a stronger minimum than customers (12 vs 8 characters).
const staffPassword = z
  .string()
  .min(12, 'must be at least 12 characters')
  .max(72, 'must be at most 72 characters')
  .regex(/[A-Za-z]/, 'must contain at least one letter')
  .regex(/[0-9]/, 'must contain at least one number');

const createStaffSchema = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('must be a valid email address')),
  password: staffPassword,
  role: z.enum(['agent', 'admin']),
});

const userIdParamSchema = z.object({ id: uuid });
const setActiveSchema = z.strictObject({ isActive: z.boolean() });

module.exports = { listUsersQuerySchema, createStaffSchema, userIdParamSchema, setActiveSchema, staffPassword };
