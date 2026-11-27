const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createOrder } = require('../helpers/orders');
const { createTicketViaApi, insertToolMessage, insertOpenEscalation } = require('../helpers/tickets');

const app = createApp();

let customer;
let agent;
let agent2;
let customerSession;
let agentSession;
let adminSession;
let refundTicket;
let accountTicket;

beforeAll(async () => {
  await truncateAll();
  customer = await createUser({ name: 'Carla Customer', email: 'carla@example.com' });
  agent = await createUser({ role: 'agent', name: 'Arjun Agent' });
  agent2 = await createUser({ role: 'agent', name: 'Bela Agent' });
  const admin = await createUser({ role: 'admin', name: 'Ada Admin' });
  await createOrder({ customerId: customer.id, orderNumber: 'ORD-40001' });
  [customerSession, agentSession, adminSession] = await Promise.all([loginAs(app, customer), loginAs(app, agent), loginAs(app, admin)]);

  refundTicket = await createTicketViaApi(customerSession, { subject: 'Refund for damaged blender', category: 'refund', orderRef: 'ORD-40001' });
  accountTicket = await createTicketViaApi(customerSession, { subject: 'Password reset email missing', category: 'account' });
});

afterAll(async () => {
  await closePool();
});

describe('Access control', () => {
  it.each([
    ['get', '/api/admin/tickets'],
    ['get', '/api/admin/dashboard/stats'],
    ['get', '/api/admin/staff'],
  ])('customers get 403 on %s %s', async (method, path) => {
    expect((await customerSession[method](path)).status).toBe(403);
  });

  it('customers cannot read, add or update via staff ticket routes', async () => {
    expect((await customerSession.get(`/api/admin/tickets/${refundTicket.id}`)).status).toBe(403);
    expect((await customerSession.get(`/api/admin/tickets/${refundTicket.id}/notes`)).status).toBe(403);
    expect((await customerSession.post(`/api/admin/tickets/${refundTicket.id}/notes`).send({ body: 'x' })).status).toBe(403);
    expect((await customerSession.patch(`/api/admin/tickets/${refundTicket.id}`).send({ status: 'resolved' })).status).toBe(403);
  });
});

describe('GET /api/admin/tickets (list, filter, search)', () => {
  it('lists tickets from all customers with customer details', async () => {
    const res = await agentSession.get('/api/admin/tickets');
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBe(2);
    expect(res.body.items[0]).toMatchObject({ customerName: 'Carla Customer', customerEmail: 'carla@example.com', hasOpenEscalation: false });
  });

  it('filters by category, status and priority', async () => {
    const byCategory = await agentSession.get('/api/admin/tickets?category=refund');
    expect(byCategory.body.items.map((t) => t.id)).toEqual([refundTicket.id]);

    const byStatus = await agentSession.get('/api/admin/tickets?status=closed');
    expect(byStatus.body.items).toHaveLength(0);

    expect((await agentSession.get('/api/admin/tickets?priority=nope')).status).toBe(400);
  });

  it('searches by subject, ticket number and customer email', async () => {
    const bySubject = await agentSession.get('/api/admin/tickets?q=blender');
    expect(bySubject.body.items.map((t) => t.id)).toEqual([refundTicket.id]);

    const byNumber = await agentSession.get(`/api/admin/tickets?q=${accountTicket.ticketNumber}`);
    expect(byNumber.body.items.map((t) => t.id)).toEqual([accountTicket.id]);

    const byEmail = await agentSession.get('/api/admin/tickets?q=carla@');
    expect(byEmail.body.pagination.total).toBe(2);
  });

  it('filters by assignee: unassigned and me', async () => {
    const unassigned = await agentSession.get('/api/admin/tickets?assignedTo=unassigned');
    expect(unassigned.body.pagination.total).toBe(2);
    const mine = await agentSession.get('/api/admin/tickets?assignedTo=me');
    expect(mine.body.pagination.total).toBe(0);
  });
});

describe('GET /api/admin/tickets/:id (full context)', () => {
  it('includes tool messages, internal notes, linked order with refund eligibility, refunds and escalations', async () => {
    await insertToolMessage(refundTicket.id);
    await agentSession.post(`/api/admin/tickets/${refundTicket.id}/notes`).send({ body: 'Checked courier photos.' }).expect(201);

    const res = await agentSession.get(`/api/admin/tickets/${refundTicket.id}`);
    const { ticket } = res.body;

    expect(res.status).toBe(200);
    expect(ticket.messages.some((m) => m.senderType === 'tool' && m.metadata.tool === 'get_order_details')).toBe(true);
    expect(ticket.notes).toEqual([expect.objectContaining({ body: 'Checked courier photos.', authorName: 'Arjun Agent' })]);
    expect(ticket.order).toMatchObject({ orderNumber: 'ORD-40001', refundSummary: expect.objectContaining({ eligible: true }) });
    expect(ticket.refunds).toEqual([]);
    expect(ticket.escalations).toEqual([]);
  });

  it('404 for an unknown ticket', async () => {
    const res = await agentSession.get('/api/admin/tickets/00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/admin/tickets/:id', () => {
  it('changes status + priority, adds a system message, notifies the customer and audits', async () => {
    const ticket = await createTicketViaApi(customerSession);
    const res = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'resolved', priority: 'high' });

    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({ status: 'resolved', priority: 'high' });
    expect(res.body.ticket.resolvedAt).not.toBeNull();
    expect(res.body.ticket.messages.at(-1)).toMatchObject({ senderType: 'system', content: 'Status changed to "Resolved".' });

    const { body: notes } = await customerSession.get('/api/notifications');
    expect(notes.items[0]).toMatchObject({ type: 'ticket.status_changed', link: `/tickets/${ticket.id}` });

    const { rows } = await query(`SELECT action, metadata FROM audit_logs WHERE entity_id = $1 AND action = 'ticket.updated'`, [ticket.id]);
    expect(rows[0].metadata.after).toMatchObject({ status: 'resolved', priority: 'high' });
    expect(rows[0].metadata.before).toMatchObject({ status: 'open', priority: 'medium' });
  });

  it('rejects invalid transitions (closed is final)', async () => {
    const ticket = await createTicketViaApi(customerSession);
    await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'closed' }).expect(200);

    const res = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'open' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('does not allow setting "escalated" by hand', async () => {
    const ticket = await createTicketViaApi(customerSession);
    const res = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'escalated' });
    expect(res.status).toBe(422);
  });

  it('blocks resolving a ticket while its escalation is still open', async () => {
    const ticket = await createTicketViaApi(customerSession);
    await insertOpenEscalation(ticket.id);

    const res = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ status: 'resolved' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ESCALATION_PENDING');

    const list = await agentSession.get('/api/admin/tickets?status=escalated');
    expect(list.body.items[0]).toMatchObject({ id: ticket.id, hasOpenEscalation: true });
  });

  it('assigns to another agent and notifies them; rejects assigning to a customer', async () => {
    const ticket = await createTicketViaApi(customerSession);

    const ok = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ assignedTo: agent2.id });
    expect(ok.body.ticket).toMatchObject({ assignedTo: agent2.id, assigneeName: 'Bela Agent' });
    const { rows } = await query(`SELECT type FROM notifications WHERE user_id = $1`, [agent2.id]);
    expect(rows.map((r) => r.type)).toContain('ticket.assigned');

    const bad = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ assignedTo: customer.id });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('INVALID_ASSIGNEE');

    const unassign = await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ assignedTo: null });
    expect(unassign.body.ticket.assignedTo).toBeNull();
  });

  it('400 for an empty or unknown-field body', async () => {
    const ticket = await createTicketViaApi(customerSession);
    expect((await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({})).status).toBe(400);
    expect((await agentSession.patch(`/api/admin/tickets/${ticket.id}`).send({ customerId: agent.id })).status).toBe(400);
  });
});

describe('Agent replies and internal notes', () => {
  it('agent reply is visible to the customer, assigns the ticket and can request info', async () => {
    const ticket = await createTicketViaApi(customerSession);
    const res = await agentSession
      .post(`/api/admin/tickets/${ticket.id}/messages`)
      .send({ content: 'Could you share the order photo?', awaitingCustomer: true });
    expect(res.status).toBe(201);

    const { body } = await customerSession.get(`/api/tickets/${ticket.id}`);
    expect(body.ticket).toMatchObject({ status: 'awaiting_customer', isAssigned: true });
    expect(body.ticket.messages.at(-1)).toMatchObject({ senderType: 'agent', senderName: 'Arjun Agent', content: 'Could you share the order photo?' });
  });

  it('notes can be listed by any staff member, but never appear in customer views', async () => {
    await adminSession.post(`/api/admin/tickets/${accountTicket.id}/notes`).send({ body: 'Possible account takeover — verify identity.' }).expect(201);

    const staffView = await agentSession.get(`/api/admin/tickets/${accountTicket.id}/notes`);
    expect(staffView.body.notes.map((n) => n.body)).toContain('Possible account takeover — verify identity.');

    const customerView = await customerSession.get(`/api/tickets/${accountTicket.id}`);
    expect(JSON.stringify(customerView.body)).not.toContain('account takeover');
  });
});

describe('Dashboard and staff directory', () => {
  it('returns ticket statistics', async () => {
    const res = await agentSession.get('/api/admin/dashboard/stats');
    expect(res.status).toBe(200);
    const { stats } = res.body;
    expect(stats.total).toBeGreaterThanOrEqual(2);
    expect(stats.total).toBe(stats.open + stats.inProgress + stats.awaitingCustomer + stats.escalated + stats.resolved + stats.closed);
    expect(stats).toHaveProperty('openEscalations');
    expect(stats).toHaveProperty('pendingRefunds');
    // Every count/money value must be a JSON number, not a string.
    for (const [key, value] of Object.entries(stats)) {
      if (key !== 'openByCategory') expect(typeof value).toBe('number');
    }
    expect(Array.isArray(stats.openByCategory)).toBe(true);
  });

  it('lists active staff for assignment', async () => {
    const res = await agentSession.get('/api/admin/staff');
    expect(res.body.staff.map((s) => s.name)).toEqual(['Ada Admin', 'Arjun Agent', 'Bela Agent']);
  });
});
