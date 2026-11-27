const { pool } = require('../db/pool');

async function insert(entry, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO audit_logs (actor_id, actor_type, action, entity_type, entity_id, metadata, ip_address, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      entry.actorId, entry.actorType, entry.action, entry.entityType, entry.entityId,
      entry.metadata, entry.ip, entry.requestId,
    ]
  );
  return rows[0];
}

/** Admin audit viewer: newest first, optional filters. */
async function list({ action, entityType, entityId, actorType, limit, offset }, db = pool) {
  const params = [];
  const conditions = [];
  const add = (column, value) => {
    params.push(value);
    conditions.push(`${column} = $${params.length}`);
  };
  if (action) add('a.action', action);
  if (entityType) add('a.entity_type', entityType);
  if (entityId) add('a.entity_id', entityId);
  if (actorType) add('a.actor_type', actorType);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM audit_logs a ${where}`, params);
  const { rows } = await db.query(
    `SELECT a.id, a.actor_id AS "actorId", u.name AS "actorName", u.role AS "actorRole", a.actor_type AS "actorType",
            a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.metadata,
            host(a.ip_address) AS "ipAddress", a.request_id AS "requestId", a.created_at AS "createdAt"
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
     ${where}
     ORDER BY a.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

async function listActions(db = pool) {
  const { rows } = await db.query('SELECT DISTINCT action FROM audit_logs ORDER BY action');
  return rows.map((r) => r.action);
}

module.exports = { insert, list, listActions };
