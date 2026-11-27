const { pool } = require('../db/pool');
const messageRepository = require('../repositories/message.repository');

/**
 * Customers see a reduced view of each message:
 *  - 'tool' messages (records of backend tool calls) are excluded entirely;
 *  - metadata is reduced to a small allowlist of status indicators the chat
 *    UI may display (never tool arguments or internal details).
 */
// actionId → confirm/cancel card; orderNumbers → order cards in the chat.
const CUSTOMER_VISIBLE_METADATA = ['refundId', 'refundStatus', 'escalationId', 'ticketStatus', 'amountPaise', 'actionId', 'orderNumbers'];

function toCustomerView(message) {
  const metadata = {};
  for (const key of CUSTOMER_VISIBLE_METADATA) {
    if (message.metadata?.[key] !== undefined) metadata[key] = message.metadata[key];
  }
  return {
    id: message.id,
    ticketId: message.ticketId,
    senderType: message.senderType,
    // Customers see agent names; staff identities beyond that stay internal.
    senderName: message.senderType === 'agent' || message.senderType === 'customer' ? message.senderName : null,
    content: message.content,
    metadata,
    createdAt: message.createdAt,
    ...(message.senderType === 'ai' ? { feedback: message.feedback || null } : {}),
  };
}

async function addMessage({ ticketId, senderType, senderId = null, content, metadata = {} }, db = pool) {
  return messageRepository.create({ ticketId, senderType, senderId, content, metadata }, db);
}

async function listForCustomer(ticketId) {
  const messages = await messageRepository.listByTicket(ticketId, { includeToolMessages: false });
  return messages.map(toCustomerView);
}

async function listForStaff(ticketId) {
  return messageRepository.listByTicket(ticketId, { includeToolMessages: true });
}

module.exports = { addMessage, listForCustomer, listForStaff, toCustomerView };
