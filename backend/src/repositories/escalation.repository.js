const { pool } = require('../db/pool');

const ESCALATION_COLUMNS = `
  e.id,
  e.ticket_id       AS "ticketId",
  e.refund_id       AS "refundId",
  e.summary,
  e.reason,
  e.priority,
  e.status,
  e.created_by_type AS "createdByType",
  e.assigned_to     AS "assignedTo",
  e.decision,
  e.decision_note   AS "decisionNote",
  e.decided_by      AS "decidedBy",
  e.decided_at      AS "decidedAt",
  e.created_at      AS "createdAt",
  e.updated_at      AS "updatedAt"`;

// Escalation + ticket, customer, order and refund context for review screens.
const DETAIL_SELECT = `
  SELECT ${ESCALATION_COLUMNS},
         t.ticket_number  AS "ticketNumber",
         t.subject        AS "ticketSubject",
         t.status         AS "ticketStatus",
         t.customer_id    AS "customerId",
         t.order_id       AS "orderId",
         cu.name          AS "customerName",
         cu.email         AS "customerEmail",
         o.order_number   AS "orderNumber",
         r.amount_paise   AS "refundAmountPaise",
         r.status         AS "refundStatus",
         du.name          AS "decidedByName"
  FROM escalations e
  JOIN tickets t      ON t.id = e.ticket_id
  JOIN users cu       ON cu.id = t.customer_id
  LEFT JOIN orders o  ON o.id = t.order_id
  LEFT JOIN refunds r ON r.id = e.refund_id
  LEFT JOIN users du  ON du.id = e.decided_by`;

const OPEN = `('open', 'info_requested')`;

const UPDATABLE = {
  status: 'status',
  refundId: 'refund_id',
  summary: 'summary',
  assignedTo: 'assigned_to',
  decision: 'decision',
  decisionNote: 'decision_note',
  decidedBy: 'decided_by',
  decidedAt: 'decided_at',
};

async function create({ ticketId, refundId = null, summary, reason, priority, createdByType }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO escalations AS e (ticket_id, refund_id, summary, reason, priority, created_by_type)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${ESCALATION_COLUMNS}`,
    [ticketId, refundId, summary, reason, priority, createdByType]
  );
  return rows[0];
}

async function findById(id, db = pool) {
  const { rows } = await db.query(`${DETAIL_SELECT} WHERE e.id = $1`, [id]);
  return rows[0] || null;
}

async function findByIdForUpdate(id, db) {
  const { rows } = await db.query(`SELECT ${ESCALATION_COLUMNS} FROM escalations e WHERE e.id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

async function findOpenByTicket(ticketId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${ESCALATION_COLUMNS} FROM escalations e WHERE e.ticket_id = $1 AND e.status IN ${OPEN}`,
    [ticketId]
  );
  return rows[0] || null;
}

async function findByRefundId(refundId, db = pool) {
  const { rows } = await db.query(`SELECT ${ESCALATION_COLUMNS} FROM escalations e WHERE e.refund_id = $1`, [refundId]);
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
  await db.query(`UPDATE escalations SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
}

/** When the customer answers a "request more info", the escalation returns to the review queue. */
async function reopenInfoRequested(ticketId, db = pool) {
  const { rows } = await db.query(
    `UPDATE escalations SET status = 'open' WHERE ticket_id = $1 AND status = 'info_requested' RETURNING id`,
    [ticketId]
  );
  return rows[0] || null;
}

async function listByTicket(ticketId, db = pool) {
  const { rows } = await db.query(`${DETAIL_SELECT} WHERE e.ticket_id = $1 ORDER BY e.created_at DESC`, [ticketId]);
  return rows;
}

async function hasOpenForTicket(ticketId, db = pool) {
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM escalations WHERE ticket_id = $1 AND status IN ${OPEN}) AS "hasOpen"`,
    [ticketId]
  );
  return rows[0].hasOpen;
}

/** Review queue: open first, then by priority, oldest first. */
async function list({ status, priority, reason, limit, offset }, db = pool) {
  const params = [];
  const conditions = [];
  if (status === 'active') conditions.push(`e.status IN ${OPEN}`);
  else if (status) {
    params.push(status);
    conditions.push(`e.status = $${params.length}`);
  }
  if (priority) {
    params.push(priority);
    conditions.push(`e.priority = $${params.length}`);
  }
  if (reason) {
    params.push(reason);
    conditions.push(`e.reason = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM escalations e ${where}`, params);
  const { rows } = await db.query(
    `${DETAIL_SELECT} ${where}
     ORDER BY CASE WHEN e.status IN ${OPEN} THEN 0 ELSE 1 END,
              CASE e.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
              e.created_at ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

module.exports = {
  ESCALATION_COLUMNS, create, findById, findByIdForUpdate, findOpenByTicket, findByRefundId, update,
  reopenInfoRequested, listByTicket, hasOpenForTicket, list,
};
