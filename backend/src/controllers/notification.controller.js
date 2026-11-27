const notificationService = require('../services/notification.service');

async function list(req, res) {
  res.status(200).json(await notificationService.listForUser(req.user.id, req.validated.query));
}

async function markRead(req, res) {
  const notification = await notificationService.markRead(req.user.id, req.validated.params.id);
  res.status(200).json({ notification });
}

async function markAllRead(req, res) {
  res.status(200).json(await notificationService.markAllRead(req.user.id));
}

module.exports = { list, markRead, markAllRead };
