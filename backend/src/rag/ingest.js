const fs = require('fs');
const path = require('path');
const logger = require('../config/logger');
const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/transaction');
const policyRepository = require('../repositories/policy.repository');
const embeddings = require('./embeddings');
const { chunkPolicyDocument, parsePolicyFacts } = require('./chunker');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_POLICY_FILE = path.join(BACKEND_ROOT, 'policies/return-policy.md');

/**
 * The document the AI quotes and the table the backend enforces MUST agree,
 * otherwise the assistant could explain a rule the system does not apply.
 * Ingestion refuses an inconsistent document.
 */
async function assertConsistentWithDatabase(markdown) {
  const facts = parsePolicyFacts(markdown);
  const policies = await policyRepository.findAll();
  const problems = [];

  for (const p of policies) {
    const f = facts.get(p.category);
    if (!f) problems.push(`missing section for category "${p.category}"`);
    else {
      if (f.returnable !== p.isReturnable) problems.push(`${p.category}: Returnable is ${f.returnable}, database says ${p.isReturnable}`);
      if (f.returnWindowDays !== p.returnWindowDays) problems.push(`${p.category}: Return window is ${f.returnWindowDays} days, database says ${p.returnWindowDays}`);
    }
  }
  for (const category of facts.keys()) {
    if (!policies.some((p) => p.category === category)) problems.push(`section for unknown category "${category}"`);
  }

  if (problems.length) {
    throw new AppError(500, 'POLICY_MISMATCH', `Policy document does not match refund_policies: ${problems.join('; ')}`);
  }
}

/**
 * Loads the policy document into policy_chunks. Idempotent:
 * - unchanged chunks keep their stored embedding (no repeated API calls);
 * - changed chunks are re-embedded (or embedding cleared if embeddings are off);
 * - chunks no longer in the document are deleted.
 * If the embedding API fails, chunks are still stored and keyword search works.
 */
async function ingestPolicyDocument({ filePath = DEFAULT_POLICY_FILE, log = logger } = {}) {
  const markdown = fs.readFileSync(filePath, 'utf8');
  const sourceFile = path.relative(BACKEND_ROOT, filePath).split(path.sep).join('/');

  await assertConsistentWithDatabase(markdown);
  const chunks = chunkPolicyDocument(markdown);

  const { pool } = require('../db/pool');
  const { rows: existing } = await pool.query(
    `SELECT chunk_index AS "chunkIndex", content_hash AS "contentHash", embedding IS NOT NULL AS "hasEmbedding"
     FROM policy_chunks WHERE source_file = $1`,
    [sourceFile]
  );
  const byIndex = new Map(existing.map((r) => [r.chunkIndex, r]));

  const vectors = new Map();
  if (embeddings.isEnabled()) {
    const toEmbed = chunks.filter((c) => {
      const old = byIndex.get(c.chunkIndex);
      return !(old && old.contentHash === c.contentHash && old.hasEmbedding);
    });
    if (toEmbed.length) {
      try {
        const result = await embeddings.embedTexts(toEmbed.map((c) => `${c.sectionTitle}\n${c.content}`), { taskType: 'RETRIEVAL_DOCUMENT' });
        toEmbed.forEach((c, i) => vectors.set(c.chunkIndex, result[i]));
      } catch (err) {
        log.warn({ err: { message: err.message } }, 'Policy embedding failed; keyword search will be used for these chunks');
      }
    }
  }

  await withTransaction(async (client) => {
    await client.query('DELETE FROM policy_chunks WHERE source_file = $1 AND chunk_index >= $2', [sourceFile, chunks.length]);
    for (const c of chunks) {
      const vector = vectors.has(c.chunkIndex) ? embeddings.toSqlVector(vectors.get(c.chunkIndex)) : null;
      await client.query(
        `INSERT INTO policy_chunks (source_file, category, section_title, chunk_index, content, content_hash, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7::vector)
         ON CONFLICT (source_file, chunk_index) DO UPDATE SET
           category      = EXCLUDED.category,
           section_title = EXCLUDED.section_title,
           content       = EXCLUDED.content,
           content_hash  = EXCLUDED.content_hash,
           -- keep the stored vector only if the text did not change
           embedding     = CASE
                             WHEN EXCLUDED.embedding IS NULL AND policy_chunks.content_hash = EXCLUDED.content_hash
                             THEN policy_chunks.embedding
                             ELSE EXCLUDED.embedding
                           END`,
        [sourceFile, c.category, c.sectionTitle, c.chunkIndex, c.content, c.contentHash, vector]
      );
    }
  });

  const { rows: [stats] } = await pool.query(
    `SELECT COUNT(*) AS chunks, COUNT(embedding) AS embedded FROM policy_chunks WHERE source_file = $1`,
    [sourceFile]
  );
  const summary = { sourceFile, chunks: stats.chunks, embedded: stats.embedded, newlyEmbedded: vectors.size };
  log.info(summary, 'Policy document indexed');
  return summary;
}

module.exports = { ingestPolicyDocument, assertConsistentWithDatabase, DEFAULT_POLICY_FILE, BACKEND_ROOT };
