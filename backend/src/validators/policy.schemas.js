const { z } = require('zod');
const { POLICY_CATEGORIES } = require('../ai/toolDeclarations');

const searchPolicyQuerySchema = z.object({
  category: z.enum(POLICY_CATEGORIES).default('general'),
  q: z.string().trim().max(500).optional(),
});

module.exports = { searchPolicyQuerySchema };
