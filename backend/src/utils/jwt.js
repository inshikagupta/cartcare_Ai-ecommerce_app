const jwt = require('jsonwebtoken');
const config = require('../config/env');

const { jwtSecret, jwtExpiresInSeconds, jwtIssuer, jwtAudience } = config.auth;

/**
 * Signs a short-lived access token. The payload is deliberately minimal:
 * `sub` (user id) and `role`. The role in the token is NOT trusted for
 * authorization — authenticate() reloads the user from the database.
 */
function signAccessToken(user) {
  return jwt.sign({ role: user.role }, jwtSecret, {
    subject: user.id,
    expiresIn: jwtExpiresInSeconds,
    issuer: jwtIssuer,
    audience: jwtAudience,
    algorithm: 'HS256',
  });
}

/**
 * Verifies signature, expiry, issuer and audience. Pinning `algorithms`
 * blocks "alg: none" and algorithm-confusion attacks. Throws if invalid.
 */
function verifyAccessToken(token) {
  return jwt.verify(token, jwtSecret, {
    algorithms: ['HS256'],
    issuer: jwtIssuer,
    audience: jwtAudience,
  });
}

module.exports = { signAccessToken, verifyAccessToken };
