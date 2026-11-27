import api from './client';

/** Public: the full policy document + the rules the backend enforces. */
export async function getPolicy() {
  const { data } = await api.get('/policies');
  return data; // { source, document, rules, autoApprovalLimitPaise, index }
}
