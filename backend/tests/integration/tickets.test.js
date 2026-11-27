const request = require('supertest');
const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createOrder } = require('../helpers/orders');
const { createTicketViaApi, insertToolMessage } = require('../helpers/tickets');

const app = createApp();

let alice;
let bob;
let aliceSession;
let bobSession;
let agentSession;
let aliceOrder;
let bobOrder;

beforeAll(async () => {
  await truncateAll();
  alice = await createUser({ name: 'Alice' });
  bob = await createUser({ name: 'Bob' });
  const agent = await createUser({ role: 'agent', name: 'Agent Smith' });
  aliceOrder = await createOrder({ customerId: alice.id, orderNumber: 'ORD-30001' });
  bobOrder = await createOrder({ customerId: bob.id, orderNumber: 'ORD-30002' });
  [aliceSession, bobSession, agentSession] = await Promise.all([loginAs(app, alice), loginAs(app, bob), loginAs(app, agent)]);
});

afterAll(async () => {
  await closePool();
});

describe('POST /api/tickets', () => {
  it('401 when not logged in', async () => {
    expect((await request(app).post('/api/tickets').send({})).status).toBe(401);
  });

  it('creates a ticket without an order; the description becomes the first message', async () => {
    const res = await aliceSession.post('/api/tickets').send({
      subject: 'Cannot change my address', description: 'I moved and need to update my address.', category: 'account',
    });

    expect(res.status).toBe(201);
    expect(res.body.ticket).toMatchObject({
      customerId: alice.id, subject: 'Cannot change my address', category: 'account',
      status: 'open', priority: 'medium', order: null, isAssigned: false,
    });
    expect(res.body.ticket.ticketNumber).toMatch(/^TKT-\d{6}$/);
    expect(res.body.ticket.messages).toEqual([
      expect.objectContaining({ senderType: 'customer', senderName: 'Alice', content: 'I moved and need to update my address.' }),
    ]);
  });

  it('links the customer\'s own order by order number', async () => {
    const ticket = await createTicketViaApi(aliceSession, { orderRef: 'ord-30001' });
    expect(ticket.order).toEqual({ id: aliceOrder.id, orderNumber: 'ORD-30001', status: 'delivered' });
  });

  it("refuses to link another customer's order (404) and creates nothing", async () => {
    const { rows: [before] } = await query('SELECT COUNT(*) AS n FROM tickets');
    const res = await aliceSession.post('/api/tickets').send({
      subject: 'Refund please', description: 'Please refund this order for me.', category: 'refund', orderRef: 'ORD-30002',
    });
    const { rows: [after] } = await query('SELECT COUNT(*) AS n FROM tickets');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(after.n).toBe(before.n);
  });

  it('rejects customer-supplied status/priority and invalid fields', async () => {
    const res = await aliceSession.post('/api/tickets').send({
      subject: 'Hi', description: 'short', category: 'lost', priority: 'urgent',
    });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['subject', 'description', 'category']));
  });

  it('writes a ticket.created audit event', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    const { rows } = await query(`SELECT action FROM audit_logs WHERE entity_id = $1`, [ticket.id]);
    expect(rows).toEqual([{ action: 'ticket.created' }]);
  });

  it('403 for staff (staff do not raise customer tickets)', async () => {
    expect((await agentSession.post('/api/tickets').send({})).status).toBe(403);
  });
});

describe('GET /api/tickets and /api/tickets/:id', () => {
  let aliceTicket;
  let bobTicket;

  beforeAll(async () => {
    aliceTicket = await createTicketViaApi(aliceSession, { subject: 'Alice ticket for listing' });
    bobTicket = await createTicketViaApi(bobSession, { subject: 'Bob private ticket', orderRef: 'ORD-30002' });
  });

  it("lists only the customer's own tickets", async () => {
    const res = await aliceSession.get('/api/tickets');
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((t) => t.customerId === alice.id)).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('Bob private ticket');
    expect(res.body.items[0]).toHaveProperty('lastMessagePreview');
  });

  it("returns 404 for another customer's ticket", async () => {
    const res = await aliceSession.get(`/api/tickets/${bobTicket.id}`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('TICKET_NOT_FOUND');
    expect((await aliceSession.get(`/api/tickets/${bobTicket.id}/messages`)).status).toBe(404);
    expect((await aliceSession.post(`/api/tickets/${bobTicket.id}/messages`).send({ content: 'hi' })).status).toBe(404);
  });

  it('400 for a malformed ticket id', async () => {
    expect((await aliceSession.get('/api/tickets/not-a-uuid')).status).toBe(400);
  });

  it('hides internal tool-call messages and internal notes from the customer', async () => {
    await insertToolMessage(aliceTicket.id, 'SECRET tool output');
    await agentSession.post(`/api/admin/tickets/${aliceTicket.id}/notes`).send({ body: 'INTERNAL: customer seems upset' });

    const res = await aliceSession.get(`/api/tickets/${aliceTicket.id}`);
    expect(res.status).toBe(200);
    expect(res.body.ticket.messages.every((m) => m.senderType !== 'tool')).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/SECRET tool output|INTERNAL: customer seems upset/);
    expect(res.body.ticket).not.toHaveProperty('notes');
  });
});

describe('Conversation: POST /api/tickets/:id/messages', () => {
  it('saves messages that the owner can retrieve later, in order, with timestamps', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: 'Any update?' }).expect(201);
    await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: 'Still waiting.' }).expect(201);

    const res = await aliceSession.get(`/api/tickets/${ticket.id}/messages`);
    expect(res.body.messages.map((m) => m.content)).toEqual([
      'The item arrived damaged and I need help.', 'Any update?', 'Still waiting.',
    ]);
    expect(res.body.messages.every((m) => !Number.isNaN(Date.parse(m.createdAt)))).toBe(true);
  });

  it('strips NUL characters and rejects empty messages', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    const ok = await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: 'hel\u0000lo' });
    expect(ok.status).toBe(201);
    expect(ok.body.message.content).toBe('hello');

    const empty = await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: '   ' });
    expect(empty.status).toBe(400);
  });

  it('stores HTML/script text verbatim (rendered escaped by the UI, never executed)', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    const payload = '<script>alert(1)</script>';
    const res = await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: payload });
    expect(res.body.message.content).toBe(payload);
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });

  it('a reply to a resolved ticket reopens it', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'resolved' }).expect(200);

    await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: 'Actually it is not fixed.' }).expect(201);
    const { body } = await aliceSession.get(`/api/tickets/${ticket.id}`);
    expect(body.ticket.status).toBe('open');
    expect(body.ticket.resolvedAt).toBeNull();
    expect(body.ticket.messages.at(-1)).toMatchObject({ senderType: 'system', content: 'Ticket reopened by customer reply.' });
  });

  it('a reply when awaiting the customer moves the ticket back to in_progress', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    await agentSession.post(`/api/admin/tickets/${ticket.id}/messages`).send({ content: 'Please send a photo.', awaitingCustomer: true }).expect(201);

    await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: 'Photo attached.' }).expect(201);
    const { body } = await aliceSession.get(`/api/tickets/${ticket.id}`);
    expect(body.ticket.status).toBe('in_progress');
  });

  it('refuses replies on a closed ticket with 409', async () => {
    const ticket = await createTicketViaApi(aliceSession);
    await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'closed' }).expect(200);

    const res = await aliceSession.post(`/api/tickets/${ticket.id}/messages`).send({ content: 'Hello?' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TICKET_CLOSED');
  });
});
