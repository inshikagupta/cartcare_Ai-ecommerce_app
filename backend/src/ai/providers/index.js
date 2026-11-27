const config = require('../../config/env');
const logger = require('../../config/logger');
const { GeminiProvider } = require('./geminiProvider');
const { MockProvider } = require('./mockProvider');

/**
 * Chooses the LLM provider from LLM_PROVIDER. Both implement:
 *   generate({ systemInstruction, contents, tools })
 *     → { text, functionCalls: [{id, name, args}], modelContent }
 */
function createLlmProvider() {
  if (config.ai.provider === 'gemini') {
    logger.info({ model: config.ai.geminiModel }, 'AI provider: Google Gemini');
    return new GeminiProvider({
      apiKey: config.ai.geminiApiKey,
      model: config.ai.geminiModel,
      timeoutMs: config.ai.geminiTimeoutMs,
    });
  }
  if (config.ai.mockMode === 'unavailable') {
    logger.warn('AI provider: mock in UNAVAILABLE mode — every AI call fails (outage simulation)');
    return new UnavailableProvider();
  }
  logger.info('AI provider: mock (no API key required)');
  return new MockProvider();
}

/** Simulates an LLM outage (MOCK_LLM_MODE=unavailable) — same failure path as a real Gemini error. */
class UnavailableProvider {
  constructor() {
    this.name = 'mock-unavailable';
  }

  async generate() {
    throw Object.assign(new Error('Simulated AI outage (MOCK_LLM_MODE=unavailable)'), { status: 503 });
  }
}

module.exports = { createLlmProvider };
