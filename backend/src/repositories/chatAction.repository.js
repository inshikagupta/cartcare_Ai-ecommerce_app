const { pool } = require('../db/pool');

const COLUMNS = `
  id, ticket_id AS "ticketId", customer_id AS "customerId", type, payload, status, result,
  expires_at AS "expiresAt", decided_at AS "decidedAt", created_at AS "createdAt"`;

/** Creates a pending action; any older pending one on the ticket is expired first. */
async function createReplacingPending({ ticketId, customerId, type, payload }, db) {
  await db.query(
    `UPDATE chat_actions SET status = 'expired', decided_at = now()
     WHERE ticket_id = $1 AND status = 'pending'`,
    [ticketId]
  );
  const { rows } = await db.query(
    `INSERT INTO chat_actions (ticket_id, customer_id, type, payload) VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
    [ticketId, customerId, type, payload]
  );
  return rows[0];
}

async function findByIdForUpdate(id, db) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM chat_actions WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

async function decide(id, { status, result = null }, db = pool) {
  const { rows } = await db.query(
    `UPDATE chat_actions SET status = $2, result = $3, decided_at = COALESCE(decided_at, now())
     WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, status, result]
  );
  return rows[0];
}

async function setResult(id, result, db = pool) {
  await db.query('UPDATE chat_actions SET result = $2 WHERE id = $1', [id, result]);
}

async function listByTicket(ticketId, db = pool) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM chat_actions WHERE ticket_id = $1 ORDER BY created_at`, [ticketId]);
  return rows;
}

module.exports = { createReplacingPending, findByIdForUpdate, decide, setResult, listByTicket };
