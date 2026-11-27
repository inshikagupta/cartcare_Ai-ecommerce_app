const { GoogleGenAI, FunctionCallingConfigMode, ApiError } = require('@google/genai');
const logger = require('../../config/logger');

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Google Gemini via the official @google/genai SDK.
 * - automaticFunctionCalling is DISABLED: the SDK must never execute tools
 *   itself; every call comes back to our agent loop and toolExecutor.
 * - The API key lives only in this server process (never sent to browsers,
 *   never logged).
 */
class GeminiProvider {
  constructor({ apiKey, model, timeoutMs }) {
    this.name = 'gemini';
    this.model = model;
    // Function calling is only available on the v1beta API (the SDK's default
    // is v1, which rejects requests that include tools).
    this.client = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs, apiVersion: 'v1beta' } });
  }

  async generate({ systemInstruction, contents, tools }) {
    const request = {
      model: this.model,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: tools }],
        toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
        automaticFunctionCalling: { disable: true },
        temperature: 0.2,
      },
    };

    const response = await this.callWithRetry(request);
    const candidate = response.candidates?.[0];
    const functionCalls = (response.functionCalls || []).map((c) => ({ id: c.id, name: c.name, args: c.args || {} }));

    return {
      text: functionCalls.length ? null : (response.text || '').trim(),
      functionCalls,
      // The model's own content is sent back unchanged (it may carry thought
      // signatures that Gemini needs to continue a function-calling turn).
      modelContent: candidate?.content || { role: 'model', parts: functionCalls.map((fc) => ({ functionCall: fc })) },
      finishReason: candidate?.finishReason,
    };
  }

  /** One retry with backoff for rate limits / transient server errors. */
  async callWithRetry(request, attempt = 1) {
    try {
      return await this.client.models.generateContent(request);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : undefined;
      if (attempt < 2 && RETRYABLE_STATUS.has(status)) {
        logger.warn({ status, attempt }, 'Gemini call failed; retrying');
        await sleep(1000 * attempt);
        return this.callWithRetry(request, attempt + 1);
      }
      // Log status/message only — the request (customer data) is not logged.
      logger.error({ status, message: err.message }, 'Gemini call failed');
      throw err;
    }
  }
}

module.exports = { GeminiProvider };
