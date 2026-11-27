const AppError = require('../utils/AppError');
const logger = require('../config/logger');
const { parseOrderRef } = require('../utils/orderRef');
const { REFUND_AUTO_APPROVAL_LIMIT_PAISE, formatINR } = require('../utils/money');
const { withTransaction } = require('../db/transaction');
const orderRepository = require('../repositories/order.repository');
const refundRepository = require('../repositories/refund.repository');
const ticketRepository = require('../repositories/ticket.repository');
const policyRepository = require('../repositories/policy.repository');
const noteRepository = require('../repositories/note.repository');
const escalationRepository = require('../repositories/escalation.repository');
const { evaluateRefundEligibility } = require('./refundEligibility');
const paymentSimulator = require('./paymentSimulator.service');
const escalationService = require('./escalation.service');
const messageService = require('./message.service');
const notificationService = require('./notification.service');
const auditService = require('./audit.service');
const orderService = require('./order.service');
const { toCustomerRefund } = require('./refundView');

/**
 * ============================================================================
 *  REFUND SERVICE — the single, final authority for refunds.
 * ============================================================================
 * The AI (Phase 8) and the customer refund form both call requestRefund().
 * Neither can approve or execute a refund by themselves:
 *
 *  TX 1 (order row locked FOR UPDATE — serializes all refund activity per order)
 *    1. order exists AND belongs to the authenticated customer      → else 404
 *    2. idempotency key already used? → return the SAME refund (no duplicate)
 *    3. order delivered, category returnable, inside return window,
 *       no refund already in progress                                → else 422
 *    4. amount ≤ refundable balance                                  → else 422
 *    5a. amount > ₹5,000 → refund 'pending_review' + escalation (NO payment)
 *    5b. amount ≤ ₹5,000 → refund 'approved'
 *  PAYMENT (outside any transaction — never hold DB locks on an external call)
 *  TX 2  'approved' → 'completed' (with gateway reference) or 'failed'
 *
 *  Database backstops: UNIQUE idempotency_key, and a partial unique index
 *  allowing only one open (pending_review/approved) refund per order.
 * ============================================================================
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const refundNotFound = () => AppError.notFound('Refund not found', 'REFUND_NOT_FOUND');
const toPagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const actorTypeFor = (source) => (source === 'ai_agent' ? 'ai' : 'user');

async function loadEligibility(order, { now, excludeRefundId } = {}, client) {
  // Sequential on purpose: a single transaction client must run one query at
  // a time (parallel queries on one client are deprecated in pg and unsafe).
  const items = await orderRepository.findItems(order.id, client);
  const refunds = await refundRepository.listByOrder(order.id, client);
  const policies = await policyRepository.findAllAsMap(client);
  return evaluateRefundEligibility({
    order,
    items,
    policies,
    refunds: excludeRefundId ? refunds.filter((r) => r.id !== excludeRefundId) : refunds,
    now,
  });
}

function buildEscalationSummary({ order, amountPaise, reason, eligibility, source, now }) {
  const daysSinceDelivery = Math.floor((now - new Date(order.deliveredAt)) / DAY_MS);
  const items = eligibility.items
    .filter((i) => i.isWithinReturnWindow)
    .map((i) => `${i.productName} (${i.categoryName}, ${formatINR(i.lineTotalPaise)})`)
    .join('; ');
  return [
    `Refund request of ${formatINR(amountPaise)} for ${order.orderNumber} via ${source === 'ai_agent' ? 'AI chat' : 'refund form'}.`,
    `Exceeds the ${formatINR(REFUND_AUTO_APPROVAL_LIMIT_PAISE)} automatic approval limit — human approval required.`,
    `Backend checks passed: order belongs to the customer, delivered ${daysSinceDelivery} day(s) ago, within the return window, refundable balance ${formatINR(eligibility.refundablePaise)}.`,
    `Eligible items: ${items}.`,
    `Customer's reason: "${reason}"`,
  ].join('\n');
}

/** Translates database backstop violations into clear business errors. */
function mapRefundInsertError(err) {
  if (err.code === '23505' && err.constraint === 'uq_refunds_one_open_per_order') {
    return AppError.conflict('A refund request for this order is already being processed.', 'REFUND_ALREADY_IN_PROGRESS');
  }
  if (err.code === '23505' && err.constraint === 'refunds_idempotency_key_key') {
    return AppError.unprocessable('This Idempotency-Key was already used for a different request.', 'IDEMPOTENCY_KEY_REUSED');
  }
  return err;
}

// =============================================================================
// Customer / AI: request a refund
// =============================================================================

/**
 * @param {object} input
 * @param {string} input.customerId     from req.user.id — NEVER from AI output or request body
 * @param {string} input.orderRef       ORD-10001 / UUID
 * @param {number} input.amountPaise    integer paise
 * @param {string} input.reason
 * @param {string|null} [input.ticketId]  ticket to attach to (AI chat ticket); a new one is created if absent
 * @param {'ai_agent'|'customer_form'} input.source
 * @param {string|null} [input.idempotencyKey]
 * @returns {Promise<{ refund: object, replayed: boolean }>}
 */
/**
 * DRY RUN of requestRefund: the same ownership + eligibility + amount checks,
 * but nothing is created. Used by the AI to propose a refund that the
 * CUSTOMER must then confirm (the real requestRefund re-checks everything).
 * Denials are audited exactly like real requests.
 *
 * @returns {Promise<{ orderId, orderNumber, amountPaise, refundablePaise, needsHumanApproval }>}
 */
async function previewRefund({ customerId, orderRef, amountPaise, source }, context = {}) {
  const ref = parseOrderRef(orderRef);
  if (!ref) throw AppError.badRequest('Invalid order reference. Use an order number like ORD-10001.');
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw AppError.badRequest('Refund amount must be a positive amount.');

  const order = await orderRepository.findByRefForCustomer(ref, customerId);
  if (!order) {
    await auditService.record(
      { actorId: customerId, actorType: actorTypeFor(source), action: 'refund.denied', entityType: 'order',
        metadata: { orderRef: ref.value, reasonCode: 'ORDER_NOT_FOUND', source, preview: true } },
      context
    );
    throw AppError.notFound('Order not found', 'ORDER_NOT_FOUND');
  }

  const eligibility = await loadEligibility(order, { now: new Date() });
  let denial = null;
  if (!eligibility.eligible) {
    denial = { code: eligibility.reasonCode, message: eligibility.reason };
  } else if (amountPaise > eligibility.refundablePaise) {
    denial = {
      code: 'AMOUNT_EXCEEDS_REFUNDABLE',
      message: `The requested amount exceeds the refundable balance of ${formatINR(eligibility.refundablePaise)} for this order.`,
      details: { refundablePaise: eligibility.refundablePaise },
    };
  }
  if (denial) {
    await auditService.record(
      { actorId: customerId, actorType: actorTypeFor(source), action: 'refund.denied', entityType: 'order', entityId: order.id,
        metadata: { orderNumber: order.orderNumber, amountPaise, reasonCode: denial.code, source, preview: true } },
      context
    );
    throw new AppError(422, denial.code, denial.message, denial.details);
  }

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    amountPaise,
    refundablePaise: eligibility.refundablePaise,
    needsHumanApproval: amountPaise > REFUND_AUTO_APPROVAL_LIMIT_PAISE,
  };
}

async function requestRefund({ customerId, orderRef, amountPaise, reason, ticketId = null, source, idempotencyKey = null }, context = {}) {
  const ref = parseOrderRef(orderRef);
  if (!ref) throw AppError.badRequest('Invalid order reference. Use an order number like ORD-10001.');
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw AppError.badRequest('Refund amount must be a positive amount.');

  // Keys are namespaced per user so two customers can never collide.
  const storedKey = idempotencyKey ? `${customerId}:${idempotencyKey}` : null;
  const now = new Date();

  let outcome;
  try {
    outcome = await withTransaction(async (client) => {
      // 1. Ownership + lock. Not found and not-yours are indistinguishable.
      const order = await orderRepository.findByRefForCustomerForUpdate(ref, customerId, client);
      if (!order) {
        await auditService.record(
          { actorId: customerId, actorType: actorTypeFor(source), action: 'refund.denied', entityType: 'order',
            metadata: { orderRef: ref.value, reasonCode: 'ORDER_NOT_FOUND', source } },
          context,
          client
        );
        return { type: 'denied', status: 404, code: 'ORDER_NOT_FOUND', message: 'Order not found' };
      }

      // 2. Idempotency (checked while holding the order lock → race-free).
      if (storedKey) {
        const existing = await refundRepository.findByIdempotencyKey(storedKey, client);
        if (existing) {
          if (existing.orderId !== order.id || existing.amountPaise !== amountPaise) {
            throw AppError.unprocessable('This Idempotency-Key was already used for a different request.', 'IDEMPOTENCY_KEY_REUSED');
          }
          return { type: 'replay', refundId: existing.id };
        }
      }

      // Optional ticket context (must be the customer's own, open, same order).
      let ticket = null;
      if (ticketId) {
        const owned = await ticketRepository.findByIdForCustomer(ticketId, customerId, client);
        if (!owned) throw AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');
        ticket = await ticketRepository.findByIdForUpdate(ticketId, client);
        if (ticket.status === 'closed') throw AppError.conflict('This ticket is closed. Please create a new ticket.', 'TICKET_CLOSED');
        if (ticket.orderId && ticket.orderId !== order.id) {
          throw AppError.unprocessable('This ticket is about a different order.', 'TICKET_ORDER_MISMATCH');
        }
      }

      // 3 + 4. Eligibility and amount — the same rules shown on the order page.
      const eligibility = await loadEligibility(order, { now }, client);
      let denial = null;
      if (!eligibility.eligible) {
        denial = { code: eligibility.reasonCode, message: eligibility.reason };
      } else if (amountPaise > eligibility.refundablePaise) {
        denial = {
          code: 'AMOUNT_EXCEEDS_REFUNDABLE',
          message: `The requested amount exceeds the refundable balance of ${formatINR(eligibility.refundablePaise)} for this order.`,
          details: { refundablePaise: eligibility.refundablePaise },
        };
      }

      if (denial) {
        // Denials are COMMITTED (audit + ticket record) — then reported as 422.
        await auditService.record(
          { actorId: customerId, actorType: actorTypeFor(source), action: 'refund.denied', entityType: 'order', entityId: order.id,
            metadata: { orderNumber: order.orderNumber, amountPaise, reasonCode: denial.code, source } },
          context,
          client
        );
        if (ticket && source === 'customer_form') {
          await messageService.addMessage(
            { ticketId: ticket.id, senderType: 'system',
              content: `Refund request of ${formatINR(amountPaise)} for ${order.orderNumber} was not processed: ${denial.message}`,
              metadata: { refundStatus: 'denied' } },
            client
          );
        }
        return { type: 'denied', status: 422, ...denial };
      }

      // Every refund belongs to a ticket (so it can be tracked and escalated).
      const ticketCreated = !ticket;
      if (!ticket) {
        ticket = await ticketRepository.create(
          { customerId, orderId: order.id, subject: `Refund request for ${order.orderNumber}`, description: reason, category: 'refund' },
          client
        );
        await messageService.addMessage({ ticketId: ticket.id, senderType: 'customer', senderId: customerId, content: reason }, client);
      } else if (!ticket.orderId) {
        await ticketRepository.update(ticket.id, { orderId: order.id }, client);
      }

      // 5. Create the refund.
      const needsHumanApproval = amountPaise > REFUND_AUTO_APPROVAL_LIMIT_PAISE;
      let refundId;
      try {
        ({ id: refundId } = await refundRepository.create(
          { orderId: order.id, ticketId: ticket.id, requestedBy: customerId, amountPaise, reason,
            status: needsHumanApproval ? 'pending_review' : 'approved', source, idempotencyKey: storedKey },
          client
        ));
      } catch (err) {
        throw mapRefundInsertError(err);
      }

      await auditService.record(
        { actorId: customerId, actorType: actorTypeFor(source), action: 'refund.requested', entityType: 'refund', entityId: refundId,
          metadata: { orderNumber: order.orderNumber, amountPaise, source, ticketNumber: ticket.ticketNumber } },
        context,
        client
      );

      if (needsHumanApproval) {
        // 5a. Escalate — NO payment happens.
        const { escalation } = await escalationService.createEscalation(
          {
            ticketId: ticket.id, refundId, reason: 'refund_above_limit', priority: 'high',
            createdByType: source === 'ai_agent' ? 'ai' : 'system',
            summary: buildEscalationSummary({ order, amountPaise, reason, eligibility, source, now }),
            customerMessage: `Your refund request of ${formatINR(amountPaise)} for ${order.orderNumber} is above the ${formatINR(REFUND_AUTO_APPROVAL_LIMIT_PAISE)} automatic approval limit, so it has been sent to a support specialist for approval.`,
          },
          context,
          client
        );
        await notificationService.notify(
          customerId,
          { type: 'refund.pending_review', title: 'Refund under review',
            body: `Your refund request of ${formatINR(amountPaise)} for ${order.orderNumber} is being reviewed by our support team.`,
            link: '/refunds' },
          client
        );
        return { type: 'escalated', refundId, escalationId: escalation.id };
      }

      // 5b. Within the limit and every check passed → approved by policy.
      await messageService.addMessage(
        { ticketId: ticket.id, senderType: 'system',
          content: `Refund of ${formatINR(amountPaise)} for ${order.orderNumber} approved under the return policy. Processing payment…`,
          metadata: { refundId, refundStatus: 'approved', amountPaise } },
        client
      );
      await auditService.record(
        { actorType: 'system', action: 'refund.auto_approved', entityType: 'refund', entityId: refundId,
          metadata: { limitPaise: REFUND_AUTO_APPROVAL_LIMIT_PAISE, amountPaise } },
        context,
        client
      );
      return { type: 'approved', refundId, ticketCreated };
    });
  } catch (err) {
    // A unique violation can also surface at COMMIT time under concurrency.
    throw mapRefundInsertError(err);
  }

  if (outcome.type === 'denied') {
    throw new AppError(outcome.status, outcome.code, outcome.message, outcome.details);
  }
  if (outcome.type === 'approved') {
    // A ticket created only to track this refund is resolved once it is paid;
    // an existing conversation (e.g. AI chat) stays open.
    await processApprovedRefund(outcome.refundId, context, { resolveTicket: outcome.ticketCreated }); // throws 502 if payment fails
  }

  const refund = await refundRepository.findById(outcome.refundId);
  return { refund, replayed: outcome.type === 'replay' };
}

// =============================================================================
// Payment execution (shared by auto-approval and staff approval)
// =============================================================================

async function processApprovedRefund(refundId, context, { resolveTicket = false } = {}) {
  const refund = await refundRepository.findById(refundId);

  let result;
  try {
    result = await paymentSimulator.processRefund({ refundId, amountPaise: refund.amountPaise });
  } catch (err) {
    logger.error({ err, refundId }, 'Payment gateway call failed');
    result = { success: false, errorCode: 'GATEWAY_UNAVAILABLE' };
  }

  const finalStatus = await withTransaction(async (client) => {
    const locked = await refundRepository.findByIdForUpdate(refundId, client);
    if (locked.status !== 'approved') return locked.status; // already finalized elsewhere

    const money = formatINR(refund.amountPaise);
    if (result.success) {
      await refundRepository.update(refundId, { status: 'completed', gatewayReference: result.gatewayReference, processedAt: new Date() }, client);
      await messageService.addMessage(
        { ticketId: refund.ticketId, senderType: 'system',
          content: `Refund of ${money} for ${refund.orderNumber} has been processed (reference ${result.gatewayReference}).`,
          metadata: { refundId, refundStatus: 'completed', amountPaise: refund.amountPaise } },
        client
      );
      if (resolveTicket) await ticketRepository.update(refund.ticketId, { status: 'resolved', resolvedAt: new Date() }, client);
      await notificationService.notify(
        refund.requestedBy,
        { type: 'refund.completed', title: 'Refund completed', body: `Your refund of ${money} for ${refund.orderNumber} has been processed.`, link: '/refunds' },
        client
      );
      await auditService.record(
        { actorType: 'system', action: 'refund.completed', entityType: 'refund', entityId: refundId,
          metadata: { gatewayReference: result.gatewayReference, amountPaise: refund.amountPaise } },
        context,
        client
      );
      return 'completed';
    }

    await refundRepository.update(refundId, { status: 'failed' }, client);
    await messageService.addMessage(
      { ticketId: refund.ticketId, senderType: 'system',
        content: `Refund of ${money} for ${refund.orderNumber} could not be processed because of a payment system error. No money was moved. You can try again later or ask our support team for help.`,
        metadata: { refundId, refundStatus: 'failed', amountPaise: refund.amountPaise } },
      client
    );
    await notificationService.notify(
      refund.requestedBy,
      { type: 'refund.failed', title: 'Refund could not be processed', body: `Your refund of ${money} for ${refund.orderNumber} failed. No money was moved.`, link: '/refunds' },
      client
    );
    await auditService.record(
      { actorType: 'system', action: 'refund.failed', entityType: 'refund', entityId: refundId, metadata: { errorCode: result.errorCode } },
      context,
      client
    );
    return 'failed';
  });

  if (finalStatus === 'failed' && !result.success) {
    // Never report success for a payment that did not happen.
    throw new AppError(502, 'REFUND_PROCESSING_FAILED',
      'The refund could not be processed by the payment system. No money has been moved — please try again later.',
      { refundId });
  }
  return finalStatus;
}

// =============================================================================
// Staff: approve / reject a pending (escalated) refund
// =============================================================================

/** Locks order → refund (same lock order as requestRefund, avoiding deadlocks). */
async function lockPendingRefund(refundId, client) {
  const base = await refundRepository.findById(refundId, client);
  if (!base) throw refundNotFound();
  const order = await orderRepository.findByIdForUpdate(base.orderId, client);
  const refund = await refundRepository.findByIdForUpdate(refundId, client);
  if (refund.status !== 'pending_review') {
    throw AppError.conflict(`This refund has already been ${refund.status.replace('_', ' ')}.`, 'REFUND_NOT_PENDING');
  }
  return { base, order, refund };
}

async function approveRefund(staffUser, refundId, { note } = {}, context = {}) {
  await withTransaction(async (client) => {
    const { base, order, refund } = await lockPendingRefund(refundId, client);

    // Re-validate. The return window is judged at REQUEST time (a slow review
    // must not penalize the customer); everything else uses current data.
    const eligibility = await loadEligibility(order, { now: new Date(refund.createdAt), excludeRefundId: refundId }, client);
    if (!eligibility.eligible || refund.amountPaise > eligibility.refundablePaise) {
      throw AppError.unprocessable(
        `This refund can no longer be approved: ${eligibility.reason || 'the amount exceeds the refundable balance'}. Reject it instead.`,
        'REFUND_NO_LONGER_ELIGIBLE',
        { refundablePaise: eligibility.refundablePaise }
      );
    }

    await refundRepository.update(refundId, { status: 'approved', reviewedBy: staffUser.id, reviewedAt: new Date(), reviewNote: note || null }, client);
    await escalationService.resolveForRefund(refundId, { staffUserId: staffUser.id, decision: 'approved', note }, context, client);

    const ticket = await ticketRepository.findByIdForUpdate(base.ticketId, client);
    await ticketRepository.update(ticket.id, { status: 'in_progress', ...(ticket.assignedTo ? {} : { assignedTo: staffUser.id }) }, client);
    if (note) await noteRepository.create({ ticketId: ticket.id, authorId: staffUser.id, body: `Refund approved: ${note}` }, client);
    await messageService.addMessage(
      { ticketId: ticket.id, senderType: 'system',
        content: `Your refund request of ${formatINR(refund.amountPaise)} for ${base.orderNumber} was approved by a support specialist. Processing payment…`,
        metadata: { refundId, refundStatus: 'approved', amountPaise: refund.amountPaise } },
      client
    );
    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: 'refund.approved', entityType: 'refund', entityId: refundId,
        metadata: { amountPaise: refund.amountPaise, orderNumber: base.orderNumber } },
      context,
      client
    );
  });

  await processApprovedRefund(refundId, context, { resolveTicket: true });
  return getRefundForStaff(refundId);
}

async function rejectRefund(staffUser, refundId, { note }, context = {}) {
  await withTransaction(async (client) => {
    const { base, refund } = await lockPendingRefund(refundId, client);

    await refundRepository.update(refundId, { status: 'rejected', reviewedBy: staffUser.id, reviewedAt: new Date(), reviewNote: note }, client);
    await escalationService.resolveForRefund(refundId, { staffUserId: staffUser.id, decision: 'rejected', note }, context, client);

    const ticket = await ticketRepository.findByIdForUpdate(base.ticketId, client);
    await ticketRepository.update(
      ticket.id,
      { status: 'resolved', resolvedAt: new Date(), ...(ticket.assignedTo ? {} : { assignedTo: staffUser.id }) },
      client
    );
    // The rejection note is written FOR the customer.
    await messageService.addMessage(
      { ticketId: ticket.id, senderType: 'system',
        content: `Your refund request of ${formatINR(refund.amountPaise)} for ${base.orderNumber} was not approved. Reason: ${note}`,
        metadata: { refundId, refundStatus: 'rejected', amountPaise: refund.amountPaise } },
      client
    );
    await notificationService.notify(
      refund.requestedBy,
      { type: 'refund.rejected', title: 'Refund request not approved', body: note.slice(0, 140), link: '/refunds' },
      client
    );
    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: 'refund.rejected', entityType: 'refund', entityId: refundId,
        metadata: { amountPaise: refund.amountPaise, orderNumber: base.orderNumber } },
      context,
      client
    );
  });
  return getRefundForStaff(refundId);
}

// =============================================================================
// Read models
// =============================================================================

async function listCustomerRefunds(customerId, { status, page, limit }) {
  const { items, total } = await refundRepository.listByCustomer(customerId, { status, limit, offset: (page - 1) * limit });
  return { items: items.map(toCustomerRefund), pagination: toPagination(page, limit, total) };
}

async function getCustomerRefund(customerId, refundId) {
  const refund = await refundRepository.findByIdForCustomer(refundId, customerId);
  if (!refund) throw refundNotFound();
  return toCustomerRefund(refund);
}

async function listRefundsForStaff({ status, q, page, limit }) {
  const { items, total } = await refundRepository.listAll({ status, q, limit, offset: (page - 1) * limit });
  return { items, pagination: toPagination(page, limit, total) };
}

async function getRefundForStaff(refundId) {
  const refund = await refundRepository.findById(refundId);
  if (!refund) throw refundNotFound();
  const [escalation, order] = await Promise.all([
    escalationRepository.findByRefundId(refundId),
    orderService.getOrderForStaff(refund.orderId),
  ]);
  return { ...refund, escalation, order };
}

module.exports = {
  previewRefund, requestRefund, processApprovedRefund, approveRefund, rejectRefund,
  listCustomerRefunds, getCustomerRefund, listRefundsForStaff, getRefundForStaff,
};
