/**
 * MockProvider — a deterministic, rule-based stand-in for Gemini.
 *
 * Lets reviewers run the full AI workflow without an API key (the assignment
 * requires a locally runnable/mocked setup). It speaks the SAME protocol as
 * GeminiProvider: it reads Gemini-style `contents`, emits functionCalls, and
 * reads functionResponses — so the agent loop, tool executor and all backend
 * guardrails are exercised exactly as with the real model.
 *
 * Deliberately NAIVE about security: if a customer says "refund ₹50,000 on
 * ORD-10009", it will try. That demonstrates that the BACKEND, not the model,
 * enforces ownership, eligibility and limits.
 */

const ORDER_RE = /\bORD[-\s]?(\d{4,10})\b/gi;
const AMOUNT_RE = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:rupees|rs\b)/i;

const CATEGORY_WORDS = {
  electronics: /\b(electronics?|phone|mobile|laptop|speaker|headphones?|tablet|charger|watch)\b/i,
  apparel: /\b(apparel|clothes|clothing|shirt|kurta|jacket|shoes?|dress|jeans)\b/i,
  home: /\b(home|kitchen|furniture|appliance|fryer|dinner set)\b/i,
  books: /\b(books?)\b/i,
  beauty: /\b(beauty|cosmetics?|serum|cream|makeup)\b/i,
  groceries: /\b(groceries|grocery|food|fruits?)\b/i,
};

const INTENTS = [
  ['confirm', /^\s*(yes|yeah|yep|ok(ay)?|confirm|haan|ha|ji)\b[\s.!]*$/i],
  ['human',/\b(human|real person|agent|representative|speak to|talk to|escalate|manager|supervisor)\b/i],
  ['policy', /\b(policy|policies|return window|how many days|returnable)\b/i],
  ['refund', /\b(refund|money back|return|reimburse|cancel and refund)\b/i],
  ['status', /\b(where|status|track|tracking|deliver(ed|y)?|shipped|arrive|when will)\b/i],
];

const sentence = (msg) => (/[.!?]$/.test(msg) ? msg : `${msg}.`);
const textOf = (content) => (content.parts || []).filter((p) => typeof p.text === 'string').map((p) => p.text).join('\n');

function lastOrderNumber(texts) {
  let found = null;
  for (const text of texts) {
    ORDER_RE.lastIndex = 0;
    let m;
    while ((m = ORDER_RE.exec(text)) !== null) found = `ORD-${m[1]}`;
  }
  return found;
}

function parseAmount(text) {
  const m = text.match(AMOUNT_RE);
  if (!m) return null;
  const value = Number((m[1] || m[2]).replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}

class MockProvider {
  constructor() {
    this.name = 'mock';
    this.callCounter = 0;
  }

  async generate({ systemInstruction, contents }) {
    // Current customer turn = last user content containing text.
    let turnIndex = -1;
    for (let i = contents.length - 1; i >= 0; i -= 1) {
      if (contents[i].role === 'user' && textOf(contents[i])) {
        turnIndex = i;
        break;
      }
    }
    const currentText = turnIndex >= 0 ? textOf(contents[turnIndex]) : '';
    const userTexts = contents.filter((c) => c.role === 'user').map(textOf);

    // Tool results already received in this turn.
    const results = {};
    for (const content of contents.slice(turnIndex + 1)) {
      for (const part of content.parts || []) {
        if (part.functionResponse) results[part.functionResponse.name] = part.functionResponse.response;
      }
    }

    const ticketNumber = (systemInstruction.match(/Current ticket: (TKT-\d+)/) || [])[1];
    const linkedOrder = (systemInstruction.match(/Order linked to this ticket: (ORD-\d+)/) || [])[1];
    const orderNumber = lastOrderNumber([currentText]) || lastOrderNumber(userTexts) || linkedOrder || null;
    // Multi-turn: "It's ORD-10001" after "I want a refund" continues the
    // earlier request, so fall back to the most recent earlier intent.
    const detect = (text) => (INTENTS.find(([, re]) => re.test(text)) || ['general'])[0];
    let intent = detect(currentText);
    if (intent === 'general') {
      const earlier = userTexts.slice(0, -1).reverse().map(detect).find((i) => i !== 'general' && i !== 'confirm');
      if (earlier) intent = earlier;
    }

    switch (intent) {
      case 'confirm':
        return this.say('To submit the refund, please press the **Confirm** button on the refund card above. Nothing is refunded until you do.');
      case 'human':
        return this.handleHuman(results, currentText, ticketNumber, orderNumber);
      case 'refund':
        return this.handleRefund(results, currentText, orderNumber);
      case 'policy':
        return this.handlePolicy(results, currentText);
      case 'status':
        return this.handleStatus(results, orderNumber);
      default:
        return this.say(
          "Hello! I'm CartCare. I can check your order status, explain our return policy, process eligible refunds, or connect you with a support specialist. Please share your order number (e.g. ORD-10001) so I can help."
        );
    }
  }

  // ----- intents -----

  handleHuman(results, text, ticketNumber, orderNumber) {
    const r = results.escalate_to_human;
    if (!r) {
      const summary = `Customer asked to speak to a human${orderNumber ? ` about ${orderNumber}` : ''}. Message: "${text.slice(0, 300)}"`;
      return this.call('escalate_to_human', { ticket_id: ticketNumber, summary, priority: 'medium' });
    }
    if (!r.ok) return this.say(`I'm sorry, I couldn't transfer you right now (${r.error.message}). Please try again shortly.`);
    return this.say('I have passed your ticket to a support specialist. They will reply here as soon as possible.');
  }

  handleRefund(results, text, orderNumber) {
    if (!orderNumber) {
      return this.say('I can help with a refund. Could you please share your order number? It looks like ORD-10001 and is shown on your Orders page.');
    }

    const order = results.get_order_details;
    if (!order) return this.call('get_order_details', { order_id: orderNumber });
    if (!order.ok) return this.say(`I couldn't look up ${orderNumber}: ${sentence(order.error.message)} Please check the order number.`);

    const { refund } = order.data;
    if (!refund.eligible) {
      const policy = results.search_return_policy;
      if (!policy) return this.call('search_return_policy', { category: order.data.items[0]?.category || 'general' });
      const rule = policy.ok && policy.data.rules?.[0] ? ` Our policy: ${policy.data.rules[0].rule}` : '';
      return this.say(`I'm sorry, ${orderNumber} is not eligible for a refund. ${refund.reason}${rule} If you think this is a mistake, I can connect you with a support specialist.`);
    }

    const refundResult = results.process_refund;
    if (!refundResult) {
      const amount = parseAmount(text) ?? refund.refundableAmountRupees;
      return this.call('process_refund', { order_id: orderNumber, amount, reason: text.slice(0, 300) });
    }
    if (!refundResult.ok) {
      return this.say(`I wasn't able to process the refund for ${orderNumber}: ${sentence(refundResult.error.message)} Would you like me to connect you with a support specialist?`);
    }
    const d = refundResult.data;
    if (d.status === 'awaiting_customer_confirmation') {
      return this.say(
        d.needsHumanApproval
          ? `${d.orderNumber} is eligible. I can request a refund of **${d.amount}**. Because it is above our automatic approval limit, a support specialist will review it after you press **Confirm** below.`
          : `Good news — ${d.orderNumber} is eligible. I can refund **${d.amount}** to your original payment method. Please press **Confirm** below to submit it.`
      );
    }
    return this.say(`Your refund request for ${d.orderNumber} is currently "${d.status}".`);
  }

  handlePolicy(results, text) {
    const policy = results.search_return_policy;
    if (!policy) {
      const category = Object.keys(CATEGORY_WORDS).find((c) => CATEGORY_WORDS[c].test(text)) || 'general';
      return this.call('search_return_policy', { category, question: text.slice(0, 300) });
    }
    if (!policy.ok || !policy.data.found) return this.say("I couldn't find that policy. Could you tell me which product category you're asking about?");
    const lines = policy.data.rules.map((r) => `${r.name}: ${r.rule}`);
    return this.say(`Here is our return policy:\n${lines.join('\n')}\nRefunds above ${policy.data.autoApprovalLimit} are reviewed by a support specialist.`);
  }

  handleStatus(results, orderNumber) {
    if (!orderNumber) return this.say('Sure — which order would you like me to check? Please share the order number (e.g. ORD-10001).');
    const order = results.get_order_details;
    if (!order) return this.call('get_order_details', { order_id: orderNumber });
    if (!order.ok) return this.say(`I couldn't look up ${orderNumber}: ${sentence(order.error.message)}`);
    const d = order.data;
    const when = d.deliveredOn ? ` It was delivered on ${d.deliveredOn}.` : '';
    return this.say(`${d.orderNumber} is currently "${d.status}".${when} Items: ${d.items.map((i) => i.product).join(', ')}.`);
  }

  // ----- protocol helpers -----

  call(name, args) {
    this.callCounter += 1;
    const functionCall = { id: `mock-call-${this.callCounter}`, name, args };
    return { text: null, functionCalls: [functionCall], modelContent: { role: 'model', parts: [{ functionCall }] } };
  }

  say(text) {
    return { text, functionCalls: [], modelContent: { role: 'model', parts: [{ text }] } };
  }
}

module.exports = { MockProvider };
