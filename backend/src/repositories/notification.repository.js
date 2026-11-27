const { pool } = require('../db/pool');

const NOTIFICATION_COLUMNS = `
  id, type, title, body, link,
  read_at    AS "readAt",
  created_at AS "createdAt"`;

async function create({ userId, type, title, body = null, link = null }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO notifications (user_id, type, title, body, link)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${NOTIFICATION_COLUMNS}`,
    [userId, type, title, body, link]
  );
  return rows[0];
}

async function listByUser(userId, { unreadOnly, limit }, db = pool) {
  const { rows } = await db.query(
    `SELECT ${NOTIFICATION_COLUMNS} FROM notifications
     WHERE user_id = $1 ${unreadOnly ? 'AND read_at IS NULL' : ''}
     ORDER BY created_at DESC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
}

async function countUnread(userId, db = pool) {
  const { rows } = await db.query(
    'SELECT COUNT(*) AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [userId]
  );
  return rows[0].count;
}

/** Ownership is part of the WHERE clause: returns null for someone else's notification. */
async function markRead(id, userId, db = pool) {
  const { rows } = await db.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND user_id = $2 RETURNING ${NOTIFICATION_COLUMNS}`,
    [id, userId]
  );
  return rows[0] || null;
}

async function markAllRead(userId, db = pool) {
  const { rowCount } = await db.query(
    'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
    [userId]
  );
  return rowCount;
}

module.exports = { create, listByUser, countUnread, markRead, markAllRead };
