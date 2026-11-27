const { ZodError } = require('zod');
const AppError = require('../utils/AppError');
const logger = require('../config/logger');

// Connection-level failures → 503 so clients know to retry later.
const DB_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND',
  '57P01', // admin_shutdown
  '57P03', // cannot_connect_now
  '53300', // too_many_connections
]);

/**
 * Safety-net mapping for PostgreSQL errors that escaped a service.
 * Services should translate expected cases (e.g. duplicate refund) into
 * specific AppErrors; this only guarantees a sensible status code and
 * that raw SQL error messages never reach the client.
 */
function mapDatabaseError(err) {
  if (DB_UNAVAILABLE_CODES.has(err.code) || /timeout exceeded when trying to connect/i.test(err.message)) {
    return { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable. Please try again shortly.' };
  }
  switch (err.code) {
    case '23505': return { status: 409, code: 'CONFLICT', message: 'This resource already exists or conflicts with an existing one.' };
    case '23503': return { status: 422, code: 'INVALID_REFERENCE', message: 'A referenced resource does not exist.' };
    case '23514': return { status: 422, code: 'CONSTRAINT_VIOLATION', message: 'The request violates a data rule.' };
    case '22P02': return { status: 400, code: 'INVALID_INPUT', message: 'Invalid input format.' };
    case '57014': return { status: 503, code: 'QUERY_TIMEOUT', message: 'The request took too long. Please try again.' };
    default: return null;
  }
}

/**
 * Central error handler. Every error response has the same shape:
 *   { error: { code, message, details?, requestId } }
 * Unexpected errors are logged with full detail but returned as a generic
 * 500 so internals (SQL, stack traces, secrets) never leak to the client.
 */
/**
 * Turns any error into { status, body } (and logs it). Shared by the JSON
 * error handler and the streaming (SSE) chat endpoints.
 */
function toErrorResponse(err, req) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong. Please try again later.';
  let details;

  const dbError = typeof err.code === 'string' ? mapDatabaseError(err) : null;

  if (err instanceof AppError) {
    status = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed';
    details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large';
  } else if (dbError) {
    ({ status, code, message } = dbError);
  }

  const log = req.log || logger;
  if (status >= 500 || dbError) {
    // Unexpected or database-originated: log the full error for debugging.
    log.error({ err, requestId: req.id }, 'Request failed');
  } else {
    // Expected client errors: pino-http already logs the request at warn level.
    log.debug({ code, status, requestId: req.id }, message);
  }

  return { status, body: { error: { code, message, ...(details ? { details } : {}), requestId: req.id } } };
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const { status, body } = toErrorResponse(err, req);
  res.status(status).json(body);
}

module.exports = errorHandler;
module.exports.toErrorResponse = toErrorResponse;
