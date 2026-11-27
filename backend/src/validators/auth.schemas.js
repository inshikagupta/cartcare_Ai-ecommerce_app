const { z } = require('zod');

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('must be a valid email address'));

// bcrypt only uses the first 72 bytes of a password, so cap the length.
const newPassword = z
  .string()
  .min(8, 'must be at least 8 characters')
  .max(72, 'must be at most 72 characters')
  .regex(/[A-Za-z]/, 'must contain at least one letter')
  .regex(/[0-9]/, 'must contain at least one number');

// strictObject → unknown fields (e.g. "role": "admin") are REJECTED, not ignored.
const registerSchema = z.strictObject({
  name: z.string().trim().min(2, 'must be at least 2 characters').max(100),
  email,
  password: newPassword,
});

const loginSchema = z.strictObject({
  email,
  password: z.string().min(1, 'is required').max(200),
  portal: z.enum(['customer', 'staff']).default('customer'),
});

module.exports = { registerSchema, loginSchema };
