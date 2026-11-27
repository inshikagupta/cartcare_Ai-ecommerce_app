const { pool } = require('../db/pool');
const { escapeLike } = require('../utils/sql');

/**
 * Order data access. Customer-facing lookups ALWAYS include
 * `customer_id = $n` in the SQL itself, so another customer's order can
 * never be loaded by mistake — ownership is part of the query, not an
 * afterthought check in code.
 */

const ORDER_COLUMNS = `
  o.id,
  o.order_number       AS "orderNumber",
  o.customer_id        AS "customerId",
  o.status,
  o.total_amount_paise AS "totalAmountPaise",
  o.currency,
  o.shipping_city      AS "shippingCity",
  o.ordered_at         AS "orderedAt",
  o.shipped_at         AS "shippedAt",
  o.delivered_at       AS "deliveredAt",
  o.cancelled_at       AS "cancelledAt",
  o.payment_reference  AS "paymentReference"`;

const LIST_COLUMNS = `
  ${ORDER_COLUMNS},
  COUNT(i.id)::int AS "itemCount",
  (array_agg(i.product_name ORDER BY i.created_at, i.product_name))[1] AS "firstItemName"`;

/** Builds `WHERE o.id = $n` or `WHERE o.order_number = $n` from a parsed ref. */
function refCondition(ref, paramIndex) {
  return ref.type === 'id' ? `o.id = $${paramIndex}` : `o.order_number = $${paramIndex}`;
}

async function listByCustomer(customerId, { status, limit, offset }, db = pool) {
  const params = [customerId];
  let where = 'WHERE o.customer_id = $1';
  if (status) {
    params.push(status);
    where += ` AND o.status = $${params.length}`;
  }

  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM orders o ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${LIST_COLUMNS}
     FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
     ${where}
     GROUP BY o.id
     ORDER BY o.ordered_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

/** Staff search across all customers: q matches order number, customer name or email. */
async function listAll({ status, customerId, q, limit, offset }, db = pool) {
  const params = [];
  const conditions = [];
  if (status) {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }
  if (customerId) {
    params.push(customerId);
    conditions.push(`o.customer_id = $${params.length}`);
  }
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    const p = `$${params.length}`;
    conditions.push(`(o.order_number ILIKE ${p} OR u.name ILIKE ${p} OR u.email::text ILIKE ${p})`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const from = 'FROM orders o JOIN users u ON u.id = o.customer_id';

  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total ${from} ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${LIST_COLUMNS}, u.name AS "customerName", u.email AS "customerEmail"
     ${from} LEFT JOIN order_items i ON i.order_id = o.id
     ${where}
     GROUP BY o.id, u.id
     ORDER BY o.ordered_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

/** Customer lookup: returns null if the order does not exist OR is not theirs. */
async function findByRefForCustomer(ref, customerId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${ORDER_COLUMNS} FROM orders o WHERE ${refCondition(ref, 1)} AND o.customer_id = $2`,
    [ref.value, customerId]
  );
  return rows[0] || null;
}

/** Staff lookup (no ownership filter) — only reachable through staff routes. */
async function findByRef(ref, db = pool) {
  const { rows } = await db.query(
    `SELECT ${ORDER_COLUMNS}, u.name AS "customerName", u.email AS "customerEmail"
     FROM orders o JOIN users u ON u.id = o.customer_id
     WHERE ${refCondition(ref, 1)}`,
    [ref.value]
  );
  return rows[0] || null;
}

/**
 * Customer lookup that LOCKS the order row until the transaction ends.
 * All refund creation/approval for an order is serialized through this lock,
 * so two concurrent requests can never both pass the eligibility check.
 */
async function findByRefForCustomerForUpdate(ref, customerId, db) {
  const { rows } = await db.query(
    `SELECT ${ORDER_COLUMNS} FROM orders o WHERE ${refCondition(ref, 1)} AND o.customer_id = $2 FOR UPDATE`,
    [ref.value, customerId]
  );
  return rows[0] || null;
}

async function findByIdForUpdate(id, db) {
  const { rows } = await db.query(`SELECT ${ORDER_COLUMNS} FROM orders o WHERE o.id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

async function findByIdempotencyKey(key, db = pool) {
  const { rows } = await db.query(`SELECT ${ORDER_COLUMNS} FROM orders o WHERE o.idempotency_key = $1`, [key]);
  return rows[0] || null;
}

async function create({ customerId, totalAmountPaise, shippingCity, paymentReference, idempotencyKey }, db) {
  const { rows } = await db.query(
    `INSERT INTO orders AS o (customer_id, status, total_amount_paise, shipping_city, payment_reference, idempotency_key)
     VALUES ($1, 'placed', $2, $3, $4, $5) RETURNING ${ORDER_COLUMNS}`,
    [customerId, totalAmountPaise, shippingCity, paymentReference, idempotencyKey]
  );
  return rows[0];
}

async function insertItem({ orderId, productId, productName, sku, category, quantity, unitPricePaise }, db) {
  await db.query(
    `INSERT INTO order_items (order_id, product_id, product_name, sku, category, quantity, unit_price_paise)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [orderId, productId, productName, sku, category, quantity, unitPricePaise]
  );
}

const STATUS_FIELDS = {
  status: 'status', orderedAt: 'ordered_at', shippedAt: 'shipped_at', deliveredAt: 'delivered_at', cancelledAt: 'cancelled_at',
};

async function updateStatusFields(id, fields, db) {
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(STATUS_FIELDS)) {
    if (fields[key] !== undefined) {
      params.push(fields[key]);
      sets.push(`${column} = $${params.length}`);
    }
  }
  params.push(id);
  const { rows } = await db.query(
    `UPDATE orders AS o SET ${sets.join(', ')} WHERE o.id = $${params.length} RETURNING ${ORDER_COLUMNS}`,
    params
  );
  return rows[0];
}

async function findItems(orderId, db = pool) {
  const { rows } = await db.query(
    `SELECT oi.id,
            oi.product_name     AS "productName",
            oi.sku,
            oi.category,
            oi.quantity,
            oi.unit_price_paise AS "unitPricePaise",
            oi.line_total_paise AS "lineTotalPaise",
            oi.product_id       AS "productId",
            p.image_url         AS "imageUrl"
     FROM order_items oi
     LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = $1
     ORDER BY oi.created_at, oi.product_name`,
    [orderId]
  );
  return rows;
}

module.exports = {
  listByCustomer, listAll, findByRefForCustomer, findByRef, findByRefForCustomerForUpdate, findByIdForUpdate, findItems,
  findByIdempotencyKey, create, insertItem, updateStatusFields,
};
