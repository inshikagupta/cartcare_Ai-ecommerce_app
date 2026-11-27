const { pool } = require('../db/pool');
const { escapeLike } = require('../utils/sql');

const REFUND_COLUMNS = `
  r.id,
  r.order_id          AS "orderId",
  r.ticket_id         AS "ticketId",
  r.requested_by      AS "requestedBy",
  r.amount_paise      AS "amountPaise",
  r.reason,
  r.status,
  r.source,
  r.reviewed_by       AS "reviewedBy",
  r.review_note       AS "reviewNote",
  r.reviewed_at       AS "reviewedAt",
  r.gateway_reference AS "gatewayReference",
  r.processed_at      AS "processedAt",
  r.created_at        AS "createdAt",
  r.updated_at        AS "updatedAt"`;

// Refund + order number, ticket number, customer and reviewer names.
const DETAIL_SELECT = `
  SELECT ${REFUND_COLUMNS},
         o.order_number  AS "orderNumber",
         t.ticket_number AS "ticketNumber",
         cu.name         AS "customerName",
         cu.email        AS "customerEmail",
         rv.name         AS "reviewedByName"
  FROM refunds r
  JOIN orders o       ON o.id = r.order_id
  LEFT JOIN tickets t ON t.id = r.ticket_id
  JOIN users cu       ON cu.id = r.requested_by
  LEFT JOIN users rv  ON rv.id = r.reviewed_by`;

// Fields that may be changed after creation.
const UPDATABLE = {
  status: 'status',
  reviewedBy: 'reviewed_by',
  reviewedAt: 'reviewed_at',
  reviewNote: 'review_note',
  gatewayReference: 'gateway_reference',
  processedAt: 'processed_at',
};

async function create({ orderId, ticketId, requestedBy, amountPaise, reason, status, source, idempotencyKey }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO refunds (order_id, ticket_id, requested_by, amount_paise, reason, status, source, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [orderId, ticketId, requestedBy, amountPaise, reason, status, source, idempotencyKey]
  );
  return rows[0];
}

async function findById(id, db = pool) {
  const { rows } = await db.query(`${DETAIL_SELECT} WHERE r.id = $1`, [id]);
  return rows[0] || null;
}

/** Customer lookup — null if missing or requested by someone else. */
async function findByIdForCustomer(id, customerId, db = pool) {
  const { rows } = await db.query(`${DETAIL_SELECT} WHERE r.id = $1 AND r.requested_by = $2`, [id, customerId]);
  return rows[0] || null;
}

/** Locks the refund row for the rest of the transaction. */
async function findByIdForUpdate(id, db) {
  const { rows } = await db.query(`SELECT ${REFUND_COLUMNS} FROM refunds r WHERE r.id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

async function findByIdempotencyKey(key, db = pool) {
  const { rows } = await db.query(`SELECT ${REFUND_COLUMNS} FROM refunds r WHERE r.idempotency_key = $1`, [key]);
  return rows[0] || null;
}

async function update(id, fields, db = pool) {
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (fields[key] !== undefined) {
      params.push(fields[key]);
      sets.push(`${column} = $${params.length}`);
    }
  }
  if (!sets.length) return;
  params.push(id);
  await db.query(`UPDATE refunds SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
}

async function listByOrder(orderId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${REFUND_COLUMNS} FROM refunds r WHERE r.order_id = $1 ORDER BY r.created_at DESC`,
    [orderId]
  );
  return rows;
}

async function listByTicket(ticketId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${REFUND_COLUMNS} FROM refunds r WHERE r.ticket_id = $1 ORDER BY r.created_at DESC`,
    [ticketId]
  );
  return rows;
}

async function listByCustomer(customerId, { status, limit, offset }, db = pool) {
  const params = [customerId];
  let where = 'WHERE r.requested_by = $1';
  if (status) {
    params.push(status);
    where += ` AND r.status = $${params.length}`;
  }
  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM refunds r ${where}`, params);
  const { rows } = await db.query(
    `${DETAIL_SELECT} ${where} ORDER BY r.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

/** Staff list; q matches order number, ticket number, customer name or email. */
async function listAll({ status, q, limit, offset }, db = pool) {
  const params = [];
  const conditions = [];
  if (status) {
    params.push(status);
    conditions.push(`r.status = $${params.length}`);
  }
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    const p = `$${params.length}`;
    conditions.push(`(o.order_number ILIKE ${p} OR t.ticket_number ILIKE ${p} OR cu.name ILIKE ${p} OR cu.email::text ILIKE ${p})`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: [{ total }] } = await db.query(
    `SELECT COUNT(*) AS total FROM refunds r
     JOIN orders o ON o.id = r.order_id LEFT JOIN tickets t ON t.id = r.ticket_id JOIN users cu ON cu.id = r.requested_by
     ${where}`,
    params
  );
  const { rows } = await db.query(
    `${DETAIL_SELECT} ${where}
     ORDER BY CASE r.status WHEN 'pending_review' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

module.exports = {
  REFUND_COLUMNS, create, findById, findByIdForCustomer, findByIdForUpdate, findByIdempotencyKey, update,
  listByOrder, listByTicket, listByCustomer, listAll,
};
