const request = require('supertest');
const createApp = require('../../src/app');
const { closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createOrder, createRefund } = require('../helpers/orders');

const app = createApp();

let alice;
let bob;
let agent;
let aliceSession;
let bobSession;
let agentSession;
const orders = {};

beforeAll(async () => {
  await truncateAll();
  alice = await createUser({ name: 'Alice' });
  bob = await createUser({ name: 'Bob' });
  agent = await createUser({ role: 'agent' });

  orders.eligible = await createOrder({ customerId: alice.id, orderNumber: 'ORD-20001', deliveredDaysAgo: 5, orderedDaysAgo: 9, items: [{ category: 'apparel', unitPricePaise: 149900 }] });
  orders.expired = await createOrder({ customerId: alice.id, orderNumber: 'ORD-20002', deliveredDaysAgo: 40, orderedDaysAgo: 45, items: [{ category: 'electronics', unitPricePaise: 349900 }] });
  orders.shipped = await createOrder({ customerId: alice.id, orderNumber: 'ORD-20003', status: 'shipped', orderedDaysAgo: 2, items: [{ category: 'home', unitPricePaise: 279900 }] });
  orders.partial = await createOrder({
    customerId: alice.id, orderNumber: 'ORD-20004', deliveredDaysAgo: 8, orderedDaysAgo: 8.5,
    items: [{ category: 'apparel', unitPricePaise: 459900 }, { category: 'books', unitPricePaise: 49900 }],
  });
  await createRefund({ orderId: orders.partial.id, requestedBy: alice.id, amountPaise: 49900 });
  orders.bobs = await createOrder({ customerId: bob.id, orderNumber: 'ORD-20009', deliveredDaysAgo: 1, items: [{ category: 'electronics', unitPricePaise: 1850000 }] });

  [aliceSession, bobSession, agentSession] = await Promise.all([loginAs(app, alice), loginAs(app, bob), loginAs(app, agent)]);
});

afterAll(async () => {
  await closePool();
});

describe('GET /api/orders (customer)', () => {
  it('401 when not logged in', async () => {
    expect((await request(app).get('/api/orders')).status).toBe(401);
  });

  it("returns ONLY the customer's own orders, newest first", async () => {
    const res = await aliceSession.get('/api/orders');

    expect(res.status).toBe(200);
    // ordered: 20003 (2 days ago), 20004 (8.5), 20001 (9), 20002 (45)
    expect(res.body.items.map((o) => o.orderNumber)).toEqual(['ORD-20003', 'ORD-20004', 'ORD-20001', 'ORD-20002']);
    expect(res.body.items.every((o) => o.customerId === alice.id)).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('ORD-20009');
    expect(res.body.items[1]).toMatchObject({ orderNumber: 'ORD-20004', itemCount: 2, totalAmountPaise: 509800 });
    expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 4, totalPages: 1 });
  });

  it('filters by status and paginates', async () => {
    const shipped = await aliceSession.get('/api/orders?status=shipped');
    expect(shipped.body.items.map((o) => o.orderNumber)).toEqual(['ORD-20003']);

    const page2 = await aliceSession.get('/api/orders?limit=3&page=2');
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.pagination.totalPages).toBe(2);
  });

  it('400 for an invalid status filter', async () => {
    const res = await aliceSession.get('/api/orders?status=lost');
    expect(res.status).toBe(400);
  });

  it('403 for staff (they must use /api/admin/orders)', async () => {
    expect((await agentSession.get('/api/orders')).status).toBe(403);
  });
});

describe('GET /api/orders/:orderRef (customer)', () => {
  it.each(['ORD-20001', 'ord-20001', '20001'])('finds own order by %s', async (ref) => {
    const res = await aliceSession.get(`/api/orders/${ref}`);
    expect(res.status).toBe(200);
    expect(res.body.order.orderNumber).toBe('ORD-20001');
  });

  it('finds own order by UUID', async () => {
    const res = await aliceSession.get(`/api/orders/${orders.eligible.id}`);
    expect(res.status).toBe(200);
  });

  it('includes items with return-policy details and an eligible refund summary', async () => {
    const { body: { order } } = await aliceSession.get('/api/orders/ORD-20001');

    expect(order.items[0]).toMatchObject({
      category: 'apparel', categoryName: 'Apparel & Footwear', lineTotalPaise: 149900,
      returnPolicy: { isReturnable: true, returnWindowDays: 30 }, isWithinReturnWindow: true,
    });
    expect(order.items[0].returnDeadline).toBeDefined();
    expect(order.refundSummary).toEqual({
      eligible: true, reasonCode: null, reason: null, refundablePaise: 149900, refundedPaise: 0, pendingRefundPaise: 0,
    });
  });

  it('reports an expired return window', async () => {
    const { body: { order } } = await aliceSession.get('/api/orders/ORD-20002');
    expect(order.refundSummary).toMatchObject({ eligible: false, reasonCode: 'RETURN_WINDOW_EXPIRED', refundablePaise: 0 });
  });

  it('reports a not-yet-delivered order', async () => {
    const { body: { order } } = await aliceSession.get('/api/orders/ORD-20003');
    expect(order.refundSummary.reasonCode).toBe('ORDER_NOT_DELIVERED');
  });

  it('shows past refunds and the remaining refundable balance', async () => {
    const { body: { order } } = await aliceSession.get('/api/orders/ORD-20004');
    expect(order.refunds).toHaveLength(1);
    expect(order.refundSummary).toMatchObject({ eligible: true, refundablePaise: 459900, refundedPaise: 49900 });
  });

  describe("another customer's order", () => {
    it('returns the SAME 404 as a non-existent order (no information leak)', async () => {
      const othersOrder = await aliceSession.get('/api/orders/ORD-20009');
      const othersById = await aliceSession.get(`/api/orders/${orders.bobs.id}`);
      const missing = await aliceSession.get('/api/orders/ORD-99999');

      for (const res of [othersOrder, othersById, missing]) {
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
        expect(res.body.error.message).toBe('Order not found');
      }
      expect(JSON.stringify(othersOrder.body)).not.toMatch(/Bob|1850000/);
    });

    it('the owner can still see it', async () => {
      const res = await bobSession.get('/api/orders/ORD-20009');
      expect(res.status).toBe(200);
    });
  });

  it('400 for a malformed order reference (including SQL-injection attempts)', async () => {
    const res = await aliceSession.get(`/api/orders/${encodeURIComponent("ORD-1' OR '1'='1")}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('Staff order endpoints /api/admin/orders', () => {
  it('403 for customers', async () => {
    expect((await aliceSession.get('/api/admin/orders')).status).toBe(403);
    expect((await aliceSession.get('/api/admin/orders/ORD-20009')).status).toBe(403);
  });

  it("agents can view any customer's order with customer details", async () => {
    const res = await agentSession.get('/api/admin/orders/ORD-20009');
    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({ orderNumber: 'ORD-20009', customerName: 'Bob', customerEmail: bob.email });
    expect(res.body.order.refundSummary.eligible).toBe(true);
  });

  it('agents can list and search all orders', async () => {
    const all = await agentSession.get('/api/admin/orders');
    expect(all.body.pagination.total).toBe(5);

    const byNumber = await agentSession.get('/api/admin/orders?q=20009');
    expect(byNumber.body.items.map((o) => o.orderNumber)).toEqual(['ORD-20009']);

    const byCustomer = await agentSession.get(`/api/admin/orders?customerId=${alice.id}`);
    expect(byCustomer.body.pagination.total).toBe(4);
  });

  it('treats LIKE wildcards in search text literally', async () => {
    const res = await agentSession.get(`/api/admin/orders?q=${encodeURIComponent('%')}`);
    expect(res.body.items).toHaveLength(0);
  });

  it('404 for an unknown order', async () => {
    expect((await agentSession.get('/api/admin/orders/ORD-99999')).status).toBe(404);
  });
});
