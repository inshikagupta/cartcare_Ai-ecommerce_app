const { randomUUID } = require('crypto');

const VALID_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Attaches a request ID to every request (reuses a well-formed incoming
 * X-Request-Id, e.g. from nginx) and echoes it in the response so a UI
 * error can be correlated with a backend log line.
 */
function requestId(req, res, next) {
  const incoming = req.get('X-Request-Id');
  req.id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}

module.exports = requestId;
