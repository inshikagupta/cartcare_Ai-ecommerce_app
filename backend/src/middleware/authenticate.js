const config = require('../config/env');
const AppError = require('../utils/AppError');
const { verifyAccessToken } = require('../utils/jwt');
const userRepository = require('../repositories/user.repository');

const invalidSession = () =>
  new AppError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired. Please sign in again.');

/**
 * Verifies the JWT from the HttpOnly cookie and loads the CURRENT user from
 * the database, so a deactivated account or changed role takes effect
 * immediately instead of when the token expires.
 *
 * Sets req.user = { id, name, email, role }. This is the ONLY trusted source
 * of identity for the rest of the request (including AI tool calls).
 */
async function authenticate(req, res, next) {
  const token = req.cookies?.[config.auth.cookieName];
  if (!token) return next(AppError.unauthorized());

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next(invalidSession());
  }

  const user = await userRepository.findById(payload.sub);
  if (!user || !user.isActive) return next(invalidSession());

  req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  return next();
}

module.exports = authenticate;
