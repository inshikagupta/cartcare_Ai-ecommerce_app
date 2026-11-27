const request = require('supertest');
const createApp = require('../../src/app');
const { closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createTicketViaApi } = require('../helpers/tickets');

const app = createApp();
let customerSession;
let agentSession;
let adminSession;
let ticket;

beforeAll(async () => {
  await truncateAll();
  const [customer, agent, admin] = await Promise.all([createUser(), createUser({ role: 'agent' }), createUser({ role: 'admin', name: 'Ada Admin' })]);
  [customerSession, agentSession, adminSession] = await Promise.all([loginAs(app, customer), loginAs(app, agent), loginAs(app, admin)]);
  ticket = await createTicketViaApi(customerSession);
  await adminSession.patch(`/api/admin/tickets/${ticket.id}`).send({ priority: 'high' }).expect(200);
});

afterAll(async () => {
  await closePool();
});

it('is admin-only: 401 anonymous, 403 customer and agent', async () => {
  expect((await request(app).get('/api/admin/audit-logs')).status).toBe(401);
  expect((await customerSession.get('/api/admin/audit-logs')).status).toBe(403);
  expect((await agentSession.get('/api/admin/audit-logs')).status).toBe(403);
});

it('lists events newest first with actor names and the list of actions', async () => {
  const res = await adminSession.get('/api/admin/audit-logs');
  expect(res.status).toBe(200);
  expect(res.body.items[0]).toMatchObject({ action: 'ticket.updated', actorName: 'Ada Admin', actorType: 'user', entityId: ticket.id });
  expect(res.body.actions).toEqual(expect.arrayContaining(['auth.login_succeeded', 'ticket.created', 'ticket.updated']));
});

it('filters by action and entity; rejects malformed filters', async () => {
  const byAction = await adminSession.get('/api/admin/audit-logs?action=ticket.created');
  expect(byAction.body.items.map((i) => i.action)).toEqual(['ticket.created']);
  const byEntity = await adminSession.get(`/api/admin/audit-logs?entityId=${ticket.id}`);
  expect(byEntity.body.pagination.total).toBe(2);
  expect((await adminSession.get(`/api/admin/audit-logs?action=${encodeURIComponent("x'; select 1")}`)).status).toBe(400);
});

it('staff ticket detail exposes the status transitions the backend allows', async () => {
  const res = await agentSession.get(`/api/admin/tickets/${ticket.id}`);
  expect(res.body.ticket.allowedStatuses).toEqual(['in_progress', 'awaiting_customer', 'resolved', 'closed']);
});
