const request = require('supertest');
const createApp = require('../../src/app');
const { closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');

const app = createApp();

let customer;
let agentUser;
let adminUser;

beforeAll(async () => {
  await truncateAll();
  customer = await createUser({ role: 'customer' });
  agentUser = await createUser({ role: 'agent' });
  adminUser = await createUser({ role: 'admin' });
});

afterAll(async () => {
  await closePool();
});

describe('Role-based authorization on /api/admin/users (admin only)', () => {
  it('401 for unauthenticated requests', async () => {
    const res = await request(app).get('/api/admin/users');
    expect(res.status).toBe(401);
  });

  it('403 for a customer', async () => {
    const session = await loginAs(app, customer);
    const res = await session.get('/api/admin/users');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('403 for a support agent (admin-only route)', async () => {
    const session = await loginAs(app, agentUser);
    const res = await session.get('/api/admin/users');
    expect(res.status).toBe(403);
  });

  it('200 for an admin, with pagination and no password hashes', async () => {
    const session = await loginAs(app, adminUser);
    const res = await session.get('/api/admin/users?limit=2&page=1');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  it('validates query parameters', async () => {
    const session = await loginAs(app, adminUser);
    const res = await session.get('/api/admin/users?role=superuser');
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('role');
  });

  it('a role change in the database takes effect on the next request', async () => {
    const promoted = await createUser({ role: 'agent' });
    const session = await loginAs(app, promoted);
    expect((await session.get('/api/admin/users')).status).toBe(403);

    const { query } = require('../../src/db/pool');
    await query(`UPDATE users SET role = 'admin' WHERE id = $1`, [promoted.id]);
    expect((await session.get('/api/admin/users')).status).toBe(200);
  });
});
