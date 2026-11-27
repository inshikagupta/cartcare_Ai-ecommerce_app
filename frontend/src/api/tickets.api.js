import api from './client';

export async function listTickets(params = {}) {
  const { data } = await api.get('/tickets', { params });
  return data; // { items, pagination }
}

export async function getTicket(id) {
  const { data } = await api.get(`/tickets/${id}`);
  return data.ticket;
}

export async function createTicket({ subject, description, category, orderRef }) {
  const body = { subject, description, category };
  if (orderRef) body.orderRef = orderRef;
  const { data } = await api.post('/tickets', body);
  return data.ticket;
}

/**
 * Customer message on a ticket. The backend decides who answers:
 * the AI (handledBy: 'ai') or a human specialist (handledBy: 'human').
 * @returns {Promise<{ handledBy, aiAvailable, ticket }>}
 */
export async function sendChatMessage(ticketId, message) {
  const { data } = await api.post(`/tickets/${ticketId}/chat`, { message });
  return data;
}

/** Customer confirms a refund the assistant proposed. → { outcome, ticket } */
export async function confirmAction(ticketId, actionId) {
  const { data } = await api.post(`/tickets/${ticketId}/actions/${actionId}/confirm`);
  return data;
}

export async function cancelAction(ticketId, actionId) {
  const { data } = await api.post(`/tickets/${ticketId}/actions/${actionId}/cancel`);
  return data; // { ticket }
}

/** "Talk to a human" — escalates without involving the AI. */
export async function requestHuman(ticketId) {
  const { data } = await api.post(`/tickets/${ticketId}/escalate`);
  return data; // { handledBy, ticket }
}

/** rating: 'up' | 'down' */
export async function rateMessage(ticketId, messageId, { rating, comment }) {
  const body = comment ? { rating, comment } : { rating };
  const { data } = await api.post(`/tickets/${ticketId}/messages/${messageId}/feedback`, body);
  return data.feedback;
}

/** Starts a new AI conversation (creates a ticket). */
export async function startChat({ message, orderRef }) {
  const body = { message };
  if (orderRef) body.orderRef = orderRef;
  const { data } = await api.post('/chat', body);
  return data;
}
