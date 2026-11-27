const { pool } = require('../db/pool');
const logger = require('../config/logger');
const embeddings = require('./embeddings');

/**
 * Hybrid policy retrieval.
 *
 *  1. CATEGORY passages: exact metadata filter (category = $1). The rules for
 *     the asked category are always included — never left to similarity luck.
 *  2. GENERAL passages (rules for all orders), ranked by relevance to the
 *     customer's question:
 *       - vector mode:  pgvector cosine distance on Gemini embeddings
 *       - keyword mode: PostgreSQL full-text search (ts_rank), used when no
 *         API key is configured or the embedding call fails.
 */
const COLUMNS = `id, section_title AS "section", COALESCE(category, 'general') AS category, content AS text`;

async function categoryPassages(category) {
  if (!category || category === 'general') return [];
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM policy_chunks WHERE category = $1 ORDER BY chunk_index`,
    [category]
  );
  return rows;
}

async function vectorSearch(query, limit) {
  const [vector] = await embeddings.embedTexts([query], { taskType: 'RETRIEVAL_QUERY' });
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}, 1 - (embedding <=> $1::vector) AS score
     FROM policy_chunks
     WHERE category IS NULL AND embedding IS NOT NULL
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [embeddings.toSqlVector(vector), limit]
  );
  return rows;
}

async function keywordSearch(query, limit) {
  // plainto_tsquery ANDs the words; turning & into | ranks passages that match
  // ANY of them, so a long natural-language question still finds results.
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}, ts_rank(content_tsv, q) AS score
     FROM policy_chunks,
          LATERAL (SELECT NULLIF(replace(plainto_tsquery('english', $1)::text, '&', '|'), '')::tsquery AS q) query
     WHERE category IS NULL
     ORDER BY score DESC NULLS LAST, chunk_index
     LIMIT $2`,
    [query, limit]
  );
  return rows;
}

async function hasEmbeddings() {
  const { rows } = await pool.query('SELECT EXISTS (SELECT 1 FROM policy_chunks WHERE embedding IS NOT NULL) AS "has"');
  return rows[0].has;
}

/**
 * @param {object} opts
 * @param {string} opts.category   policy category or 'general'
 * @param {string} [opts.question] the customer's question (improves ranking)
 * @param {number} [opts.generalLimit]
 * @returns {Promise<{ mode: 'vector'|'keyword', passages: Array<{section, category, text, score?}> }>}
 */
async function retrievePolicyPassages({ category, question, generalLimit = 3 }) {
  const query = question && question.trim() ? question.trim() : `return refund eligibility ${category}`;
  const limit = category === 'general' ? generalLimit + 2 : generalLimit;

  let mode = 'keyword';
  let general = null;
  if (embeddings.isEnabled() && (await hasEmbeddings())) {
    try {
      general = await vectorSearch(query, limit);
      mode = 'vector';
    } catch (err) {
      logger.warn({ err: { message: err.message } }, 'Vector search failed; falling back to keyword search');
    }
  }
  if (!general) general = await keywordSearch(query, limit);

  const specific = await categoryPassages(category);
  const passages = [...specific, ...general].map(({ section, category: c, text, score }) => ({
    section,
    category: c,
    text,
    ...(score !== undefined ? { score: Number(Number(score).toFixed(4)) } : {}),
  }));
  return { mode, passages };
}

module.exports = { retrievePolicyPassages };
