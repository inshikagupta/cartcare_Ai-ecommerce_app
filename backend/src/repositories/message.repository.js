const { pool } = require('../db/pool');

const MESSAGE_COLUMNS = `
  m.id,
  m.ticket_id   AS "ticketId",
  m.sender_type AS "senderType",
  m.sender_id   AS "senderId",
  u.name        AS "senderName",
  m.content,
  m.metadata,
  m.created_at  AS "createdAt"`;

const MAX_MESSAGES = 500;

async function create({ ticketId, senderType, senderId = null, content, metadata = {} }, db = pool) {
  const { rows } = await db.query(
    `WITH inserted AS (
       INSERT INTO messages (ticket_id, sender_type, sender_id, content, metadata)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *
     )
     SELECT ${MESSAGE_COLUMNS} FROM inserted m LEFT JOIN users u ON u.id = m.sender_id`,
    [ticketId, senderType, senderId, content, metadata]
  );
  return rows[0];
}

/**
 * Conversation in chronological order.
 * includeToolMessages=false for customers: tool-call records are internal.
 */
async function listByTicket(ticketId, { includeToolMessages = false } = {}, db = pool) {
  const { rows } = await db.query(
    `SELECT ${MESSAGE_COLUMNS}, mf.rating AS "feedback"
     FROM messages m
     LEFT JOIN users u ON u.id = m.sender_id
     LEFT JOIN message_feedback mf ON mf.message_id = m.id
     WHERE m.ticket_id = $1 ${includeToolMessages ? '' : "AND m.sender_type <> 'tool'"}
     ORDER BY m.created_at ASC, m.id ASC
     LIMIT ${MAX_MESSAGES}`,
    [ticketId]
  );
  return rows;
}

module.exports = { create, listByTicket };
