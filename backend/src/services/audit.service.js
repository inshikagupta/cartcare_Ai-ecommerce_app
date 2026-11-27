const { pool } = require('../db/pool');
const auditRepository = require('../repositories/audit.repository');

/**
 * Records a security/business event in the append-only audit_logs table.
 * Pass the transaction client as `db` when the event must commit or roll
 * back together with the change it describes (e.g. a refund).
 * Never put secrets or unnecessary personal data in `metadata`.
 *
 * @param {object} entry
 * @param {string|null} entry.actorId     users.id of who did it (null for unknown/system)
 * @param {'user'|'ai'|'system'} entry.actorType
 * @param {string} entry.action           e.g. 'auth.login_succeeded', 'refund.requested'
 * @param {string} entry.entityType       e.g. 'user', 'refund'
 * @param {string|null} [entry.entityId]
 * @param {object} [entry.metadata]
 * @param {{ ip?: string, requestId?: string }} [context]
 */
async function record(
  { actorId = null, actorType, action, entityType, entityId = null, metadata = {} },
  context = {},
  db = pool
) {
  return auditRepository.insert(
    {
      actorId, actorType, action, entityType, entityId, metadata,
      ip: context.ip || null,
      requestId: context.requestId || null,
    },
    db
  );
}

async function listAuditLogs({ page, limit, ...filters }) {
  const [{ items, total }, actions] = await Promise.all([
    auditRepository.list({ ...filters, limit, offset: (page - 1) * limit }),
    auditRepository.listActions(),
  ]);
  return { items, actions, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

module.exports = { record, listAuditLogs };
