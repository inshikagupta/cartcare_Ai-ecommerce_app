const { Type } = require('@google/genai');

/**
 * Function declarations sent to Gemini. These only DESCRIBE the tools; the
 * model can request a call, but execution happens in toolExecutor.js, which
 * validates every argument and injects the authenticated identity.
 *
 * Note what is deliberately NOT a parameter: customer_id / user_id. The model
 * can never choose whose data it is acting on.
 */
const POLICY_CATEGORIES = ['electronics', 'apparel', 'home', 'books', 'beauty', 'groceries', 'general'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

const TOOL_DECLARATIONS = [
  {
    name: 'get_order_details',
    description:
      "Get status, delivery date, items (category, price), return deadlines and refund eligibility for one of the signed-in customer's orders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        order_id: { type: Type.STRING, description: 'Order number given by the customer, e.g. ORD-10001.' },
      },
      required: ['order_id'],
    },
  },
  {
    name: 'search_return_policy',
    description: "Look up the store's official return and refund policy for a product category. Use 'general' for rules that apply to all orders.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: { type: Type.STRING, enum: POLICY_CATEGORIES, description: 'Product category of the item.' },
        question: { type: Type.STRING, description: "Optional: the customer's question in their words, used to find the most relevant policy passages." },
      },
      required: ['category'],
    },
  },
  {
    name: 'process_refund',
    description:
      'Submit a refund request for an order. The backend verifies ownership, delivery, return window and refundable amount, and decides the outcome. Refunds above the auto-approval limit are sent for human approval.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        order_id: { type: Type.STRING, description: 'Order number given by the customer, e.g. ORD-10001.' },
        amount: { type: Type.NUMBER, description: 'Refund amount in Indian rupees, e.g. 1499 or 1499.50.' },
        reason: { type: Type.STRING, description: "Short reason for the refund in the customer's words." },
      },
      required: ['order_id', 'amount', 'reason'],
    },
  },
  {
    name: 'escalate_to_human',
    description: 'Hand this ticket to a human support specialist with a factual summary of the issue and what has been tried.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ticket_id: { type: Type.STRING, description: 'The current ticket number from the system context.' },
        summary: { type: Type.STRING, description: 'Factual summary: the problem, order number if any, what was checked, what the customer wants.' },
        priority: { type: Type.STRING, enum: PRIORITIES, description: 'urgent only for safety/security issues; high for upset customers or large amounts.' },
      },
      required: ['ticket_id', 'summary', 'priority'],
    },
  },
];

const TOOL_NAMES = TOOL_DECLARATIONS.map((t) => t.name);

module.exports = { TOOL_DECLARATIONS, TOOL_NAMES, POLICY_CATEGORIES, PRIORITIES };
