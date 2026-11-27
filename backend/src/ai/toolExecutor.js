const { z } = require('zod');
const AppError = require('../utils/AppError');
const logger = require('../config/logger');
const { parseOrderRef } = require('../utils/orderRef');
const { rupeesToPaise, formatINR } = require('../utils/money');
const { withTransaction } = require('../db/transaction');
const orderService = require('../services/order.service');
const refundService = require('../services/refund.service');
const chatActionService = require('../services/chatAction.service');
const escalationService = require('../services/escalation.service');
const policyService = require('../services/policy.service');
const { TOOL_NAMES, POLICY_CATEGORIES, PRIORITIES } = require('./toolDeclarations');

/**
 * =============================================================================
 *  TOOL EXECUTOR — the trust boundary between the LLM and the backend.
 * =============================================================================
 *  The model only PROPOSES a call (name + args). Here we:
 *   1. allow only known tool names;
 *   2. validate args with Zod (unknown args such as customer_id are DROPPED);
 *   3. take identity (customerId) and ticket from the authenticated request
 *      context — never from the model;
 *   4. only act on order numbers the customer actually mentioned;
 *   5. call the SAME services the REST API uses (same rules, same audit);
 *   6. return { ok, data } or { ok: false, error } — never throw to the model.
 * =============================================================================
 */

const orderIdArg = z.string().trim().min(1, 'order_id is required').max(64);

const ARG_SCHEMAS = {
  get_order_details: z.object({ order_id: orderIdArg }),
  search_return_policy: z.object({
    category: z.string().trim().toLowerCase().pipe(z.enum(POLICY_CATEGORIES)),
    question: z.string().trim().max(500).optional(),
  }),
  process_refund: z.object({
    order_id: orderIdArg,
    amount: z.coerce.number().positive('amount must be greater than zero').max(10_000_000),
    reason: z.string().trim().min(3).max(1000),
  }),
  escalate_to_human: z.object({
    ticket_id: z.string().trim().max(64).optional(),
    summary: z.string().trim().min(5).max(2000),
    priority: z.string().trim().toLowerCase().pipe(z.enum(PRIORITIES)).catch('medium'),
  }),
};

const fail = (code, message) => ({ ok: false, error: { code, message } });
const isoDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** The model may only use an order number the customer mentioned (or the ticket's linked order). */
function checkOrderReferenced(orderIdInput, ctx) {
  const ref = parseOrderRef(orderIdInput);
  if (!ref) return fail('INVALID_ORDER_ID', 'That is not a valid order number. Ask the customer for their order number (e.g. ORD-10001).');

  const allowed =
    (ref.type === 'number' && (ctx.referencedOrderNumbers.has(ref.value) || ref.value === ctx.ticket.orderNumber)) ||
    (ref.type === 'id' && ref.value === ctx.ticket.orderId);
  if (!allowed) {
    return fail('ORDER_ID_NOT_PROVIDED', 'The customer has not provided this order number in the conversation. Ask the customer for their order number; do not guess.');
  }
  return null;
}

function toolErrorFromException(err, toolName) {
  if (err instanceof AppError) {
    return { ok: false, error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } };
  }
  logger.error({ err, tool: toolName }, 'AI tool execution failed');
  return fail('INTERNAL_ERROR', 'The system could not complete this action right now. Do not assume it succeeded.');
}

// ------------------------------- Tool handlers -------------------------------

async function getOrderDetails({ order_id: orderId }, ctx) {
  const notReferenced = checkOrderReferenced(orderId, ctx);
  if (notReferenced) return notReferenced;

  const order = await orderService.getCustomerOrder(ctx.customerId, orderId);
  return {
    ok: true,
    data: {
      orderNumber: order.orderNumber,
      status: order.status,
      orderedOn: isoDate(order.orderedAt),
      deliveredOn: isoDate(order.deliveredAt),
      total: formatINR(order.totalAmountPaise),
      items: order.items.map((i) => ({
        product: i.productName,
        category: i.category,
        quantity: i.quantity,
        price: formatINR(i.lineTotalPaise),
        returnable: i.returnPolicy.isReturnable,
        returnWindowDays: i.returnPolicy.returnWindowDays,
        returnDeadline: isoDate(i.returnDeadline),
        withinReturnWindow: i.isWithinReturnWindow,
      })),
      refund: {
        eligible: order.refundSummary.eligible,
        reason: order.refundSummary.reason,
        refundableAmount: formatINR(order.refundSummary.refundablePaise),
        refundableAmountRupees: order.refundSummary.refundablePaise / 100,
        alreadyRefunded: formatINR(order.refundSummary.refundedPaise),
        pendingRefund: formatINR(order.refundSummary.pendingRefundPaise),
      },
      previousRefunds: order.refunds.map((r) => ({ amount: formatINR(r.amountPaise), status: r.status })),
    },
  };
}

async function searchReturnPolicy({ category, question }) {
  return { ok: true, data: await policyService.searchPolicy(category, question) };
}

async function processRefund({ order_id: orderId, amount, reason }, ctx) {
  const notReferenced = checkOrderReferenced(orderId, ctx);
  if (notReferenced) return notReferenced;

  const amountPaise = rupeesToPaise(amount);

  // 1. Dry run: ownership, delivery, window, balance — nothing is written.
  //    Ineligible requests fail here with the policy reason (and are audited).
  const preview = await refundService.previewRefund(
    { customerId: ctx.customerId, orderRef: orderId, amountPaise, source: 'ai_agent' },
    ctx.requestContext
  );

  // 2. The CUSTOMER must confirm with a button. The model cannot confirm;
  //    on confirm the real RefundService re-checks every rule.
  const action = await chatActionService.proposeRefund(
    { customerId: ctx.customerId, ticketId: ctx.ticket.id, preview, reason },
    ctx.requestContext
  );

  return {
    ok: true,
    data: {
      status: 'awaiting_customer_confirmation',
      actionId: action.id,
      orderNumber: preview.orderNumber,
      amount: formatINR(amountPaise),
      amountPaise,
      needsHumanApproval: preview.needsHumanApproval,
      meaning:
        'NOT submitted yet. The customer must press the Confirm button shown under your reply. ' +
        (preview.needsHumanApproval
          ? 'After confirmation it goes to a human specialist for approval (above the auto-approval limit).'
          : 'After confirmation it is processed immediately.') +
        ' Never say the refund is processed or approved.',
    },
  };
}

async function escalateToHuman({ ticket_id: ticketIdArg, summary, priority }, ctx) {
  // The model's ticket_id is informational only: we ALWAYS escalate the
  // ticket this conversation belongs to.
  if (ticketIdArg && ![ctx.ticket.id, ctx.ticket.ticketNumber].includes(ticketIdArg)) {
    logger.warn({ ticketId: ctx.ticket.id }, 'AI supplied a different ticket_id; using the current ticket');
  }

  const { escalation, created } = await withTransaction((client) =>
    escalationService.createEscalation(
      { ticketId: ctx.ticket.id, summary: `AI summary: ${summary}`, reason: 'ai_unable_to_resolve', priority, createdByType: 'ai' },
      ctx.requestContext,
      client
    )
  );
  return { ok: true, data: { escalationId: escalation.id, ticketNumber: ctx.ticket.ticketNumber, alreadyEscalated: !created, ticketStatus: 'escalated' } };
}

const HANDLERS = {
  get_order_details: getOrderDetails,
  search_return_policy: searchReturnPolicy,
  process_refund: processRefund,
  escalate_to_human: escalateToHuman,
};

/**
 * @param {string} name   tool name proposed by the model
 * @param {object} rawArgs arguments proposed by the model (untrusted)
 * @param {object} ctx    { customerId, ticket: {id, ticketNumber, orderId, orderNumber},
 *                          referencedOrderNumbers: Set<string>, requestContext }
 */
async function executeTool(name, rawArgs, ctx) {
  if (!TOOL_NAMES.includes(name)) return fail('UNKNOWN_TOOL', `Tool "${name}" does not exist.`);

  const parsed = ARG_SCHEMAS[name].safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ');
    return fail('INVALID_ARGUMENTS', `Invalid arguments for ${name}: ${issues}`);
  }

  try {
    return await HANDLERS[name](parsed.data, ctx);
  } catch (err) {
    return toolErrorFromException(err, name);
  }
}

module.exports = { executeTool, ARG_SCHEMAS };
