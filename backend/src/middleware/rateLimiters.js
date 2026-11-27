const { rateLimit } = require('express-rate-limit');
const config = require('../config/env');

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function limitHandler(req, res) {
  res.status(429).json({
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many requests, please try again later.',
      requestId: req.id,
    },
  });
}

// Applied to all /api routes (including /api/auth — there is no separate,
// stricter login/register limit). Several open tabs that auto-refresh (ticket,
// notifications, dashboard) share one IP, so the default leaves headroom.
// The health check is never limited (Docker/monitoring probes it constantly).
const apiLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: config.rateLimit.apiMax,
  skip: (req) => req.path === '/health',
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limitHandler,
});

// AI chat is expensive (LLM calls): limit per USER (identity from authenticate).
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.ai.chatRateLimitPerMinute,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  // A specific message: the customer should know to slow down, not that the site is broken.
  handler: (req, res) => {
    res.status(429).json({
      error: {
        code: 'TOO_MANY_MESSAGES',
        message: "You're sending messages too quickly. Please wait a minute and try again.",
        requestId: req.id,
      },
    });
  },
});

module.exports = { apiLimiter, chatLimiter, limitHandler };
