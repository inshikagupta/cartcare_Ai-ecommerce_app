#!/usr/bin/env node
/**
 * Minimal SQL migration runner.
 *
 *   npm run db:migrate         → development database (DATABASE_URL)
 *   npm run db:migrate:test    → test database (TEST_DATABASE_URL)
 *
 * - Applies db/migrations/NNN_name.sql files in filename order.
 * - Records each applied file + SHA-256 checksum in schema_migrations.
 * - Each file runs in its own transaction: it applies fully or not at all.
 * - Refuses to continue if an already-applied file was edited
 *   (create a NEW migration instead of changing an old one).
 * - Uses a PostgreSQL advisory lock so two runners can't migrate at once
 *   (e.g. two backend containers starting together).
 */
if (process.argv.includes('--test')) process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIGRATIONS_DIR = path.resolve(__dirname, '../db/migrations');
const MIGRATION_FILE = /^\d{3}_[a-z0-9_]+\.sql$/;
const ADVISORY_LOCK_ID = 7_271_001;

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

async function migrate({ log = console.log } = {}) {
  const { pool } = require('../src/db/pool');
  const client = await pool.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename    TEXT PRIMARY KEY,
        checksum    CHAR(64)    NOT NULL,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const { rows } = await client.query('SELECT filename, checksum FROM schema_migrations');
    const applied = new Map(rows.map((r) => [r.filename, r.checksum]));

    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => MIGRATION_FILE.test(f)).sort();
    let appliedCount = 0;

    for (const file of files) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      const checksum = sha256(sql);

      if (applied.has(file)) {
        if (applied.get(file) !== checksum) {
          throw new Error(
            `Migration ${file} was modified after it was applied. ` +
              'Create a new migration file instead (or run db:reset in development).'
          );
        }
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [
          file,
          checksum,
        ]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
      log(`  ✔ applied ${file}`);
      appliedCount += 1;
    }

    log(appliedCount === 0 ? '  Database schema is up to date.' : `  ${appliedCount} migration(s) applied.`);
    return appliedCount;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]).catch(() => {});
    client.release();
  }
}

module.exports = { migrate };

if (require.main === module) {
  const config = require('../src/config/env');
  const { closePool } = require('../src/db/pool');
  console.log(`Running migrations on "${config.db.name}" (${config.nodeEnv})`);
  migrate()
    .then(() => closePool())
    .catch(async (err) => {
      console.error(`✖ ${err.message}`);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
