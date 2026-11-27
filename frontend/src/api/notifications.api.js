import api from './client';

export async function listNotifications(params = { limit: 10 }) {
  const { data } = await api.get('/notifications', { params });
  return data; // { items, unreadCount }
}

export async function markNotificationRead(id) {
  await api.patch(`/notifications/${id}/read`);
}

export async function markAllNotificationsRead() {
  await api.post('/notifications/read-all');
}
