const { query } = require('../../src/db/pool');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Inserts an order with items. Amounts in PAISE.
 *   createOrder({ customerId, status: 'delivered', deliveredDaysAgo: 5,
 *                 items: [{ category: 'apparel', unitPricePaise: 149900 }] })
 */
async function createOrder({
  customerId,
  orderNumber,
  status = 'delivered',
  deliveredDaysAgo = 5,
  orderedDaysAgo,
  items = [{ category: 'apparel', unitPricePaise: 149900 }],
}) {
  const deliveredAt = status === 'delivered' || status === 'returned' ? new Date(Date.now() - deliveredDaysAgo * DAY_MS) : null;
  const orderedAt = new Date(Date.now() - (orderedDaysAgo ?? deliveredDaysAgo + 3) * DAY_MS);
  const total = items.reduce((sum, i) => sum + (i.quantity || 1) * i.unitPricePaise, 0);

  const columns = ['customer_id', 'status', 'total_amount_paise', 'ordered_at', 'delivered_at'];
  const values = [customerId, status, total, orderedAt, deliveredAt];
  if (orderNumber) {
    columns.push('order_number');
    values.push(orderNumber);
  }
  const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
  const { rows: [order] } = await query(
    `INSERT INTO orders (${columns.join(', ')}) VALUES (${placeholders}) RETURNING id, order_number AS "orderNumber"`,
    values
  );

  for (const [index, item] of items.entries()) {
    await query(
      `INSERT INTO order_items (order_id, product_name, sku, category, quantity, unit_price_paise)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [order.id, item.productName || `Product ${index + 1}`, `SKU-${index + 1}`, item.category, item.quantity || 1, item.unitPricePaise]
    );
  }
  return { ...order, totalAmountPaise: total };
}

/** Inserts a refund row directly (bypassing business rules) for test setup. */
async function createRefund({ orderId, requestedBy, amountPaise, status = 'completed' }) {
  const completed = status === 'completed';
  const { rows: [refund] } = await query(
    `INSERT INTO refunds (order_id, requested_by, amount_paise, reason, status, source, gateway_reference, processed_at)
     VALUES ($1, $2, $3, 'test refund', $4, 'customer_form', $5, $6) RETURNING id`,
    [orderId, requestedBy, amountPaise, status, completed ? `SIMREF-${Math.random().toString(36).slice(2, 10)}` : null, completed ? new Date() : null]
  );
  return refund;
}

module.exports = { createOrder, createRefund };
