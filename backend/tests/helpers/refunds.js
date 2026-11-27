const crypto = require('crypto');
const { query } = require('../../src/db/pool');

const newKey = () => `test-${crypto.randomUUID()}`;

/** POST /api/refunds with an Idempotency-Key (a fresh one unless given). */
function requestRefund(session, body, key = newKey()) {
  return session.post('/api/refunds').set('Idempotency-Key', key).send(body);
}

async function countRefunds(orderId, status) {
  const { rows } = await query(
    `SELECT COUNT(*) AS n FROM refunds WHERE order_id = $1 ${status ? 'AND status = $2' : ''}`,
    status ? [orderId, status] : [orderId]
  );
  return rows[0].n;
}

async function auditActions(entityId) {
  const { rows } = await query('SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at', [entityId]);
  return rows.map((r) => r.action);
}

module.exports = { newKey, requestRefund, countRefunds, auditActions };
