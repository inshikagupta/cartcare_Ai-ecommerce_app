const { pool } = require('../db/pool');
const AppError = require('../utils/AppError');

/**
 * 👍/👎 on AI replies. Customers can only rate AI messages on their OWN
 * tickets (checked in SQL). One rating per message; changing it updates it.
 */
async function rateMessage(customerId, ticketId, messageId, { rating, comment }) {
  const { rows } = await pool.query(
    `SELECT m.id FROM messages m JOIN tickets t ON t.id = m.ticket_id
     WHERE m.id = $1 AND m.ticket_id = $2 AND t.customer_id = $3 AND m.sender_type = 'ai'`,
    [messageId, ticketId, customerId]
  );
  if (!rows.length) throw AppError.notFound('Message not found', 'MESSAGE_NOT_FOUND');

  const { rows: [saved] } = await pool.query(
    `INSERT INTO message_feedback (message_id, ticket_id, customer_id, rating, comment)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (message_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment
     RETURNING message_id AS "messageId", rating, comment, updated_at AS "updatedAt"`,
    [messageId, ticketId, customerId, rating, comment || null]
  );
  return saved;
}

/** Staff "AI quality" report for the last N days. */
async function getAiQualityReport({ days = 30 } = {}) {
  // $1 = days (a parameter, never pasted into the SQL text).
  const since = 'now() - make_interval(days => $1::int)';
  const { rows: [summary] } = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM messages WHERE sender_type = 'ai' AND created_at >= ${since})                         AS "aiReplies",
      (SELECT COUNT(*) FROM messages WHERE sender_type = 'ai' AND metadata ? 'replyCorrected' AND created_at >= ${since}) AS "correctedReplies",
      (SELECT COUNT(*) FROM message_feedback WHERE rating = 'up' AND created_at >= ${since})                      AS "thumbsUp",
      (SELECT COUNT(*) FROM message_feedback WHERE rating = 'down' AND created_at >= ${since})                    AS "thumbsDown",
      (SELECT COUNT(*) FROM escalations WHERE created_at >= ${since})                                             AS "escalations",
      (SELECT COUNT(*) FROM escalations WHERE reason = 'customer_request' AND created_at >= ${since})             AS "humanRequests",
      (SELECT COUNT(*) FROM audit_logs WHERE action = 'ai.unavailable' AND created_at >= ${since})                AS "aiOutages",
      (SELECT COUNT(*) FROM audit_logs WHERE action = 'ai.prompt_injection_suspected' AND created_at >= ${since}) AS "injectionAttempts",
      (SELECT COUNT(*) FROM chat_actions WHERE created_at >= ${since})                                            AS "refundProposals",
      (SELECT COUNT(*) FROM chat_actions WHERE status = 'confirmed' AND created_at >= ${since})                   AS "refundProposalsConfirmed"`, [days]);

  const { rows: negative } = await pool.query(`
    SELECT mf.message_id AS "messageId", mf.comment, mf.updated_at AS "ratedAt",
           m.content AS "reply", t.id AS "ticketId", t.ticket_number AS "ticketNumber", u.name AS "customerName"
    FROM message_feedback mf
    JOIN messages m ON m.id = mf.message_id
    JOIN tickets t  ON t.id = mf.ticket_id
    JOIN users u    ON u.id = mf.customer_id
    WHERE mf.rating = 'down' AND mf.created_at >= ${since}
    ORDER BY mf.updated_at DESC
    LIMIT 20`, [days]);

  const rated = summary.thumbsUp + summary.thumbsDown;
  return {
    days,
    summary: { ...summary, satisfactionPercent: rated ? Math.round((summary.thumbsUp / rated) * 100) : null },
    recentNegative: negative,
  };
}

module.exports = { rateMessage, getAiQualityReport };
