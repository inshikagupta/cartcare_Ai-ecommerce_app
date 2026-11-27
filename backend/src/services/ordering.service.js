const crypto = require('crypto');
const config = require('../config/env');
const AppError = require('../utils/AppError');
const { parseOrderRef } = require('../utils/orderRef');
const { formatINR } = require('../utils/money');
const { withTransaction } = require('../db/transaction');
const orderRepository = require('../repositories/order.repository');
const productRepository = require('../repositories/product.repository');
const auditService = require('./audit.service');
const notificationService = require('./notification.service');
const orderService = require('./order.service');

/**
 * Customer self-service ordering + order lifecycle.
 *
 * Checkout rules:
 *  - The browser sends ONLY product ids and quantities. Prices, names and
 *    categories are read from the products table (never trusted from input).
 *  - Product rows are locked (FOR UPDATE, in id order) so stock can never be
 *    oversold by concurrent checkouts.
 *  - An Idempotency-Key makes a double-clicked "Place order" return the same
 *    order instead of creating two.
 *  - Payment is SIMULATED (a reference is recorded; no money moves).
 */

const MAX_QUANTITY_PER_PRODUCT = 10;

// Staff-driven transitions. Returns are handled by the refund workflow.
const ALLOWED_TRANSITIONS = {
  placed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
  returned: [],
};

const STATUS_MESSAGES = {
  shipped: (o) => ({ title: `${o.orderNumber} has shipped`, body: 'Your order is on its way.' }),
  delivered: (o) => ({ title: `${o.orderNumber} was delivered`, body: 'Need help with it? Our support assistant is available 24/7.' }),
  cancelled: (o) => ({ title: `${o.orderNumber} was cancelled`, body: 'The simulated payment for this order has been voided.' }),
};

const simulatedPaymentReference = () => `SIMPAY-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

// =============================================================================
// Checkout
// =============================================================================

/**
 * @param {string} customerId   from req.user (never from the body)
 * @param {{ items: Array<{productId, quantity}>, shippingCity: string }} input
 * @param {string} idempotencyKey
 * @returns {Promise<{ order: object, replayed: boolean }>}
 */
async function placeOrder(customerId, { items, shippingCity }, idempotencyKey, context = {}) {
  // Merge duplicate lines for the same product.
  const quantities = new Map();
  for (const { productId, quantity } of items) quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  for (const [productId, quantity] of quantities) {
    if (quantity > MAX_QUANTITY_PER_PRODUCT) {
      throw AppError.unprocessable(`You can order at most ${MAX_QUANTITY_PER_PRODUCT} of the same product.`, 'QUANTITY_LIMIT', { productId });
    }
  }
  const storedKey = `${customerId}:${idempotencyKey}`;

  let result;
  try {
    result = await withTransaction(async (client) => {
      const existing = await orderRepository.findByIdempotencyKey(storedKey, client);
      if (existing) return { orderId: existing.id, replayed: true };

      const products = await productRepository.findByIdsForUpdate([...quantities.keys()].sort(), client);
      const byId = new Map(products.map((p) => [p.id, p]));

      let totalPaise = 0;
      for (const [productId, quantity] of quantities) {
        const product = byId.get(productId);
        if (!product || !product.isActive) {
          throw AppError.unprocessable('One of the products is no longer available.', 'PRODUCT_UNAVAILABLE', { productId });
        }
        if (product.stock < quantity) {
          throw AppError.conflict(
            product.stock === 0 ? `${product.name} is out of stock.` : `Only ${product.stock} × ${product.name} left in stock.`,
            'OUT_OF_STOCK'
          );
        }
        totalPaise += product.pricePaise * quantity;
      }

      const order = await orderRepository.create(
        { customerId, totalAmountPaise: totalPaise, shippingCity, paymentReference: simulatedPaymentReference(), idempotencyKey: storedKey },
        client
      );
      for (const [productId, quantity] of quantities) {
        const p = byId.get(productId);
        await orderRepository.insertItem(
          { orderId: order.id, productId, productName: p.name, sku: p.sku, category: p.category, quantity, unitPricePaise: p.pricePaise },
          client
        );
        await productRepository.adjustStock(productId, -quantity, client);
      }

      await auditService.record(
        { actorId: customerId, actorType: 'user', action: 'order.placed', entityType: 'order', entityId: order.id,
          metadata: { orderNumber: order.orderNumber, totalPaise, lines: quantities.size } },
        context,
        client
      );
      await notificationService.notify(
        customerId,
        { type: 'order.placed', title: `Order ${order.orderNumber} placed`, body: `Total ${formatINR(totalPaise)} (simulated payment).`, link: `/orders/${order.orderNumber}` },
        client
      );
      return { orderId: order.id, replayed: false };
    });
  } catch (err) {
    // Two concurrent requests with the same key: the loser returns the winner's order.
    if (err.code === '23505' && err.constraint === 'orders_idempotency_key_key') {
      const existing = await orderRepository.findByIdempotencyKey(storedKey);
      result = { orderId: existing.id, replayed: true };
    } else {
      throw err;
    }
  }

  return { order: await orderService.getCustomerOrder(customerId, result.orderId), replayed: result.replayed };
}

// =============================================================================
// Staff status changes (+ admin back-dating for demos)
// =============================================================================

/**
 * @param {object} staffUser  req.user
 * @param {string} orderRef
 * @param {{ status: string, deliveredAt?: Date }} change
 */
async function updateOrderStatus(staffUser, orderRef, { status, deliveredAt }, context = {}) {
  const ref = parseOrderRef(orderRef);
  if (!ref) throw AppError.badRequest('Invalid order reference.');

  if (deliveredAt) {
    if (staffUser.role !== 'admin') throw AppError.forbidden('Only an admin can back-date a delivery.');
    if (!config.orders.backdatingEnabled) throw new AppError(403, 'BACKDATING_DISABLED', 'Back-dating deliveries is disabled on this server.');
    if (status !== 'delivered') throw AppError.badRequest('deliveredAt can only be set together with status "delivered".');
  }

  const base = await orderRepository.findByRef(ref);
  if (!base) throw AppError.notFound('Order not found', 'ORDER_NOT_FOUND');

  await withTransaction(async (client) => {
    const order = await orderRepository.findByIdForUpdate(base.id, client);
    const backdateOnly = deliveredAt && order.status === 'delivered' && status === 'delivered';
    // Admin back-dating writes the whole timeline (ordered → shipped → delivered),
    // so it may start from placed or shipped too. Cancelled/returned stay final.
    const backdateAllowed = deliveredAt && ['placed', 'shipped', 'delivered'].includes(order.status);

    if (!backdateAllowed && !ALLOWED_TRANSITIONS[order.status].includes(status)) {
      throw AppError.unprocessable(`Cannot change an order from "${order.status}" to "${status}".`, 'INVALID_ORDER_TRANSITION');
    }

    const now = new Date();
    const fields = { status };
    if (status === 'shipped') fields.shippedAt = now;
    if (status === 'cancelled') fields.cancelledAt = now;
    if (status === 'delivered') {
      const when = deliveredAt || now;
      fields.deliveredAt = when;
      // Keep the timeline consistent when an admin back-dates a delivery.
      if (new Date(order.orderedAt) > when) fields.orderedAt = new Date(when.getTime() - 2 * 24 * 3600 * 1000);
      fields.shippedAt = !order.shippedAt || new Date(order.shippedAt) > when ? new Date(when.getTime() - 24 * 3600 * 1000) : order.shippedAt;
      if (fields.orderedAt && fields.shippedAt < fields.orderedAt) fields.shippedAt = fields.orderedAt;
    }

    const updated = await orderRepository.updateStatusFields(order.id, fields, client);

    if (status === 'cancelled') {
      for (const item of await orderRepository.findItems(order.id, client)) {
        if (item.productId) await productRepository.adjustStock(item.productId, item.quantity, client);
      }
    }

    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: backdateOnly || deliveredAt ? 'order.delivery_backdated' : 'order.status_changed',
        entityType: 'order', entityId: order.id,
        metadata: { orderNumber: order.orderNumber, from: order.status, to: status, ...(deliveredAt ? { deliveredAt } : {}) } },
      context,
      client
    );
    if (!backdateOnly && STATUS_MESSAGES[status]) {
      await notificationService.notify(order.customerId, { type: `order.${status}`, ...STATUS_MESSAGES[status](updated), link: `/orders/${order.orderNumber}` }, client);
    }
  });

  return orderService.getOrderForStaff(base.id);
}

// =============================================================================
// Automatic (simulated) fulfilment
// =============================================================================

/**
 * One pass of the simulated courier: placed → shipped after N seconds,
 * shipped → delivered after M seconds. Only self-service orders (with a
 * checkout payment reference) are touched. Each UPDATE is atomic and
 * conditional on the current status, so concurrent runs (several server
 * instances) can never move an order twice.
 */
async function runAutoFulfilment({ shipAfterSeconds = config.orders.autoShipAfterSeconds, deliverAfterSeconds = config.orders.autoDeliverAfterSeconds } = {}) {
  return withTransaction(async (client) => {
    const { rows: shipped } = await client.query(
      `UPDATE orders SET status = 'shipped', shipped_at = now()
       WHERE status = 'placed' AND payment_reference IS NOT NULL
         AND ordered_at <= now() - make_interval(secs => $1)
       RETURNING id, customer_id AS "customerId", order_number AS "orderNumber"`,
      [shipAfterSeconds]
    );
    const { rows: delivered } = await client.query(
      `UPDATE orders SET status = 'delivered', delivered_at = now()
       WHERE status = 'shipped' AND payment_reference IS NOT NULL
         AND shipped_at <= now() - make_interval(secs => $1)
       RETURNING id, customer_id AS "customerId", order_number AS "orderNumber"`,
      [deliverAfterSeconds]
    );

    for (const [status, rows] of [['shipped', shipped], ['delivered', delivered]]) {
      for (const o of rows) {
        await notificationService.notify(o.customerId, { type: `order.${status}`, ...STATUS_MESSAGES[status](o), link: `/orders/${o.orderNumber}` }, client);
        await auditService.record(
          { actorType: 'system', action: 'order.status_changed', entityType: 'order', entityId: o.id,
            metadata: { orderNumber: o.orderNumber, to: status, automatic: true } },
          {},
          client
        );
      }
    }
    return { shipped: shipped.length, delivered: delivered.length };
  });
}

function getOrderSettings() {
  return { ...config.orders };
}

module.exports = { placeOrder, updateOrderStatus, runAutoFulfilment, getOrderSettings, ALLOWED_TRANSITIONS, MAX_QUANTITY_PER_PRODUCT };
