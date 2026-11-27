const config = require('../config/env');
const AppError = require('../utils/AppError');

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Defence-in-depth against CSRF, on top of the SameSite=Strict cookie:
 * 1. If the browser sends an Origin header on a state-changing request, it
 *    must be one of our allowed origins.
 * 2. Request bodies must be JSON. HTML forms can only send urlencoded,
 *    multipart or text/plain bodies without a CORS preflight, so a cross-site
 *    form submission is rejected.
 */
function csrfProtection(req, res, next) {
  if (!UNSAFE_METHODS.has(req.method)) return next();

  const origin = req.get('Origin');
  if (origin && !config.corsOrigins.includes(origin)) {
    return next(new AppError(403, 'CSRF_ORIGIN_REJECTED', 'Cross-site request blocked'));
  }

  const hasBody = Number(req.get('Content-Length') || 0) > 0 || req.get('Transfer-Encoding') !== undefined;
  if (hasBody && !req.is('application/json')) {
    return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json'));
  }

  return next();
}

module.exports = csrfProtection;
