const { pool } = require('../db/pool');

const NOTE_COLUMNS = `
  n.id,
  n.ticket_id     AS "ticketId",
  n.escalation_id AS "escalationId",
  n.author_id     AS "authorId",
  u.name          AS "authorName",
  n.body,
  n.created_at    AS "createdAt"`;

async function create({ ticketId, escalationId = null, authorId, body }, db = pool) {
  const { rows } = await db.query(
    `WITH inserted AS (
       INSERT INTO internal_notes (ticket_id, escalation_id, author_id, body)
       VALUES ($1, $2, $3, $4) RETURNING *
     )
     SELECT ${NOTE_COLUMNS} FROM inserted n JOIN users u ON u.id = n.author_id`,
    [ticketId, escalationId, authorId, body]
  );
  return rows[0];
}

async function listByTicket(ticketId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${NOTE_COLUMNS}
     FROM internal_notes n JOIN users u ON u.id = n.author_id
     WHERE n.ticket_id = $1
     ORDER BY n.created_at ASC`,
    [ticketId]
  );
  return rows;
}

module.exports = { create, listByTicket };
