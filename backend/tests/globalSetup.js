/**
 * Runs once before all test files: drops and re-creates the TEST database
 * schema from the migrations, so every `npm test` starts from a clean,
 * known state. env.js guarantees the target database name ends in _test.
 */
module.exports = async () => {
  require('./setupEnv');
  const { resetDatabase } = require('../scripts/reset-db');
  const { closePool } = require('../src/db/pool');

  try {
    await resetDatabase({ seed: false, log: () => {} });
  } catch (err) {
    throw new Error(
      `Could not prepare the test database: ${err.message}\n` +
        'Is PostgreSQL running? Start it with: docker compose up -d db'
    );
  } finally {
    await closePool();
  }
};
