const userService = require('../services/user.service');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

async function listUsers(req, res) {
  const result = await userService.listUsers(req.validated.query);
  res.status(200).json(result);
}

async function createStaff(req, res) {
  const user = await userService.createStaffAccount(req.user, req.validated.body, contextOf(req));
  res.status(201).json({ user });
}

async function setActive(req, res) {
  const user = await userService.setActive(req.user, req.validated.params.id, req.validated.body.isActive, contextOf(req));
  res.status(200).json({ user });
}

module.exports = { listUsers, createStaff, setActive };
