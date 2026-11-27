const { ApiError } = require('@google/genai');
const { GeminiProvider } = require('../../src/ai/providers/geminiProvider');
const { TOOL_DECLARATIONS } = require('../../src/ai/toolDeclarations');

/** Provider whose SDK client is replaced by a jest mock (no network). */
function makeProvider(generateContent) {
  const provider = new GeminiProvider({ apiKey: 'test-key-not-real-0000000000', model: 'gemini-test', timeoutMs: 5000 });
  provider.client = { models: { generateContent } };
  return provider;
}

const contents = [{ role: 'user', parts: [{ text: 'hi' }] }];

it('sends system instruction + tools, and DISABLES automatic function calling', async () => {
  const generateContent = jest.fn().mockResolvedValue({ text: 'Hello!', functionCalls: undefined, candidates: [{ content: { role: 'model', parts: [{ text: 'Hello!' }] } }] });
  const result = await makeProvider(generateContent).generate({ systemInstruction: 'SYS', contents, tools: TOOL_DECLARATIONS });

  const request = generateContent.mock.calls[0][0];
  expect(request).toMatchObject({ model: 'gemini-test', contents });
  expect(request.config).toMatchObject({
    systemInstruction: 'SYS',
    tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
    toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
    automaticFunctionCalling: { disable: true },
  });
  expect(result).toMatchObject({ text: 'Hello!', functionCalls: [] });
});

it('maps function calls and returns the model content unchanged (thought signatures preserved)', async () => {
  const modelContent = { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'get_order_details', args: { order_id: 'ORD-1' } }, thoughtSignature: 'sig' }] };
  const generateContent = jest.fn().mockResolvedValue({
    functionCalls: [{ id: 'c1', name: 'get_order_details', args: { order_id: 'ORD-1' } }],
    candidates: [{ content: modelContent }],
  });
  const result = await makeProvider(generateContent).generate({ systemInstruction: 'S', contents, tools: [] });

  expect(result.text).toBeNull();
  expect(result.functionCalls).toEqual([{ id: 'c1', name: 'get_order_details', args: { order_id: 'ORD-1' } }]);
  expect(result.modelContent).toBe(modelContent);
});

it('retries once on 503, then succeeds', async () => {
  const transient = Object.assign(Object.create(ApiError.prototype), { status: 503, message: 'overloaded' });
  const generateContent = jest.fn()
    .mockRejectedValueOnce(transient)
    .mockResolvedValueOnce({ text: 'ok', candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] });

  const result = await makeProvider(generateContent).generate({ systemInstruction: 'S', contents, tools: [] });
  expect(generateContent).toHaveBeenCalledTimes(2);
  expect(result.text).toBe('ok');
});

it('does not retry on 400 and rethrows', async () => {
  const bad = Object.assign(Object.create(ApiError.prototype), { status: 400, message: 'bad request' });
  const generateContent = jest.fn().mockRejectedValue(bad);
  await expect(makeProvider(generateContent).generate({ systemInstruction: 'S', contents, tools: [] })).rejects.toBe(bad);
  expect(generateContent).toHaveBeenCalledTimes(1);
});
