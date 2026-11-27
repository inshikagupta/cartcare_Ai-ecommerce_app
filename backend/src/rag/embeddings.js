const { GoogleGenAI } = require('@google/genai');
const config = require('../config/env');

/**
 * Gemini text embeddings for semantic retrieval.
 * 768 dimensions (matches the VECTOR(768) column). Gemini recommends
 * normalising vectors when requesting fewer than the default dimensions.
 */
const DIMENSIONS = 768;
const BATCH_SIZE = 50;

let client = null;
const getClient = () => {
  if (!client) client = new GoogleGenAI({ apiKey: config.ai.geminiApiKey, httpOptions: { timeout: config.ai.geminiTimeoutMs, apiVersion: 'v1beta' } });
  return client;
};

/** True when a real Gemini key is configured and RAG_EMBEDDINGS != off. */
function isEnabled() {
  return config.ai.embeddingsEnabled;
}

function normalize(vector) {
  const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
  return norm === 0 ? vector : vector.map((x) => x / norm);
}

/**
 * @param {string[]} texts
 * @param {{ taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' }} options
 * @returns {Promise<number[][]>}
 */
async function embedTexts(texts, { taskType }) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const response = await getClient().models.embedContent({
      model: config.ai.embeddingModel,
      contents: batch,
      config: { taskType, outputDimensionality: DIMENSIONS },
    });
    const embeddings = response.embeddings || [];
    if (embeddings.length !== batch.length) throw new Error('Embedding count does not match input count');
    for (const e of embeddings) {
      if (!Array.isArray(e.values) || e.values.length !== DIMENSIONS) throw new Error(`Expected ${DIMENSIONS}-dimension embeddings`);
      vectors.push(normalize(e.values));
    }
  }
  return vectors;
}

/** pgvector literal: '[0.1,0.2,...]' — always passed as a $param, never concatenated. */
const toSqlVector = (vector) => `[${vector.join(',')}]`;

module.exports = { isEnabled, embedTexts, toSqlVector, DIMENSIONS };
