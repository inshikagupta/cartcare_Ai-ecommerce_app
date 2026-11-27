/**
 * PURE refund-eligibility rules — no database, no clock, no side effects.
 * Used by:
 *   - OrderService   → shows the customer what is refundable (Phase 5)
 *   - RefundService  → enforces it inside a transaction (Phase 7)
 * One implementation means the UI, the AI and the backend can never disagree.
 *
 * Refundable balance:
 *   eligibleItemsTotal = Σ line totals of items whose category is returnable
 *                        AND whose return window is still open
 *   committed          = Σ refunds that are pending_review, approved or completed
 *   refundable         = max(0, min(eligibleItemsTotal, orderTotal − committed))
 *
 * Using min(...) against the ORDER total means a past refund is never
 * "double counted" against items whose windows later expire, while the
 * customer can never receive more than they paid in total.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const OPEN_REFUND_STATUSES = ['pending_review', 'approved'];
const COMMITTED_REFUND_STATUSES = ['pending_review', 'approved', 'completed'];

const REASONS = Object.freeze({
  ORDER_NOT_DELIVERED: 'This order has not been delivered yet. A return can be requested after delivery.',
  ORDER_CANCELLED: 'This order was cancelled, so it is not eligible for a return refund.',
  ORDER_RETURNED: 'This order has already been returned.',
  REFUND_ALREADY_IN_PROGRESS: 'A refund request for this order is already being processed.',
  NOT_RETURNABLE: 'The items in this order are not returnable under our return policy.',
  RETURN_WINDOW_EXPIRED: 'The return window for the items in this order has ended.',
  FULLY_REFUNDED: 'This order has already been fully refunded.',
});

const ineligible = (reasonCode, base) => ({ ...base, eligible: false, refundablePaise: 0, reasonCode, reason: REASONS[reasonCode] });

/**
 * @param {object}   input
 * @param {object}   input.order     { status, deliveredAt, totalAmountPaise }
 * @param {object[]} input.items     [{ category, lineTotalPaise, ... }]
 * @param {Map<string, {isReturnable:boolean, returnWindowDays:number, displayName:string}>} input.policies
 * @param {object[]} input.refunds   [{ status, amountPaise }]
 * @param {Date}     input.now
 */
function evaluateRefundEligibility({ order, items, policies, refunds, now }) {
  const deliveredAt = order.deliveredAt ? new Date(order.deliveredAt) : null;

  // ---- Per-item evaluation (always returned, for display) ----
  const evaluatedItems = items.map((item) => {
    const policy = policies.get(item.category);
    if (!policy) throw new Error(`No refund policy configured for category "${item.category}"`);

    const returnDeadline =
      policy.isReturnable && deliveredAt ? new Date(deliveredAt.getTime() + policy.returnWindowDays * DAY_MS) : null;
    const isWithinReturnWindow = returnDeadline !== null && now.getTime() <= returnDeadline.getTime();

    return {
      ...item,
      categoryName: policy.displayName,
      returnPolicy: { isReturnable: policy.isReturnable, returnWindowDays: policy.returnWindowDays },
      returnDeadline,
      isWithinReturnWindow,
    };
  });

  const sum = (list, field) => list.reduce((total, x) => total + x[field], 0);
  const completedRefundPaise = sum(refunds.filter((r) => r.status === 'completed'), 'amountPaise');
  const pendingRefundPaise = sum(refunds.filter((r) => OPEN_REFUND_STATUSES.includes(r.status)), 'amountPaise');
  const committedPaise = sum(refunds.filter((r) => COMMITTED_REFUND_STATUSES.includes(r.status)), 'amountPaise');

  const eligibleItems = evaluatedItems.filter((i) => i.isWithinReturnWindow);
  const eligibleItemsTotalPaise = sum(eligibleItems, 'lineTotalPaise');

  const base = {
    items: evaluatedItems,
    eligibleItemsTotalPaise,
    refundedPaise: completedRefundPaise,
    pendingRefundPaise,
    hasOpenRefund: pendingRefundPaise > 0,
  };

  // ---- Order-level rules, in priority order ----
  if (order.status === 'cancelled') return ineligible('ORDER_CANCELLED', base);
  if (order.status === 'returned') return ineligible('ORDER_RETURNED', base);
  if (order.status !== 'delivered' || !deliveredAt) return ineligible('ORDER_NOT_DELIVERED', base);
  if (base.hasOpenRefund) return ineligible('REFUND_ALREADY_IN_PROGRESS', base);
  if (!evaluatedItems.some((i) => i.returnPolicy.isReturnable)) return ineligible('NOT_RETURNABLE', base);
  if (eligibleItems.length === 0) return ineligible('RETURN_WINDOW_EXPIRED', base);

  const refundablePaise = Math.max(0, Math.min(eligibleItemsTotalPaise, order.totalAmountPaise - committedPaise));
  if (refundablePaise === 0) return ineligible('FULLY_REFUNDED', base);

  return { ...base, eligible: true, refundablePaise, reasonCode: null, reason: null };
}

module.exports = { evaluateRefundEligibility, REASONS, OPEN_REFUND_STATUSES, COMMITTED_REFUND_STATUSES };
