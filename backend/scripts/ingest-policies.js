#!/usr/bin/env node
/**
 * Indexes backend/policies/return-policy.md into policy_chunks (RAG).
 *   npm run rag:ingest
 * Safe to re-run: unchanged chunks are not re-embedded. Fails if the document
 * disagrees with the refund_policies table.
 */
if (process.argv.includes('--test')) process.env.NODE_ENV = 'test';

const config = require('../src/config/env');
const { closePool } = require('../src/db/pool');
const { ingestPolicyDocument } = require('../src/rag/ingest');

const log = { info: (o, m) => console.log(`  ✔ ${m}`, o), warn: (o, m) => console.warn(`  ⚠ ${m}`, o?.err?.message || '') };

console.log(`Indexing policy document into "${config.db.name}" (embeddings: ${config.ai.embeddingsEnabled ? 'Gemini' : 'off → keyword search'})`);
ingestPolicyDocument({ log })
  .then(() => closePool())
  .catch(async (err) => {
    console.error(`✖ ${err.message}`);
    await closePool().catch(() => {});
    process.exit(1);
  });
