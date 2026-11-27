const authService = require('../services/auth.service');
const userService = require('../services/user.service');
const { setAuthCookie, clearAuthCookie } = require('../utils/authCookie');

// Request context for audit logs.
const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

async function register(req, res) {
  const { user, token } = await authService.register(req.validated.body, contextOf(req));
  setAuthCookie(res, token);
  res.status(201).json({ user });
}

async function login(req, res) {
  const { user, token } = await authService.login(req.validated.body, contextOf(req));
  setAuthCookie(res, token);
  res.status(200).json({ user });
}

function logout(req, res) {
  clearAuthCookie(res);
  res.status(204).end();
}

async function me(req, res) {
  const user = await userService.getById(req.user.id);
  res.status(200).json({ user });
}

module.exports = { register, login, logout, me };
