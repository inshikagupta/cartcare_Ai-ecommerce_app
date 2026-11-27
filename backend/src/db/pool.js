const { Pool, types } = require('pg');
const config = require('../config/env');
const logger = require('../config/logger');

// pg returns BIGINT (OID 20) as a string because it can exceed JS's safe
// integer range. Our BIGINT columns hold money in paise and COUNT(*) results,
// both far below Number.MAX_SAFE_INTEGER (≈ ₹90 trillion), so parse to Number.
types.setTypeParser(20, (value) => Number(value));

const pool = new Pool({
  connectionString: config.db.url,
  max: config.db.poolMax,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  // Protects the API from runaway queries holding connections.
  statement_timeout: 15_000,
  application_name: 'ecom-support-backend',
});

// An idle client can error (e.g. DB restarted). Without this handler the
// process would crash; the pool discards the broken client automatically.
pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected error on idle PostgreSQL client');
});

const SLOW_QUERY_MS = 500;

/**
 * Run a parameterized query on the pool. ALWAYS pass values via `params`
 * ($1, $2, ...) — never string-concatenate user input into SQL.
 */
async function query(text, params = []) {
  const start = Date.now();
  const result = await pool.query(text, params);
  const durationMs = Date.now() - start;
  if (durationMs > SLOW_QUERY_MS) {
    // Log the SQL text only, never params (they may contain personal data).
    logger.warn({ durationMs, sql: text.slice(0, 200) }, 'Slow query');
  }
  return result;
}

async function checkConnection() {
  await pool.query('SELECT 1');
}

async function closePool() {
  await pool.end();
}

module.exports = { pool, query, checkConnection, closePool };
