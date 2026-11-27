const AppError = require('../utils/AppError');
const { formatINR } = require('../utils/money');
const { withTransaction } = require('../db/transaction');
const chatActionRepository = require('../repositories/chatAction.repository');
const ticketRepository = require('../repositories/ticket.repository');
const messageService = require('./message.service');
const refundService = require('./refund.service');
const auditService = require('./audit.service');

/**
 * Customer-confirmed AI actions.
 *
 *   AI calls process_refund ─► previewRefund (all checks, nothing written)
 *                           └► proposeRefund: stores a PENDING action
 *   UI shows "Refund ₹X for ORD-…?  [Confirm] [Cancel]"
 *   Customer presses Confirm ─► confirm(): marks it confirmed (single use,
 *     row-locked) and calls RefundService.requestRefund — which re-checks
 *     EVERY rule at that moment. The AI itself can never confirm.
 */

const actionNotFound = () => AppError.notFound('This action was not found', 'ACTION_NOT_FOUND');

/** Customer-safe view of an action (used to render confirm/cancel cards). */
function toView(a) {
  return {
    id: a.id,
    type: a.type,
    status: a.status,
    orderNumber: a.payload.orderNumber,
    amountPaise: a.payload.amountPaise,
    needsHumanApproval: a.payload.needsHumanApproval,
    expiresAt: a.expiresAt,
    result: a.result ? { refundStatus: a.result.refundStatus || null, error: a.result.error || null } : null,
  };
}

async function proposeRefund({ customerId, ticketId, preview, reason }, context = {}) {
  return withTransaction(async (client) => {
    const action = await chatActionRepository.createReplacingPending(
      {
        ticketId,
        customerId,
        type: 'refund_confirmation',
        payload: {
          orderNumber: preview.orderNumber,
          amountPaise: preview.amountPaise,
          reason,
          needsHumanApproval: preview.needsHumanApproval,
        },
      },
      client
    );
    await auditService.record(
      { actorId: customerId, actorType: 'ai', action: 'refund.proposed', entityType: 'ticket', entityId: ticketId,
        metadata: { actionId: action.id, orderNumber: preview.orderNumber, amountPaise: preview.amountPaise } },
      context,
      client
    );
    return toView(action);
  });
}

async function lockOwnedPending(customerId, ticketId, actionId, client) {
  const action = await chatActionRepository.findByIdForUpdate(actionId, client);
  if (!action || action.customerId !== customerId || action.ticketId !== ticketId) throw actionNotFound();
  if (action.status === 'pending' && new Date(action.expiresAt) < new Date()) {
    await chatActionRepository.decide(action.id, { status: 'expired' }, client);
    throw new AppError(410, 'ACTION_EXPIRED', 'This confirmation has expired. Please ask CartCare again.');
  }
  if (action.status !== 'pending') {
    throw AppError.conflict(`This request was already ${action.status}.`, 'ACTION_NOT_PENDING');
  }
  return action;
}

/** Customer pressed Confirm. Returns the (possibly failed) refund outcome. */
async function confirm(customerId, ticketId, actionId, context = {}) {
  const ticket = await ticketRepository.findByIdForCustomer(ticketId, customerId);
  if (!ticket) throw AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');

  // Mark as confirmed first (single use even under double clicks).
  const action = await withTransaction(async (client) => {
    const pending = await lockOwnedPending(customerId, ticketId, actionId, client);
    return chatActionRepository.decide(pending.id, { status: 'confirmed' }, client);
  });

  const { orderNumber, amountPaise, reason } = action.payload;
  try {
    // The real request: every rule re-checked now; idempotent per action.
    const { refund } = await refundService.requestRefund(
      { customerId, orderRef: orderNumber, amountPaise, reason, ticketId, source: 'ai_agent', idempotencyKey: `chat-action-${action.id}` },
      context
    );
    await chatActionRepository.setResult(action.id, { refundId: refund.id, refundStatus: refund.status });
    return { refundStatus: refund.status, refundId: refund.id };
  } catch (err) {
    const error = { code: err.code || 'INTERNAL_ERROR', message: err instanceof AppError ? err.message : 'The refund could not be completed.' };
    await chatActionRepository.setResult(action.id, { error });
    // Record the outcome in the conversation (requestRefund already wrote
    // its own messages for payment failures; this covers rule denials).
    if (err.code !== 'REFUND_PROCESSING_FAILED') {
      await messageService.addMessage({
        ticketId, senderType: 'system',
        content: `Refund of ${formatINR(amountPaise)} for ${orderNumber} was not submitted: ${error.message}`,
        metadata: { refundStatus: 'denied' },
      });
    }
    return { refundStatus: null, error };
  }
}

async function cancel(customerId, ticketId, actionId, context = {}) {
  const ticket = await ticketRepository.findByIdForCustomer(ticketId, customerId);
  if (!ticket) throw AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');

  await withTransaction(async (client) => {
    const pending = await lockOwnedPending(customerId, ticketId, actionId, client);
    await chatActionRepository.decide(pending.id, { status: 'cancelled' }, client);
    await messageService.addMessage(
      { ticketId, senderType: 'system', content: `Refund request for ${pending.payload.orderNumber} cancelled. Nothing was changed.` },
      client
    );
    await auditService.record(
      { actorId: customerId, actorType: 'user', action: 'refund.proposal_cancelled', entityType: 'ticket', entityId: ticketId,
        metadata: { actionId: pending.id } },
      context,
      client
    );
  });
}

async function listForTicket(ticketId) {
  return (await chatActionRepository.listByTicket(ticketId)).map(toView);
}

module.exports = { proposeRefund, confirm, cancel, listForTicket, toView };
