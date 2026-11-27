const config = require('./config/env');
const logger = require('./config/logger');
const { checkConnection, closePool } = require('./db/pool');
const createApp = require('./app');
const { ingestPolicyDocument } = require('./rag/ingest');
const { startOrderFulfilmentJob } = require('./jobs/orderFulfilment.job');

const app = createApp();
const stopFulfilmentJob = startOrderFulfilmentJob();

const server = app.listen(config.port, async () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'API server listening');
  // Don't crash if the DB is down at boot — /api/health reports it and the
  // pool reconnects automatically once PostgreSQL is reachable.
  try {
    await checkConnection();
    logger.info({ database: config.db.name }, 'Connected to PostgreSQL');
    // Keep the RAG index in sync with policies/return-policy.md.
    await ingestPolicyDocument().catch((err) => logger.error({ err: { message: err.message } }, 'Policy indexing failed'));
  } catch (err) {
    logger.error({ err: { message: err.message, code: err.code } }, 'PostgreSQL is not reachable');
  }
});

// Graceful shutdown: stop accepting connections, let in-flight requests
// finish, then close the database pool.
function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  stopFulfilmentJob();
  server.close(async () => {
    await closePool().catch((err) => logger.error({ err }, 'Error closing DB pool'));
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
