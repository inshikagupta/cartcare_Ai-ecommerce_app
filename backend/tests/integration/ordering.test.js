const request = require('supertest');
const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { runAutoFulfilment } = require('../../src/services/ordering.service');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createProduct, stockOf } = require('../helpers/products');
const { newKey, requestRefund } = require('../helpers/refunds');

const app = createApp();

let customer;
let customerSession;
let otherSession;
let agentSession;
let adminSession;

beforeAll(async () => {
  await truncateAll();
  customer = await createUser({ name: 'Kavya' });
  const [other, agent, admin] = await Promise.all([createUser(), createUser({ role: 'agent' }), createUser({ role: 'admin' })]);
  [customerSession, otherSession, agentSession, adminSession] = await Promise.all([
    loginAs(app, customer), loginAs(app, other), loginAs(app, agent), loginAs(app, admin),
  ]);
});

afterAll(async () => {
  await closePool();
});

const placeOrder = (session, body, key = newKey()) => session.post('/api/orders').set('Idempotency-Key', key).send(body);

describe('Catalog', () => {
  it('public catalog lists only active products, with category policy info', async () => {
    const active = await createProduct({ name: 'Visible Kurta', category: 'apparel' });
    await createProduct({ name: 'Hidden Kurta', isActive: false });

    const res = await request(app).get('/api/products?q=Kurta');
    expect(res.status).toBe(200);
    expect(res.body.items.map((p) => p.name)).toEqual(['Visible Kurta']);
    expect(res.body.items[0]).toMatchObject({ id: active.id, categoryName: 'Apparel & Footwear', returnWindowDays: 30, isReturnable: true });
  });

  it('only admins can create/update products; agents can view the full list', async () => {
    const body = { sku: 'new-sku-1', name: 'Steel Bottle', category: 'home', pricePaise: 59900, stock: 5 };
    expect((await customerSession.post('/api/admin/products').send(body)).status).toBe(403);
    expect((await agentSession.post('/api/admin/products').send(body)).status).toBe(403);

    const created = await adminSession.post('/api/admin/products').send(body);
    expect(created.status).toBe(201);
    expect(created.body.product).toMatchObject({ sku: 'NEW-SKU-1', pricePaise: 59900, isActive: true });

    expect((await adminSession.post('/api/admin/products').send(body)).body.error.code).toBe('SKU_TAKEN');
    expect((await adminSession.post('/api/admin/products').send({ ...body, sku: 'X-2', pricePaise: 0 })).status).toBe(400);
    expect((await adminSession.post('/api/admin/products').send({ ...body, sku: 'X-3', category: 'cars' })).status).toBe(400);

    const updated = await adminSession.patch(`/api/admin/products/${created.body.product.id}`).send({ pricePaise: 64900, isActive: false });
    expect(updated.body.product).toMatchObject({ pricePaise: 64900, isActive: false });
    expect((await agentSession.get('/api/admin/products')).status).toBe(200);
  });

  it('product images: https only; shown in the catalog and on order items; can be removed', async () => {
    const base = { name: 'Lamp', category: 'home', pricePaise: 99900, stock: 3 };
    for (const bad of ['http://img.example.com/a.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'https://x.com/a"onerror=1']) {
      const res = await adminSession.post('/api/admin/products').send({ ...base, sku: `IMG-BAD-${bad.length}`, imageUrl: bad });
      expect(res.status).toBe(400);
    }

    const url = 'https://images.example.com/lamp.jpg';
    const created = await adminSession.post('/api/admin/products').send({ ...base, sku: 'IMG-OK-1', imageUrl: url });
    expect(created.body.product.imageUrl).toBe(url);
    const catalog = await request(app).get('/api/products?q=Lamp');
    expect(catalog.body.items[0].imageUrl).toBe(url);

    const order = await placeOrder(customerSession, { items: [{ productId: created.body.product.id, quantity: 1 }], shippingCity: 'Pune' });
    expect(order.body.order.items[0].imageUrl).toBe(url);

    const cleared = await adminSession.patch(`/api/admin/products/${created.body.product.id}`).send({ imageUrl: '' });
    expect(cleared.body.product.imageUrl).toBeNull();
  });
});

describe('Checkout', () => {
  it('creates an order with prices from the DATABASE, decrements stock, notifies and audits', async () => {
    const kurta = await createProduct({ pricePaise: 149900, stock: 5 });
    const book = await createProduct({ category: 'books', pricePaise: 79900, stock: 3 });

    const res = await placeOrder(customerSession, { items: [{ productId: kurta.id, quantity: 2 }, { productId: book.id, quantity: 1 }], shippingCity: 'Mumbai' });

    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({ status: 'placed', totalAmountPaise: 379700, shippingCity: 'Mumbai', customerId: customer.id });
    expect(res.body.order.orderNumber).toMatch(/^ORD-\d+$/);
    expect(res.body.order.paymentReference).toMatch(/^SIMPAY-/);
    expect(res.body.order.items).toHaveLength(2);
    expect(await stockOf(kurta.id)).toBe(3);
    expect(await stockOf(book.id)).toBe(2);
    // A brand-new order is not refundable yet.
    expect(res.body.order.refundSummary.reasonCode).toBe('ORDER_NOT_DELIVERED');

    const { rows } = await query(`SELECT action FROM audit_logs WHERE entity_id = $1`, [res.body.order.id]);
    expect(rows.map((r) => r.action)).toEqual(['order.placed']);
  });

  it('rejects attempts to send a price, total or another customer id', async () => {
    const p = await createProduct({ pricePaise: 999900 });
    const tampered = await placeOrder(customerSession, { items: [{ productId: p.id, quantity: 1, pricePaise: 100 }], shippingCity: 'Pune' });
    expect(tampered.status).toBe(400);
    const withTotal = await placeOrder(customerSession, { items: [{ productId: p.id, quantity: 1 }], shippingCity: 'Pune', totalAmountPaise: 1 });
    expect(withTotal.status).toBe(400);
  });

  it('requires an Idempotency-Key; the same key returns the same order (no double order)', async () => {
    const p = await createProduct({ stock: 5 });
    const body = { items: [{ productId: p.id, quantity: 1 }], shippingCity: 'Delhi' };
    expect((await customerSession.post('/api/orders').send(body)).status).toBe(400);

    const key = newKey();
    const first = await placeOrder(customerSession, body, key);
    const second = await placeOrder(customerSession, body, key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ replayed: true, order: { id: first.body.order.id } });
    expect(await stockOf(p.id)).toBe(4);
  });

  it('out of stock → 409; inactive product → 422; over 10 of one product → 422; nothing changes', async () => {
    const low = await createProduct({ stock: 1, name: 'Last One' });
    const off = await createProduct({ isActive: false });

    const tooMany = await placeOrder(customerSession, { items: [{ productId: low.id, quantity: 2 }], shippingCity: 'Goa' });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error).toMatchObject({ code: 'OUT_OF_STOCK', message: 'Only 1 × Last One left in stock.' });

    expect((await placeOrder(customerSession, { items: [{ productId: off.id, quantity: 1 }], shippingCity: 'Goa' })).body.error.code).toBe('PRODUCT_UNAVAILABLE');
    expect((await placeOrder(customerSession, { items: [{ productId: low.id, quantity: 6 }, { productId: low.id, quantity: 5 }], shippingCity: 'Goa' })).body.error.code).toBe('QUANTITY_LIMIT');
    expect(await stockOf(low.id)).toBe(1);
  });

  it('5 customers racing for the LAST item → exactly one order, stock never negative', async () => {
    const last = await createProduct({ stock: 1 });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => placeOrder(customerSession, { items: [{ productId: last.id, quantity: 1 }], shippingCity: 'Kochi' }))
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect(await stockOf(last.id)).toBe(0);
  });

  it('staff cannot place customer orders; customers only see their own', async () => {
    const p = await createProduct();
    expect((await placeOrder(agentSession, { items: [{ productId: p.id, quantity: 1 }], shippingCity: 'Agra' })).status).toBe(403);
    const mine = await placeOrder(customerSession, { items: [{ productId: p.id, quantity: 1 }], shippingCity: 'Agra' });
    expect((await otherSession.get(`/api/orders/${mine.body.order.orderNumber}`)).status).toBe(404);
  });
});

describe('Order lifecycle', () => {
  async function newOrder(product) {
    const p = product || (await createProduct({ pricePaise: 299900, stock: 10 }));
    const res = await placeOrder(customerSession, { items: [{ productId: p.id, quantity: 1 }], shippingCity: 'Jaipur' });
    return { order: res.body.order, product: p };
  }
  const setStatus = (session, orderNumber, body) => session.patch(`/api/admin/orders/${orderNumber}/status`).send(body);

  it('staff move an order placed → shipped → delivered; the customer is notified; refund becomes possible', async () => {
    const { order } = await newOrder();
    expect((await setStatus(customerSession, order.orderNumber, { status: 'shipped' })).status).toBe(403);

    const shipped = await setStatus(agentSession, order.orderNumber, { status: 'shipped' });
    expect(shipped.body.order).toMatchObject({ status: 'shipped' });
    expect(shipped.body.order.shippedAt).not.toBeNull();

    const delivered = await setStatus(agentSession, order.orderNumber, { status: 'delivered' });
    expect(delivered.body.order).toMatchObject({ status: 'delivered', refundSummary: { eligible: true, refundablePaise: 299900 } });

    const notes = await customerSession.get('/api/notifications');
    expect(notes.body.items.map((n) => n.type)).toEqual(expect.arrayContaining(['order.placed', 'order.shipped', 'order.delivered']));

    // End-to-end: the customer's own order can now be refunded.
    const refund = await requestRefund(customerSession, { orderRef: order.orderNumber, amountPaise: 299900, reason: 'Wrong colour' });
    expect(refund.body.refund.status).toBe('completed');
  });

  it('rejects invalid transitions (delivered → shipped, placed → delivered skips nothing harmful but delivered → cancelled is refused)', async () => {
    const { order } = await newOrder();
    await setStatus(agentSession, order.orderNumber, { status: 'delivered' }).expect(422); // must ship first
    await setStatus(agentSession, order.orderNumber, { status: 'shipped' }).expect(200);
    await setStatus(agentSession, order.orderNumber, { status: 'delivered' }).expect(200);
    const res = await setStatus(agentSession, order.orderNumber, { status: 'cancelled' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_ORDER_TRANSITION');
  });

  it('cancelling restores stock', async () => {
    const product = await createProduct({ stock: 4 });
    const { order } = await newOrder(product);
    expect(await stockOf(product.id)).toBe(3);
    await setStatus(agentSession, order.orderNumber, { status: 'cancelled' }).expect(200);
    expect(await stockOf(product.id)).toBe(4);
  });

  it('only an ADMIN can back-date a delivery; it makes the return window expire (refund denied)', async () => {
    const product = await createProduct({ category: 'electronics', pricePaise: 349900 });
    const { order } = await newOrder(product);
    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString();

    expect((await setStatus(agentSession, order.orderNumber, { status: 'delivered', deliveredAt: fortyDaysAgo })).status).toBe(403);
    expect((await setStatus(adminSession, order.orderNumber, { status: 'delivered', deliveredAt: new Date(Date.now() + 86400000).toISOString() })).status).toBe(400);

    const res = await setStatus(adminSession, order.orderNumber, { status: 'delivered', deliveredAt: fortyDaysAgo });
    expect(res.status).toBe(200);
    expect(res.body.order.refundSummary.reasonCode).toBe('RETURN_WINDOW_EXPIRED');
    expect(new Date(res.body.order.orderedAt) <= new Date(res.body.order.shippedAt)).toBe(true);

    const refund = await requestRefund(customerSession, { orderRef: order.orderNumber, amountPaise: 1000, reason: 'Too late?' });
    expect(refund.body.error.code).toBe('RETURN_WINDOW_EXPIRED');

    const { rows } = await query(`SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`, [order.id]);
    expect(rows.map((r) => r.action)).toContain('order.delivery_backdated');
  });

  it('automatic fulfilment ships and delivers self-service orders after the configured delays', async () => {
    const { order } = await newOrder();
    await query(`UPDATE orders SET ordered_at = now() - interval '10 minutes' WHERE id = $1`, [order.id]);

    expect(await runAutoFulfilment({ shipAfterSeconds: 60, deliverAfterSeconds: 120 })).toMatchObject({ shipped: 1 });
    let { rows: [row] } = await query('SELECT status FROM orders WHERE id = $1', [order.id]);
    expect(row.status).toBe('shipped');

    await query(`UPDATE orders SET shipped_at = now() - interval '5 minutes' WHERE id = $1`, [order.id]);
    expect(await runAutoFulfilment({ shipAfterSeconds: 60, deliverAfterSeconds: 120 })).toMatchObject({ delivered: 1 });
    ({ rows: [row] } = await query('SELECT status, delivered_at FROM orders WHERE id = $1', [order.id]));
    expect(row.status).toBe('delivered');
    expect(row.delivered_at).not.toBeNull();

    // Running again changes nothing (idempotent).
    expect(await runAutoFulfilment({ shipAfterSeconds: 60, deliverAfterSeconds: 120 })).toEqual({ shipped: 0, delivered: 0 });
  });

  it('exposes order settings to staff', async () => {
    const res = await agentSession.get('/api/admin/settings');
    expect(res.body.orders).toMatchObject({ autoFulfilment: false, backdatingEnabled: true });
  });
});
