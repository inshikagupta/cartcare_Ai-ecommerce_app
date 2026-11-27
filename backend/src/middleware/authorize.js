const AppError = require('../utils/AppError');

/**
 * Role-based access control. Use AFTER authenticate.
 *   router.get('/users', authenticate, authorize('admin'), handler)
 * This is a coarse route-level check. Record ownership ("is this MY order?")
 * is enforced separately in services/repositories.
 */
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!allowedRoles.includes(req.user.role)) return next(AppError.forbidden());
    return next();
  };
}

module.exports = authorize;
