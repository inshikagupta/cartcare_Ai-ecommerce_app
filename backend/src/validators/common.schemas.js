const { z } = require('zod');

const uuid = z.uuid('must be a valid id');

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

const idParamSchema = z.object({ id: uuid });

module.exports = { uuid, pagination, idParamSchema };
