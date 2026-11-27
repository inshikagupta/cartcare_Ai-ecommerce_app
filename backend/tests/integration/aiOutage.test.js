// Simulated LLM outage for THIS file only (set before the app/config load).
process.env.MOCK_LLM_MODE = 'unavailable';

const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');

afterAll(async () => {
  await closePool();
});

it('MOCK_LLM_MODE=unavailable: message saved, honest notice, aiAvailable=false, outage audited', async () => {
  await truncateAll();
  const app = createApp(); // default provider from config → outage simulator
  const session = await loginAs(app, await createUser());

  const res = await session.post('/api/chat').send({ message: 'Where is my order?' });

  expect(res.status).toBe(201);
  expect(res.body.aiAvailable).toBe(false);
  expect(res.body.ticket.messages.map((m) => m.senderType)).toEqual(['customer', 'system']);
  expect(res.body.ticket.messages[1].content).toMatch(/temporarily unavailable/);

  const { rows } = await query(`SELECT metadata FROM audit_logs WHERE action = 'ai.unavailable'`);
  expect(rows[0].metadata).toEqual({ provider: 'mock-unavailable' });
});
