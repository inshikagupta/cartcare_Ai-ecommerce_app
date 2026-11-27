const config = require('../config/env');

const { cookieName, cookieSecure, jwtExpiresInSeconds } = config.auth;

// httpOnly → JavaScript (including any injected XSS script) cannot read it.
// sameSite strict → the browser never sends it on cross-site requests (CSRF).
// secure → HTTPS only (enabled in production).
const baseOptions = {
  httpOnly: true,
  secure: cookieSecure,
  sameSite: 'strict',
  path: '/',
};

function setAuthCookie(res, token) {
  res.cookie(cookieName, token, { ...baseOptions, maxAge: jwtExpiresInSeconds * 1000 });
}

function clearAuthCookie(res) {
  // Must use the same options (minus maxAge) or the browser keeps the cookie.
  res.clearCookie(cookieName, baseOptions);
}

module.exports = { setAuthCookie, clearAuthCookie };
