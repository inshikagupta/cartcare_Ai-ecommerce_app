const pino = require('pino');
const config = require('./env');

// Structured JSON logs. Sensitive fields are redacted wherever they appear
// so secrets and unnecessary personal data never reach log storage.
const logger = pino({
  level: config.logLevel,
  base: { service: 'ecom-support-backend' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.password_hash',
      '*.token',
      '*.apiKey',
      '*.email',
    ],
    censor: '[REDACTED]',
  },
  // Human-readable output only in local development.
  transport:
    config.nodeEnv === 'development'
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } }
      : undefined,
});

module.exports = logger;
