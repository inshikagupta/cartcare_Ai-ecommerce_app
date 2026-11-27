const { pool } = require('../db/pool');
const AppError = require('../utils/AppError');
const notificationRepository = require('../repositories/notification.repository');

/**
 * In-app notifications. `notify` accepts a transaction client so the
 * notification is only stored if the action it describes commits.
 */
async function notify(userId, { type, title, body, link }, db = pool) {
  return notificationRepository.create({ userId, type, title, body, link }, db);
}

async function listForUser(userId, { unreadOnly, limit }) {
  const [items, unreadCount] = await Promise.all([
    notificationRepository.listByUser(userId, { unreadOnly, limit }),
    notificationRepository.countUnread(userId),
  ]);
  return { items, unreadCount };
}

async function markRead(userId, notificationId) {
  const notification = await notificationRepository.markRead(notificationId, userId);
  if (!notification) throw AppError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
  return notification;
}

async function markAllRead(userId) {
  return { updated: await notificationRepository.markAllRead(userId) };
}

module.exports = { notify, listForUser, markRead, markAllRead };
