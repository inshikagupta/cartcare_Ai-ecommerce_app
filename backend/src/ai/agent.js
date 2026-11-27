const { TOOL_DECLARATIONS } = require('./toolDeclarations');
const { executeTool } = require('./toolExecutor');

const MAX_CALLS_PER_STEP = 5;

/**
 * The agent loop (one customer message):
 *
 *   contents ──► LLM ──► text?  ──────────────────────────► done
 *                  └──► function calls ──► executeTool() (backend, validated)
 *                                   └──► results appended ──► LLM again …
 *
 * Bounded by maxIterations so a confused or manipulated model cannot loop
 * forever or spam tools.
 *
 * @param {object}   opts
 * @param {object}   opts.provider          { generate({systemInstruction, contents, tools}) }
 * @param {string}   opts.systemInstruction
 * @param {object[]} opts.history           Gemini-style contents ending with the customer's turn
 * @param {object}   opts.toolContext       passed to executeTool (identity comes from here)
 * @param {number}   opts.maxIterations
 * @param {Function} [opts.onToolResult]    async ({name, args, result}) — persists a tool record
 * @param {Function} [opts.onToolStart]     (name) — live progress ("Checking your order…") for streaming
 * @returns {Promise<{ text: string|null, toolResults: object[], iterations: number, exhausted: boolean }>}
 */
async function runAgent({ provider, systemInstruction, history, toolContext, maxIterations, onToolResult, onToolStart }) {
  const contents = [...history];
  const toolResults = [];

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    const response = await provider.generate({ systemInstruction, contents, tools: TOOL_DECLARATIONS });

    if (!response.functionCalls || response.functionCalls.length === 0) {
      return { text: response.text || null, toolResults, iterations: iteration, exhausted: false };
    }

    contents.push(response.modelContent);
    const responseParts = [];

    for (const [index, call] of response.functionCalls.entries()) {
      if (onToolStart) onToolStart(call.name);
      const result =
        index < MAX_CALLS_PER_STEP
          ? await executeTool(call.name, call.args, toolContext)
          : { ok: false, error: { code: 'TOO_MANY_TOOL_CALLS', message: 'Too many tool calls in one step.' } };

      const record = { name: call.name, args: call.args, result };
      toolResults.push(record);
      if (onToolResult) await onToolResult(record);

      responseParts.push({
        functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: result },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return { text: null, toolResults, iterations: maxIterations, exhausted: true };
}

module.exports = { runAgent };
