const { query } = require('../../src/db/pool');

/** Empties all business tables (keeps refund_policies and policy_chunks). */
async function truncateAll() {
  await query(`
    TRUNCATE users, products, orders, order_items, tickets, chat_actions, message_feedback, messages, refunds, escalations,
             internal_notes, notifications, audit_logs
    RESTART IDENTITY CASCADE`);
}

module.exports = { truncateAll };
