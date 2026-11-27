const { pool } = require('./pool');
const logger = require('../config/logger');

/**
 * Runs `work(client)` inside a single PostgreSQL transaction.
 * - COMMIT if `work` resolves, ROLLBACK if it throws (the error is re-thrown).
 * - Every query that must be atomic has to use the `client` passed in,
 *   not the shared pool.
 *
 *   const refund = await withTransaction(async (client) => {
 *     await client.query('SELECT ... FOR UPDATE', [...]);
 *     return client.query('INSERT ...', [...]);
 *   });
 */
async function withTransaction(work) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // Connection is in an unknown state: destroy it instead of reusing it.
      releaseError = rollbackErr;
      logger.error({ err: rollbackErr }, 'Transaction rollback failed');
    }
    throw err;
  } finally {
    client.release(releaseError);
  }
}

module.exports = { withTransaction };
