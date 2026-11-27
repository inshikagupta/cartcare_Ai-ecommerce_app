/**
 * Operational error with an HTTP status and a stable machine-readable code.
 * Services throw these; the central error handler turns them into responses.
 *
 *   throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
 */
class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = 'Bad request', details) {
    return new AppError(400, 'BAD_REQUEST', message, details);
  }

  static unauthorized(message = 'Authentication required') {
    return new AppError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'You do not have permission to perform this action') {
    return new AppError(403, 'FORBIDDEN', message);
  }

  static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
    return new AppError(404, code, message);
  }

  static conflict(message, code = 'CONFLICT') {
    return new AppError(409, code, message);
  }

  static unprocessable(message, code = 'BUSINESS_RULE_VIOLATION', details) {
    return new AppError(422, code, message, details);
  }
}

module.exports = AppError;
