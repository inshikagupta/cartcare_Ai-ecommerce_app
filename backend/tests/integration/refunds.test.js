const request = require('supertest');
const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const paymentSimulator = require('../../src/services/paymentSimulator.service');
const auditService = require('../../src/services/audit.service');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createOrder } = require('../helpers/orders');
const { createTicketViaApi } = require('../helpers/tickets');
const { newKey, requestRefund, countRefunds, auditActions } = require('../helpers/refunds');

const app = createApp();

let alice;
let bob;
let aliceSession;
let bobSession;
let agentSession;

beforeAll(async () => {
  await truncateAll();
  alice = await createUser({ name: 'Alice' });
  bob = await createUser({ name: 'Bob' });
  const agent = await createUser({ role: 'agent' });
  [aliceSession, bobSession, agentSession] = await Promise.all([loginAs(app, alice), loginAs(app, bob), loginAs(app, agent)]);
});

afterAll(async () => {
  await closePool();
});

/** Fresh delivered order for Alice per test (₹ amounts in paise). */
const aliceOrder = (overrides = {}) =>
  createOrder({ customerId: alice.id, deliveredDaysAgo: 3, items: [{ category: 'apparel', unitPricePaise: 149900 }], ...overrides });

describe('Access and validation', () => {
  it('401 when not logged in; 403 for staff', async () => {
    expect((await request(app).post('/api/refunds').send({})).status).toBe(401);
    expect((await agentSession.post('/api/refunds').set('Idempotency-Key', newKey()).send({})).status).toBe(403);
  });

  it('400 without an Idempotency-Key header', async () => {
    const order = await aliceOrder();
    const res = await aliceSession.post('/api/refunds').send({ orderRef: order.orderNumber, amountPaise: 100, reason: 'Too small' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('idempotency-key');
  });

  it('400 for invalid amounts (decimal paise, zero, negative, string)', async () => {
    const order = await aliceOrder();
    for (const amountPaise of [10.5, 0, -100, '1000']) {
      const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise, reason: 'Does not fit' });
      expect(res.status).toBe(400);
    }
    expect(await countRefunds(order.id)).toBe(0);
  });
});

describe('Eligible refund (≤ ₹5,000)', () => {
  it('verifies, creates exactly ONE refund, simulates payment and completes it', async () => {
    const order = await aliceOrder();
    const spy = jest.spyOn(paymentSimulator, 'processRefund');

    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 149900, reason: 'Does not fit' });

    expect(res.status).toBe(201);
    expect(res.body.replayed).toBe(false);
    expect(res.body.refund).toMatchObject({ amountPaise: 149900, status: 'completed', source: 'customer_form', orderNumber: order.orderNumber });
    expect(res.body.refund.gatewayReference).toMatch(/^SIMREF-/);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await countRefunds(order.id)).toBe(1);
    expect(await auditActions(res.body.refund.id)).toEqual(['refund.requested', 'refund.auto_approved', 'refund.completed']);
  });

  it('creates a refund ticket automatically and records the outcome in the conversation', async () => {
    const order = await aliceOrder();
    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 50000, reason: 'Colour faded' });

    const { body } = await aliceSession.get(`/api/tickets/${res.body.refund.ticketId}`);
    expect(body.ticket).toMatchObject({ category: 'refund', subject: `Refund request for ${order.orderNumber}`, status: 'resolved' });
    expect(body.ticket.messages.map((m) => m.senderType)).toEqual(['customer', 'system', 'system']);
    expect(body.ticket.messages.at(-1).metadata).toMatchObject({ refundStatus: 'completed', amountPaise: 50000 });

    const notes = await aliceSession.get('/api/notifications');
    expect(notes.body.items[0]).toMatchObject({ type: 'refund.completed' });
  });

  it('attaches to an existing ticket of the customer and links the order', async () => {
    const order = await aliceOrder();
    const ticket = await createTicketViaApi(aliceSession, { category: 'refund' });

    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Defect', ticketId: ticket.id });
    expect(res.status).toBe(201);
    expect(res.body.refund.ticketId).toBe(ticket.id);
    const { body } = await aliceSession.get(`/api/tickets/${ticket.id}`);
    expect(body.ticket.order.orderNumber).toBe(order.orderNumber);
  });

  it('exactly ₹5,000.00 is auto-processed (limit is inclusive)', async () => {
    const order = await aliceOrder({ items: [{ category: 'apparel', unitPricePaise: 600000 }] });
    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 500000, reason: 'Wrong size' });
    expect(res.body.refund.status).toBe('completed');
  });

  it('supports partial refunds up to the refundable balance, then refuses more', async () => {
    const order = await aliceOrder({ items: [{ category: 'apparel', unitPricePaise: 300000 }] });
    expect((await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 200000, reason: 'Part one' })).status).toBe(201);
    expect((await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 100000, reason: 'Part two' })).status).toBe(201);

    const third = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1, reason: 'Part three' });
    expect(third.status).toBe(422);
    expect(third.body.error.code).toBe('FULLY_REFUNDED');
  });
});

describe('Refund above ₹5,000', () => {
  it('creates a pending refund + escalation; NO payment is made', async () => {
    const order = await aliceOrder({ items: [{ category: 'electronics', unitPricePaise: 4299900 }] });
    const spy = jest.spyOn(paymentSimulator, 'processRefund');

    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 500001, reason: 'Screen flickers' });

    expect(res.status).toBe(201);
    expect(res.body.refund).toMatchObject({ status: 'pending_review', gatewayReference: null });
    expect(spy).not.toHaveBeenCalled();
    expect(await countRefunds(order.id, 'completed')).toBe(0);

    const { rows: [esc] } = await query(`SELECT status, reason, priority, summary FROM escalations WHERE refund_id = $1`, [res.body.refund.id]);
    expect(esc).toMatchObject({ status: 'open', reason: 'refund_above_limit', priority: 'high' });
    expect(esc.summary).toMatch(/Exceeds the ₹5,000.00 automatic approval limit/);

    const { body } = await aliceSession.get(`/api/tickets/${res.body.refund.ticketId}`);
    expect(body.ticket).toMatchObject({ status: 'escalated', priority: 'high', hasOpenEscalation: true });
    expect(await auditActions(res.body.refund.id)).toEqual(['refund.requested']);
  });

  it('a second request for the same order is refused while the first is pending', async () => {
    const order = await aliceOrder({ items: [{ category: 'electronics', unitPricePaise: 1000000 }] });
    await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 900000, reason: 'Broken' }).expect(201);

    const again = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 100, reason: 'Broken again' });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('REFUND_ALREADY_IN_PROGRESS');
  });
});

describe('Ineligible requests are rejected with a clear reason and no refund', () => {
  it.each([
    ['expired return window', { deliveredDaysAgo: 40, items: [{ category: 'electronics', unitPricePaise: 349900 }] }, 'RETURN_WINDOW_EXPIRED'],
    ['not delivered', { status: 'shipped', orderedDaysAgo: 2 }, 'ORDER_NOT_DELIVERED'],
    ['cancelled', { status: 'cancelled', orderedDaysAgo: 2 }, 'ORDER_CANCELLED'],
    ['non-returnable category', { items: [{ category: 'groceries', unitPricePaise: 125000 }] }, 'NOT_RETURNABLE'],
  ])('%s → 422 %s', async (_label, orderOverrides, code) => {
    const order = await aliceOrder(orderOverrides);
    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Please refund' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe(code);
    expect(res.body.error.message.length).toBeGreaterThan(10);
    expect(await countRefunds(order.id)).toBe(0);
    expect(await auditActions(order.id)).toEqual(['refund.denied']);
  });

  it('amount above the refundable balance → 422 with the allowed maximum', async () => {
    const order = await aliceOrder();
    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 149901, reason: 'More than paid' });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({ code: 'AMOUNT_EXCEEDS_REFUNDABLE', details: { refundablePaise: 149900 } });
  });

  it("another customer's order → 404, nothing created, attempt audited", async () => {
    const bobsOrder = await createOrder({ customerId: bob.id });
    const res = await requestRefund(aliceSession, { orderRef: bobsOrder.orderNumber, amountPaise: 1000, reason: 'Not mine' });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
    expect(await countRefunds(bobsOrder.id)).toBe(0);
    const { rows } = await query(`SELECT metadata FROM audit_logs WHERE action = 'refund.denied' AND actor_id = $1 ORDER BY created_at DESC LIMIT 1`, [alice.id]);
    expect(rows[0].metadata).toMatchObject({ reasonCode: 'ORDER_NOT_FOUND' });
  });

  it("another customer's ticket → 404; closed ticket → 409", async () => {
    const order = await aliceOrder();
    const bobsTicket = await createTicketViaApi(bobSession);
    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'x reason', ticketId: bobsTicket.id });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('TICKET_NOT_FOUND');

    const closed = await createTicketViaApi(aliceSession);
    await agentSession.patch(`/api/admin/tickets/${closed.id}`).send({ status: 'closed' }).expect(200);
    const res2 = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'x reason', ticketId: closed.id });
    expect(res2.status).toBe(409);
    expect(await countRefunds(order.id)).toBe(0);
  });
});

describe('Duplicate submissions', () => {
  it('same Idempotency-Key → same refund returned (200, replayed), no second refund or payment', async () => {
    const order = await aliceOrder();
    const key = newKey();
    const body = { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Double click' };
    const spy = jest.spyOn(paymentSimulator, 'processRefund');

    const first = await requestRefund(aliceSession, body, key);
    const second = await requestRefund(aliceSession, body, key);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.refund.id).toBe(first.body.refund.id);
    expect(await countRefunds(order.id)).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('same key with a different amount → 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const order = await aliceOrder();
    const key = newKey();
    await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'First' }, key).expect(201);
    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 2000, reason: 'Second' }, key);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('the same key used by two different customers does not collide', async () => {
    const key = newKey();
    const a = await aliceOrder();
    const b = await createOrder({ customerId: bob.id });
    expect((await requestRefund(aliceSession, { orderRef: a.orderNumber, amountPaise: 1000, reason: 'Alice refund' }, key)).status).toBe(201);
    expect((await requestRefund(bobSession, { orderRef: b.orderNumber, amountPaise: 1000, reason: 'Bob refund' }, key)).status).toBe(201);
  });

  it('10 CONCURRENT requests with different keys for the full amount → exactly one refund', async () => {
    const order = await aliceOrder();
    const spy = jest.spyOn(paymentSimulator, 'processRefund');
    const body = { orderRef: order.orderNumber, amountPaise: 149900, reason: 'Race condition test' };

    const results = await Promise.all(Array.from({ length: 10 }, () => requestRefund(aliceSession, body)));
    const statuses = results.map((r) => r.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 201).every((s) => s === 422 || s === 409)).toBe(true);
    expect(await countRefunds(order.id)).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('10 CONCURRENT requests with the SAME key → one refund, all responses point to it', async () => {
    const order = await aliceOrder();
    const key = newKey();
    const body = { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Same key race' };

    const results = await Promise.all(Array.from({ length: 10 }, () => requestRefund(aliceSession, body, key)));

    expect(results.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(new Set(results.map((r) => r.body.refund.id)).size).toBe(1);
    expect(await countRefunds(order.id)).toBe(1);
  });
});

describe('Payment and database failures never report false success', () => {
  it('gateway decline → 502, refund marked failed, customer told no money moved', async () => {
    const order = await aliceOrder();
    jest.spyOn(paymentSimulator, 'processRefund').mockResolvedValueOnce({ success: false, errorCode: 'SIMULATED_GATEWAY_DECLINE' });

    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Gateway down' });

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('REFUND_PROCESSING_FAILED');
    expect(res.body.error.message).toMatch(/No money has been moved/);
    const { rows: [refund] } = await query('SELECT status, gateway_reference FROM refunds WHERE id = $1', [res.body.error.details.refundId]);
    expect(refund).toEqual({ status: 'failed', gateway_reference: null });
    expect(await auditActions(res.body.error.details.refundId)).toContain('refund.failed');
  });

  it('gateway exception → 502 as well; the customer can retry successfully afterwards', async () => {
    const order = await aliceOrder();
    jest.spyOn(paymentSimulator, 'processRefund').mockRejectedValueOnce(new Error('ECONNRESET'));

    const failed = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Retry me' });
    expect(failed.status).toBe(502);

    const retry = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Retry me' });
    expect(retry.status).toBe(201);
    expect(retry.body.refund.status).toBe('completed');
    expect(await countRefunds(order.id, 'completed')).toBe(1);
  });

  it('database failure inside the transaction → 500 and NOTHING is persisted (rollback)', async () => {
    const order = await aliceOrder();
    const realRecord = auditService.record;
    jest.spyOn(auditService, 'record').mockImplementation((entry, ...rest) => {
      if (entry.action === 'refund.requested') return Promise.reject(Object.assign(new Error('disk full'), { code: '53100' }));
      return realRecord(entry, ...rest);
    });

    const res = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'DB failure' });

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toMatch(/disk full/);
    expect(await countRefunds(order.id)).toBe(0);
    const { rows } = await query(`SELECT COUNT(*) AS n FROM tickets WHERE order_id = $1`, [order.id]);
    expect(rows[0].n).toBe(0); // the auto-created ticket was rolled back too
  });
});

describe('Customer refund tracking', () => {
  it("lists and shows only the customer's own refunds", async () => {
    const order = await aliceOrder();
    const created = await requestRefund(aliceSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Tracking' });

    const list = await aliceSession.get('/api/refunds');
    expect(list.body.items.every((r) => r.orderNumber && r.amountPaise)).toBe(true);
    expect(list.body.items.map((r) => r.id)).toContain(created.body.refund.id);

    expect((await aliceSession.get(`/api/refunds/${created.body.refund.id}`)).status).toBe(200);
    expect((await bobSession.get(`/api/refunds/${created.body.refund.id}`)).status).toBe(404);
    expect(JSON.stringify(list.body)).not.toMatch(/reviewedBy|idempotency/i);
  });
});
