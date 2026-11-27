import api from './client';

/** Staff (agent/admin) API. Every call is authorized by the backend. */

export const getDashboardStats = async () => (await api.get('/admin/dashboard/stats')).data.stats;
export const getAiQuality = async (days = 30) => (await api.get('/admin/ai-quality', { params: { days } })).data;
export const listStaff = async () => (await api.get('/admin/staff')).data.staff;

// Tickets
export const listTickets = async (params) => (await api.get('/admin/tickets', { params })).data;
export const getTicket = async (id) => (await api.get(`/admin/tickets/${id}`)).data.ticket;
export const updateTicket = async (id, changes) => (await api.patch(`/admin/tickets/${id}`, changes)).data.ticket;
export const replyToTicket = async (id, { content, awaitingCustomer }) =>
  (await api.post(`/admin/tickets/${id}/messages`, { content, awaitingCustomer })).data.message;
export const addNote = async (id, body) => (await api.post(`/admin/tickets/${id}/notes`, { body })).data.note;

// Escalations
export const listEscalations = async (params) => (await api.get('/admin/escalations', { params })).data;
export const getEscalation = async (id) => (await api.get(`/admin/escalations/${id}`)).data.escalation;
/** decision: 'approve' | 'reject' | 'request_info' */
export const decideEscalation = async (id, { decision, note }) => {
  const body = { decision };
  if (note) body.note = note;
  return (await api.post(`/admin/escalations/${id}/decision`, body)).data.escalation;
};

// Refunds
export const listRefunds = async (params) => (await api.get('/admin/refunds', { params })).data;
export const approveRefund = async (id, note) => (await api.post(`/admin/refunds/${id}/approve`, note ? { note } : {})).data.refund;
export const rejectRefund = async (id, note) => (await api.post(`/admin/refunds/${id}/reject`, { note })).data.refund;

// Orders, users, audit
export const listOrders = async (params) => (await api.get('/admin/orders', { params })).data;
export const getOrder = async (ref) => (await api.get(`/admin/orders/${encodeURIComponent(ref)}`)).data.order;
export const listUsers = async (params) => (await api.get('/admin/users', { params })).data;
export const createStaff = async (body) => (await api.post('/admin/users', body)).data.user;
export const setUserActive = async (id, isActive) => (await api.patch(`/admin/users/${id}`, { isActive })).data.user;

// Settings, products, order fulfilment
export const getSettings = async () => (await api.get('/admin/settings')).data;
export const listAdminProducts = async (params) => (await api.get('/admin/products', { params })).data;
export const createProduct = async (body) => (await api.post('/admin/products', body)).data.product;
export const updateProduct = async (id, body) => (await api.patch(`/admin/products/${id}`, body)).data.product;
/** status: shipped | delivered | cancelled; deliveredAt (admin only) back-dates a delivery. */
export const updateOrderStatus = async (ref, { status, deliveredAt }) =>
  (await api.patch(`/admin/orders/${encodeURIComponent(ref)}/status`, deliveredAt ? { status, deliveredAt } : { status })).data.order;
export const listAuditLogs = async (params) => (await api.get('/admin/audit-logs', { params })).data;
