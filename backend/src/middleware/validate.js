/**
 * Validates req.params / req.query / req.headers / req.body against Zod schemas.
 * Parsed (trimmed, coerced, defaulted) values are placed on req.validated;
 * controllers must read from there, never from the raw request.
 * A failure is forwarded as a ZodError → 400 VALIDATION_ERROR with details.
 *
 *   router.post('/', validate({ body: createTicketSchema }), controller.create)
 */
function validate(schemas) {
  return (req, res, next) => {
    req.validated = {};
    for (const part of ['params', 'query', 'headers', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) return next(result.error);
      req.validated[part] = result.data;
    }
    return next();
  };
}

module.exports = validate;
