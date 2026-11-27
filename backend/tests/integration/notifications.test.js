const request = require('supertest');
const createApp = require('../../src/app');
const { closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createTicketViaApi } = require('../helpers/tickets');

const app = createApp();

let aliceSession;
let bobSession;
let agentSession;
let ticket;

beforeAll(async () => {
  await truncateAll();
  const [alice, bob, agent] = await Promise.all([createUser(), createUser(), createUser({ role: 'agent' })]);
  [aliceSession, bobSession, agentSession] = await Promise.all([loginAs(app, alice), loginAs(app, bob), loginAs(app, agent)]);
  ticket = await createTicketViaApi(aliceSession);
  await agentSession.post(`/api/admin/tickets/${ticket.id}/messages`).send({ content: 'First reply' }).expect(201);
  await agentSession.post(`/api/admin/tickets/${ticket.id}/messages`).send({ content: 'Second reply' }).expect(201);
});

afterAll(async () => {
  await closePool();
});

it('401 when not logged in', async () => {
  expect((await request(app).get('/api/notifications')).status).toBe(401);
});

it('lists own notifications newest first with an unread count', async () => {
  const res = await aliceSession.get('/api/notifications');
  expect(res.status).toBe(200);
  expect(res.body.unreadCount).toBe(2);
  expect(res.body.items.map((n) => n.body)).toEqual(['Second reply', 'First reply']);

  const bobs = await bobSession.get('/api/notifications');
  expect(bobs.body).toEqual({ items: [], unreadCount: 0 });
});

it("marks one as read; cannot mark someone else's (404)", async () => {
  const { body } = await aliceSession.get('/api/notifications');
  const id = body.items[0].id;

  expect((await bobSession.patch(`/api/notifications/${id}/read`)).status).toBe(404);

  const res = await aliceSession.patch(`/api/notifications/${id}/read`);
  expect(res.status).toBe(200);
  expect(res.body.notification.readAt).not.toBeNull();

  const unread = await aliceSession.get('/api/notifications?unreadOnly=true');
  expect(unread.body.items).toHaveLength(1);
  expect(unread.body.unreadCount).toBe(1);
});

it('marks all as read', async () => {
  const res = await aliceSession.post('/api/notifications/read-all');
  expect(res.status).toBe(200);
  expect((await aliceSession.get('/api/notifications')).body.unreadCount).toBe(0);
});
