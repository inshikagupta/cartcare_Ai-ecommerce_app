const { query } = require('../../src/db/pool');

/** Creates a ticket through the customer API (so all business rules apply). */
async function createTicketViaApi(session, overrides = {}) {
  const res = await session.post('/api/tickets').send({
    subject: 'Problem with my order',
    description: 'The item arrived damaged and I need help.',
    category: 'order_issue',
    ...overrides,
  });
  if (res.status !== 201) throw new Error(`createTicketViaApi failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.ticket;
}

/** Inserts an internal tool-call record (what the AI agent will write in Phase 8). */
async function insertToolMessage(ticketId, content = 'get_order_details(ORD-1) → ok') {
  await query(
    `INSERT INTO messages (ticket_id, sender_type, content, metadata)
     VALUES ($1, 'tool', $2, $3)`,
    [ticketId, content, { tool: 'get_order_details', args: { order_id: 'ORD-1' }, ok: true }]
  );
}

/** Inserts an open escalation and marks the ticket escalated (Phase 7 does this via the service). */
async function insertOpenEscalation(ticketId) {
  await query(
    `INSERT INTO escalations (ticket_id, summary, reason, created_by_type) VALUES ($1, 'needs review', 'customer_request', 'ai')`,
    [ticketId]
  );
  await query(`UPDATE tickets SET status = 'escalated' WHERE id = $1`, [ticketId]);
}

module.exports = { createTicketViaApi, insertToolMessage, insertOpenEscalation };
