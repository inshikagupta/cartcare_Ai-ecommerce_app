const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const paymentSimulator = require('../../src/services/paymentSimulator.service');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createOrder } = require('../helpers/orders');
const { createTicketViaApi } = require('../helpers/tickets');
const { requestRefund, auditActions } = require('../helpers/refunds');

const app = createApp();

let customer;
let customerSession;
let agentSession;
let adminSession;

beforeAll(async () => {
  await truncateAll();
  customer = await createUser({ name: 'Priya' });
  const agent = await createUser({ role: 'agent', name: 'Arjun' });
  const admin = await createUser({ role: 'admin' });
  [customerSession, agentSession, adminSession] = await Promise.all([loginAs(app, customer), loginAs(app, agent), loginAs(app, admin)]);
});

afterAll(async () => {
  await closePool();
});

/** A fresh escalated (pending_review) ₹8,000 refund. */
async function createPendingRefund() {
  const order = await createOrder({ customerId: customer.id, deliveredDaysAgo: 2, items: [{ category: 'electronics', unitPricePaise: 1200000 }] });
  const res = await requestRefund(customerSession, { orderRef: order.orderNumber, amountPaise: 800000, reason: 'Battery swells' });
  expect(res.body.refund.status).toBe('pending_review');
  const { rows: [esc] } = await query('SELECT id FROM escalations WHERE refund_id = $1', [res.body.refund.id]);
  return { order, refund: res.body.refund, escalationId: esc.id };
}

describe('Access control', () => {
  it('customers cannot list, approve or reject refunds or decide escalations', async () => {
    const { refund, escalationId } = await createPendingRefund();
    expect((await customerSession.get('/api/admin/refunds')).status).toBe(403);
    expect((await customerSession.post(`/api/admin/refunds/${refund.id}/approve`).send({})).status).toBe(403);
    expect((await customerSession.post(`/api/admin/refunds/${refund.id}/reject`).send({ note: 'nope nope' })).status).toBe(403);
    expect((await customerSession.post(`/api/admin/escalations/${escalationId}/decision`).send({ decision: 'approve' })).status).toBe(403);
  });
});

describe('Approve', () => {
  it('approves, pays, completes, resolves escalation + ticket, notifies and audits', async () => {
    const { refund, escalationId } = await createPendingRefund();

    const res = await agentSession.post(`/api/admin/refunds/${refund.id}/approve`).send({ note: 'Verified defect photos' });

    expect(res.status).toBe(200);
    expect(res.body.refund).toMatchObject({ status: 'completed', reviewedByName: 'Arjun', reviewNote: 'Verified defect photos' });
    expect(res.body.refund.gatewayReference).toMatch(/^SIMREF-/);
    expect(res.body.refund.escalation).toMatchObject({ id: escalationId, status: 'resolved', decision: 'approved' });

    const { body } = await customerSession.get(`/api/tickets/${refund.ticketId}`);
    expect(body.ticket).toMatchObject({ status: 'resolved', hasOpenEscalation: false });
    // Internal approval note is NOT shown to the customer.
    expect(JSON.stringify(body)).not.toContain('Verified defect photos');
    expect(await auditActions(refund.id)).toEqual(['refund.requested', 'refund.approved', 'refund.completed']);
  });

  it('cannot be approved twice — no second payment', async () => {
    const { refund } = await createPendingRefund();
    const spy = jest.spyOn(paymentSimulator, 'processRefund');

    await agentSession.post(`/api/admin/refunds/${refund.id}/approve`).send({}).expect(200);
    const again = await adminSession.post(`/api/admin/refunds/${refund.id}/approve`).send({});

    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('REFUND_NOT_PENDING');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('two staff approving at the same moment → exactly one succeeds, one payment', async () => {
    const { refund } = await createPendingRefund();
    const spy = jest.spyOn(paymentSimulator, 'processRefund');

    const [a, b] = await Promise.all([
      agentSession.post(`/api/admin/refunds/${refund.id}/approve`).send({}),
      adminSession.post(`/api/admin/refunds/${refund.id}/approve`).send({}),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('uses the return window at REQUEST time (a slow review does not penalize the customer)', async () => {
    // Electronics (7 days): delivered 10 days ago, refund requested 5 days ago (inside the window then).
    const order = await createOrder({ customerId: customer.id, deliveredDaysAgo: 10, items: [{ category: 'electronics', unitPricePaise: 900000 }] });
    const ticket = await createTicketViaApi(customerSession, { orderRef: order.orderNumber });
    const { rows: [refund] } = await query(
      `INSERT INTO refunds (order_id, ticket_id, requested_by, amount_paise, reason, status, source, created_at)
       VALUES ($1, $2, $3, 900000, 'Dead on arrival', 'pending_review', 'ai_agent', now() - interval '5 days') RETURNING id`,
      [order.id, ticket.id, customer.id]
    );

    const res = await agentSession.post(`/api/admin/refunds/${refund.id}/approve`).send({});
    expect(res.status).toBe(200);
    expect(res.body.refund.status).toBe('completed');
  });

  it('payment failure on approval → 502 and refund marked failed (not completed)', async () => {
    const { refund } = await createPendingRefund();
    jest.spyOn(paymentSimulator, 'processRefund').mockResolvedValueOnce({ success: false, errorCode: 'DECLINED' });

    const res = await agentSession.post(`/api/admin/refunds/${refund.id}/approve`).send({});
    expect(res.status).toBe(502);
    const { rows: [row] } = await query('SELECT status FROM refunds WHERE id = $1', [refund.id]);
    expect(row.status).toBe('failed');
  });
});

describe('Reject', () => {
  it('requires a customer-facing reason', async () => {
    const { refund } = await createPendingRefund();
    const res = await agentSession.post(`/api/admin/refunds/${refund.id}/reject`).send({});
    expect(res.status).toBe(400);
  });

  it('rejects, resolves the escalation and shows the reason to the customer; no payment', async () => {
    const { refund } = await createPendingRefund();
    const spy = jest.spyOn(paymentSimulator, 'processRefund');

    const res = await agentSession.post(`/api/admin/refunds/${refund.id}/reject`).send({ note: 'The damage shown is not covered by the warranty.' });

    expect(res.status).toBe(200);
    expect(res.body.refund).toMatchObject({ status: 'rejected', escalation: expect.objectContaining({ decision: 'rejected' }) });
    expect(spy).not.toHaveBeenCalled();

    const mine = await customerSession.get(`/api/refunds/${refund.id}`);
    expect(mine.body.refund).toMatchObject({ status: 'rejected', decisionNote: 'The damage shown is not covered by the warranty.' });
    const notes = await customerSession.get('/api/notifications');
    expect(notes.body.items[0].type).toBe('refund.rejected');
  });
});

describe('Escalation decisions', () => {
  it('lists active escalations with refund and customer context', async () => {
    const { escalationId } = await createPendingRefund();
    const res = await agentSession.get('/api/admin/escalations?status=active');
    const item = res.body.items.find((e) => e.id === escalationId);
    expect(item).toMatchObject({ reason: 'refund_above_limit', refundAmountPaise: 800000, refundStatus: 'pending_review', customerName: 'Priya' });

    const detail = await agentSession.get(`/api/admin/escalations/${escalationId}`);
    expect(detail.body.escalation.order.refundSummary).toBeDefined();
  });

  it('request_info → customer is asked; their reply sends it back to the queue; then approve', async () => {
    const { refund, escalationId } = await createPendingRefund();

    const ask = await agentSession.post(`/api/admin/escalations/${escalationId}/decision`)
      .send({ decision: 'request_info', note: 'Could you upload a photo of the swollen battery?' });
    expect(ask.status).toBe(200);
    expect(ask.body.escalation.status).toBe('info_requested');

    let { body } = await customerSession.get(`/api/tickets/${refund.ticketId}`);
    expect(body.ticket.status).toBe('awaiting_customer');
    expect(body.ticket.messages.at(-1)).toMatchObject({ senderType: 'agent', content: 'Could you upload a photo of the swollen battery?' });

    await customerSession.post(`/api/tickets/${refund.ticketId}/messages`).send({ content: 'Photo uploaded to my account.' }).expect(201);
    ({ body } = await customerSession.get(`/api/tickets/${refund.ticketId}`));
    expect(body.ticket.status).toBe('escalated');
    const { rows: [esc] } = await query('SELECT status FROM escalations WHERE id = $1', [escalationId]);
    expect(esc.status).toBe('open');

    const approve = await agentSession.post(`/api/admin/escalations/${escalationId}/decision`).send({ decision: 'approve' });
    expect(approve.status).toBe(200);
    expect(approve.body.escalation).toMatchObject({ status: 'resolved', decision: 'approved', refundStatus: 'completed' });
  });

  it('reject via decision requires a note', async () => {
    const { escalationId } = await createPendingRefund();
    const res = await agentSession.post(`/api/admin/escalations/${escalationId}/decision`).send({ decision: 'reject' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('note');
  });

  it('a decided escalation cannot be decided again', async () => {
    const { escalationId } = await createPendingRefund();
    await agentSession.post(`/api/admin/escalations/${escalationId}/decision`).send({ decision: 'reject', note: 'Outside warranty terms.' }).expect(200);
    const again = await agentSession.post(`/api/admin/escalations/${escalationId}/decision`).send({ decision: 'approve' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ESCALATION_ALREADY_RESOLVED');
  });

  it('general (non-refund) escalation: approve hands the ticket to a human', async () => {
    const ticket = await createTicketViaApi(customerSession);
    const { rows: [esc] } = await query(
      `INSERT INTO escalations (ticket_id, summary, reason, created_by_type) VALUES ($1, 'Customer asked for a human', 'customer_request', 'ai') RETURNING id`,
      [ticket.id]
    );
    await query(`UPDATE tickets SET status = 'escalated' WHERE id = $1`, [ticket.id]);

    const res = await agentSession.post(`/api/admin/escalations/${esc.id}/decision`).send({ decision: 'approve', note: 'Taking this one.' });
    expect(res.status).toBe(200);
    expect(res.body.escalation).toMatchObject({ status: 'resolved', ticketStatus: 'in_progress' });
  });
});

describe('Staff refund list', () => {
  it('lists pending refunds first and searches by order number', async () => {
    const { order } = await createPendingRefund();
    const res = await agentSession.get('/api/admin/refunds');
    expect(res.body.items[0].status).toBe('pending_review');

    const search = await agentSession.get(`/api/admin/refunds?q=${order.orderNumber}`);
    expect(search.body.items.map((r) => r.orderNumber)).toEqual([order.orderNumber]);
  });
});
