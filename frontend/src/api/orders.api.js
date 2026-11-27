import api from './client';

export async function listOrders(params = {}) {
  const { data } = await api.get('/orders', { params });
  return data; // { items, pagination }
}

/**
 * Places an order. Only product ids + quantities are sent — the server reads
 * prices from the database. One Idempotency-Key per checkout attempt.
 * @returns {Promise<{ order, replayed }>}
 */
export async function placeOrder({ items, shippingCity }, idempotencyKey) {
  const { data } = await api.post('/orders', { items, shippingCity }, { headers: { 'Idempotency-Key': idempotencyKey } });
  return data;
}

export async function getOrder(orderRef) {
  const { data } = await api.get(`/orders/${encodeURIComponent(orderRef)}`);
  return data.order;
}
