#!/usr/bin/env node
/**
 * DESTRUCTIVE: drops every table and re-runs all migrations (empty database:
 * no users, products or orders — create the admin with `npm run admin:create`).
 *
 *   npm run db:reset           → development database, empty
 *   npm run db:reset:demo      → development database + OPTIONAL demo data
 *   npm run db:reset:test      → test database
 *
 * Refuses to run when NODE_ENV=production.
 */
if (process.argv.includes('--test')) process.env.NODE_ENV = 'test';

async function resetDatabase({ seed = false, log = console.log } = {}) {
  const config = require('../src/config/env');
  if (config.isProduction) {
    throw new Error('Refusing to reset the database in production.');
  }

  const { query } = require('../src/db/pool');
  const { migrate } = require('./migrate');

  log(`Resetting database "${config.db.name}"`);
  // Dropping the schema removes all tables, sequences, functions and
  // extensions in it; migrations recreate everything from scratch.
  await query('DROP SCHEMA IF EXISTS public CASCADE');
  await query('CREATE SCHEMA public');
  await migrate({ log });

  const { ingestPolicyDocument } = require('../src/rag/ingest');
  const summary = await ingestPolicyDocument({ log: { info: () => {}, warn: () => {} } });
  log(`  ✔ indexed ${summary.chunks} policy chunks`);

  if (seed) {
    const { seedDatabase } = require('./seed');
    await seedDatabase({ log });
  }
}

module.exports = { resetDatabase };

if (require.main === module) {
  const { closePool } = require('../src/db/pool');
  const seed = process.argv.includes('--demo');
  resetDatabase({ seed })
    .then(() => closePool())
    .catch(async (err) => {
      console.error(`✖ ${err.message}`);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
