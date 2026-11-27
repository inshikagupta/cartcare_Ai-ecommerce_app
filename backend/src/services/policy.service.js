const fs = require('fs');
const path = require('path');
const { pool } = require('../db/pool');
const policyRepository = require('../repositories/policy.repository');
const { REFUND_AUTO_APPROVAL_LIMIT_PAISE, formatINR } = require('../utils/money');
const { retrievePolicyPassages } = require('../rag/retriever');
const { DEFAULT_POLICY_FILE, BACKEND_ROOT } = require('../rag/ingest');
const embeddings = require('../rag/embeddings');

const SOURCE = path.relative(BACKEND_ROOT, DEFAULT_POLICY_FILE).split(path.sep).join('/');

/**
 * Used by the AI tool search_return_policy. Returns BOTH:
 *  - rules: the structured rules the refund service enforces (authoritative);
 *  - passages: retrieved text from the policy document (RAG) for explanation.
 * The AI may only quote these; it must not invent policy.
 *
 * @param {string} category  a policy category, or 'general'
 * @param {string} [question] the customer's question, to rank general passages
 */
async function searchPolicy(category, question) {
  const policies = await policyRepository.findAll();
  const selected = category === 'general' ? policies : policies.filter((p) => p.category === category);
  const { mode, passages } = await retrievePolicyPassages({ category, question });

  return {
    category,
    found: selected.length > 0,
    rules: selected.map((p) => ({
      category: p.category,
      name: p.displayName,
      returnable: p.isReturnable,
      returnWindowDays: p.returnWindowDays,
      rule: p.description,
    })),
    autoApprovalLimit: formatINR(REFUND_AUTO_APPROVAL_LIMIT_PAISE),
    passages,
    retrievalMode: mode,
    source: SOURCE,
  };
}

/** GET /api/policies — the full, inspectable policy source and index status. */
async function getPublicPolicy() {
  const [rules, { rows: [index] }] = await Promise.all([
    policyRepository.findAll(),
    pool.query('SELECT COUNT(*) AS chunks, COUNT(embedding) AS embedded, MAX(updated_at) AS "indexedAt" FROM policy_chunks WHERE source_file = $1', [SOURCE]),
  ]);
  return {
    source: SOURCE,
    document: fs.readFileSync(DEFAULT_POLICY_FILE, 'utf8'),
    rules,
    autoApprovalLimitPaise: REFUND_AUTO_APPROVAL_LIMIT_PAISE,
    index: {
      chunks: index.chunks,
      embeddedChunks: index.embedded,
      indexedAt: index.indexedAt,
      retrievalMode: embeddings.isEnabled() && index.embedded > 0 ? 'vector' : 'keyword',
    },
  };
}

module.exports = { searchPolicy, getPublicPolicy };
