/**
 * A fake LLM whose outputs are scripted per test. Lets tests simulate ANY
 * model behaviour — including a compromised model that follows a prompt
 * injection — and prove the backend still enforces the rules.
 *
 *   provider.script(call('get_order_details', { order_id: 'ORD-1' }), say('Done'))
 */
class ScriptedProvider {
  constructor() {
    this.name = 'scripted';
    this.steps = [];
    this.requests = [];
    this.counter = 0;
  }

  script(...steps) {
    this.steps = steps;
    this.requests = [];
  }

  async generate(request) {
    this.requests.push(JSON.parse(JSON.stringify(request)));
    const step = this.steps.shift();
    if (!step) throw new Error('ScriptedProvider: no scripted response left');
    if (step instanceof Error) throw step;

    if (step.calls) {
      const functionCalls = step.calls.map(({ name, args }) => ({ id: `call-${(this.counter += 1)}`, name, args }));
      return { text: null, functionCalls, modelContent: { role: 'model', parts: functionCalls.map((fc) => ({ functionCall: fc })) } };
    }
    return { text: step.text, functionCalls: [], modelContent: { role: 'model', parts: [{ text: step.text }] } };
  }

  /** Function responses the backend sent back in a given request. */
  functionResponses(requestIndex) {
    return this.requests[requestIndex].contents
      .flatMap((c) => c.parts || [])
      .filter((p) => p.functionResponse)
      .map((p) => p.functionResponse);
  }
}

const call = (name, args) => ({ calls: [{ name, args }] });
const calls = (...list) => ({ calls: list.map(([name, args]) => ({ name, args })) });
const say = (text) => ({ text });

module.exports = { ScriptedProvider, call, calls, say };
