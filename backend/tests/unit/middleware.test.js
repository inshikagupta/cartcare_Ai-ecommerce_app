const { z, ZodError } = require('zod');
const authorize = require('../../src/middleware/authorize');
const validate = require('../../src/middleware/validate');
const AppError = require('../../src/utils/AppError');

const run = (middleware, req) => {
  const next = jest.fn();
  middleware(req, {}, next);
  return next.mock.calls[0][0];
};

describe('authorize()', () => {
  it('passes when the role is allowed', () => {
    expect(run(authorize('agent', 'admin'), { user: { role: 'admin' } })).toBeUndefined();
  });

  it('403 when the role is not allowed', () => {
    const err = run(authorize('admin'), { user: { role: 'customer' } });
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(403);
  });

  it('401 when there is no authenticated user', () => {
    expect(run(authorize('admin'), {}).statusCode).toBe(401);
  });
});

describe('validate()', () => {
  const schema = z.object({ name: z.string().trim().min(2) });

  it('puts parsed (trimmed) data on req.validated', () => {
    const req = { body: { name: '  Asha  ' } };
    expect(run(validate({ body: schema }), req)).toBeUndefined();
    expect(req.validated.body).toEqual({ name: 'Asha' });
  });

  it('forwards a ZodError for invalid input', () => {
    expect(run(validate({ body: schema }), { body: { name: 'A' } })).toBeInstanceOf(ZodError);
  });
});
