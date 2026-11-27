import api from './client';

export async function listRefunds(params = {}) {
  const { data } = await api.get('/refunds', { params });
  return data; // { items, pagination }
}

/**
 * @param {{ orderRef: string, amountPaise: number, reason: string, ticketId?: string }} body
 * @param {string} idempotencyKey  one key per refund attempt — resending the
 *   same key (double click, network retry) returns the SAME refund.
 * @returns {Promise<{ refund, replayed }>}
 */
export async function requestRefund(body, idempotencyKey) {
  const { data } = await api.post('/refunds', body, { headers: { 'Idempotency-Key': idempotencyKey } });
  return data;
}
