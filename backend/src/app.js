const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');

const config = require('./config/env');
const logger = require('./config/logger');
const requestId = require('./middleware/requestId');
const csrfProtection = require('./middleware/csrfProtection');
const { apiLimiter } = require('./middleware/rateLimiters');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const apiRouter = require('./routes');
const { createLlmProvider } = require('./ai/providers');

/**
 * Builds the Express app WITHOUT starting a server, so tests can import it
 * and drive it with Supertest.
 *
 * @param {object} [deps]
 * @param {object} [deps.llmProvider]  inject a provider (tests use a scripted
 *                                      fake); defaults to LLM_PROVIDER config.
 */
function createApp({ llmProvider } = {}) {
  const app = express();
  app.locals.llmProvider = llmProvider || createLlmProvider();

  app.disable('x-powered-by');
  // Only trust X-Forwarded-* when actually behind nginx; otherwise clients
  // could spoof their IP and bypass rate limits.
  app.set('trust proxy', config.trustProxy ? 1 : false);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      // Log only what is useful; never headers (cookies) or bodies (PII).
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin and non-browser requests (curl, Postman) have no Origin header.
        if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true, // required for the HttpOnly auth cookie
    })
  );

  app.use(csrfProtection);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api', apiLimiter, apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
