const { pool } = require('../db/pool');
const { escapeLike } = require('../utils/sql');

const TICKET_COLUMNS = `
  t.id,
  t.ticket_number AS "ticketNumber",
  t.customer_id   AS "customerId",
  t.order_id      AS "orderId",
  t.subject,
  t.description,
  t.category,
  t.status,
  t.priority,
  t.assigned_to   AS "assignedTo",
  t.resolved_at   AS "resolvedAt",
  t.created_at    AS "createdAt",
  t.updated_at    AS "updatedAt"`;

// Latest message that a customer could see (tool-call records excluded).
const LAST_MESSAGE_JOIN = `
  LEFT JOIN LATERAL (
    SELECT m.created_at, m.content
    FROM messages m
    WHERE m.ticket_id = t.id AND m.sender_type <> 'tool'
    ORDER BY m.created_at DESC
    LIMIT 1
  ) lm ON TRUE`;

const LIST_EXTRA_COLUMNS = `
  o.order_number      AS "orderNumber",
  lm.created_at       AS "lastMessageAt",
  left(lm.content, 140) AS "lastMessagePreview"`;

const STAFF_EXTRA_COLUMNS = `
  cu.name  AS "customerName",
  cu.email AS "customerEmail",
  au.name  AS "assigneeName",
  EXISTS (
    SELECT 1 FROM escalations e
    WHERE e.ticket_id = t.id AND e.status IN ('open', 'info_requested')
  ) AS "hasOpenEscalation"`;

const STAFF_JOINS = `
  JOIN users cu ON cu.id = t.customer_id
  LEFT JOIN users au ON au.id = t.assigned_to`;

const SORTS = {
  newest: 't.created_at DESC',
  oldest: 't.created_at ASC',
  updated: 't.updated_at DESC',
  priority: `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.created_at ASC`,
};

// Only these fields can be changed through update(); maps API name → column.
const UPDATABLE = {
  status: 'status', priority: 'priority', assignedTo: 'assigned_to', resolvedAt: 'resolved_at', orderId: 'order_id',
};

async function create({ customerId, orderId = null, subject, description, category, priority = 'medium' }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO tickets AS t (customer_id, order_id, subject, description, category, priority)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${TICKET_COLUMNS}`,
    [customerId, orderId, subject, description, category, priority]
  );
  return rows[0];
}

/** Customer lookup — null if missing OR owned by someone else. */
async function findByIdForCustomer(id, customerId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${TICKET_COLUMNS}, o.order_number AS "orderNumber", o.status AS "orderStatus"
     FROM tickets t LEFT JOIN orders o ON o.id = t.order_id
     WHERE t.id = $1 AND t.customer_id = $2`,
    [id, customerId]
  );
  return rows[0] || null;
}

/** Staff lookup with customer / assignee details. */
async function findById(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${TICKET_COLUMNS}, o.order_number AS "orderNumber", ${STAFF_EXTRA_COLUMNS}
     FROM tickets t ${STAFF_JOINS} LEFT JOIN orders o ON o.id = t.order_id
     WHERE t.id = $1`,
    [id]
  );
  return rows[0] || null;
}

/** Locks the ticket row until the surrounding transaction ends (prevents racing updates). */
async function findByIdForUpdate(id, db) {
  const { rows } = await db.query(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.id = $1 FOR UPDATE`, [id]);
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
  if (sets.length === 0) return null;
  params.push(id);
  const { rows } = await db.query(
    `UPDATE tickets AS t SET ${sets.join(', ')} WHERE t.id = $${params.length} RETURNING ${TICKET_COLUMNS}`,
    params
  );
  return rows[0] || null;
}

/** Bumps updated_at (e.g. when a message is added) so "recently updated" sorting works. */
async function touch(id, db = pool) {
  await db.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [id]);
}

async function listByCustomer(customerId, { status, limit, offset }, db = pool) {
  const params = [customerId];
  let where = 'WHERE t.customer_id = $1';
  if (status) {
    params.push(status);
    where += ` AND t.status = $${params.length}`;
  }

  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM tickets t ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${TICKET_COLUMNS}, ${LIST_EXTRA_COLUMNS}
     FROM tickets t LEFT JOIN orders o ON o.id = t.order_id ${LAST_MESSAGE_JOIN}
     ${where}
     ORDER BY t.updated_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

/**
 * Staff list with filters. assignedTo: 'me' | 'unassigned' | <uuid>.
 * q matches ticket number, subject, customer name or email.
 */
async function listAll({ status, priority, category, assignedTo, q, sort = 'newest', limit, offset, currentUserId }, db = pool) {
  const params = [];
  const conditions = [];
  const add = (sqlFn, value) => {
    params.push(value);
    conditions.push(sqlFn(`$${params.length}`));
  };

  if (status) add((p) => `t.status = ${p}`, status);
  if (priority) add((p) => `t.priority = ${p}`, priority);
  if (category) add((p) => `t.category = ${p}`, category);
  if (assignedTo === 'unassigned') conditions.push('t.assigned_to IS NULL');
  else if (assignedTo === 'me') add((p) => `t.assigned_to = ${p}`, currentUserId);
  else if (assignedTo) add((p) => `t.assigned_to = ${p}`, assignedTo);
  if (q) {
    add(
      (p) => `(t.ticket_number ILIKE ${p} OR t.subject ILIKE ${p} OR cu.name ILIKE ${p} OR cu.email::text ILIKE ${p})`,
      `%${escapeLike(q)}%`
    );
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: [{ total }] } = await db.query(
    `SELECT COUNT(*) AS total FROM tickets t ${STAFF_JOINS} ${where}`,
    params
  );
  const { rows } = await db.query(
    `SELECT ${TICKET_COLUMNS}, ${LIST_EXTRA_COLUMNS}, ${STAFF_EXTRA_COLUMNS}
     FROM tickets t ${STAFF_JOINS} LEFT JOIN orders o ON o.id = t.order_id ${LAST_MESSAGE_JOIN}
     ${where}
     ORDER BY ${SORTS[sort] || SORTS.newest}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

async function getStats(db = pool) {
  const { rows: [stats] } = await db.query(`
    SELECT
      COUNT(*)                                                  AS "total",
      COUNT(*) FILTER (WHERE status = 'open')                   AS "open",
      COUNT(*) FILTER (WHERE status = 'in_progress')            AS "inProgress",
      COUNT(*) FILTER (WHERE status = 'awaiting_customer')      AS "awaitingCustomer",
      COUNT(*) FILTER (WHERE status = 'escalated')              AS "escalated",
      COUNT(*) FILTER (WHERE status = 'resolved')               AS "resolved",
      COUNT(*) FILTER (WHERE status = 'closed')                 AS "closed",
      COUNT(*) FILTER (WHERE status NOT IN ('resolved', 'closed') AND assigned_to IS NULL) AS "unassigned",
      COUNT(*) FILTER (WHERE status NOT IN ('resolved', 'closed') AND priority IN ('high', 'urgent')) AS "highPriorityOpen",
      COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now())) AS "createdToday",
      (SELECT COUNT(*) FROM escalations WHERE status IN ('open', 'info_requested')) AS "openEscalations",
      (SELECT COUNT(*) FROM refunds WHERE status = 'pending_review')                 AS "pendingRefunds",
      -- SUM(bigint) returns NUMERIC (sent as a string by pg) → cast back to BIGINT
      (SELECT COALESCE(SUM(amount_paise), 0)::bigint FROM refunds
        WHERE status = 'completed' AND processed_at >= now() - INTERVAL '30 days')   AS "refundedLast30DaysPaise"
    FROM tickets`);

  const { rows: byCategory } = await db.query(`
    SELECT category, COUNT(*) AS count FROM tickets
    WHERE status NOT IN ('resolved', 'closed')
    GROUP BY category ORDER BY count DESC`);

  return { ...stats, openByCategory: byCategory };
}

module.exports = {
  create, findByIdForCustomer, findById, findByIdForUpdate, update, touch, listByCustomer, listAll, getStats,
};
