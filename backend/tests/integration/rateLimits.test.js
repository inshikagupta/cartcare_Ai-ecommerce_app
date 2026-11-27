// Small limits for THIS file only (set before the app/config load).
// The limiters' counters are module-level (one app in production), so the
// tests below share them and run in this order on purpose.
process.env.API_RATE_LIMIT_MAX = '50';
process.env.CHAT_RATE_LIMIT_PER_MINUTE = '2';

const request = require('supertest');
const createApp = require('../../src/app');
const { closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');

const app = createApp();

afterAll(async () => {
  await closePool();
});

it('AI chat has a per-user limit with a customer-friendly message', async () => {
  await truncateAll();
  const session = await loginAs(app, await createUser());

  expect((await session.post('/api/chat').send({ message: 'hello' })).status).toBe(201);
  expect((await session.post('/api/chat').send({ message: 'hello again' })).status).toBe(201);
  const third = await session.post('/api/chat').send({ message: 'and again' });

  expect(third.status).toBe(429);
  expect(third.body.error).toMatchObject({ code: 'TOO_MANY_MESSAGES', message: expect.stringMatching(/wait a minute/) });
});

it('health checks are never rate limited', async () => {
  for (let i = 0; i < 60; i += 1) {
    expect((await request(app).get('/api/health')).status).toBe(200);
  }
});

it('the general /api limit returns a consistent 429 error', async () => {
  let res;
  for (let i = 0; i < 50; i += 1) res = await request(app).get('/api/products');
  expect(res.status).toBe(429);
  expect(res.body.error).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
});
