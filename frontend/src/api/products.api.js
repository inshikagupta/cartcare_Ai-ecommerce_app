import api from './client';

/** Public catalog (active products only). */
export async function listProducts(params = {}) {
  const { data } = await api.get('/products', { params });
  return data; // { items, pagination }
}
