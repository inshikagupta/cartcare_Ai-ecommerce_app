const AppError = require('../utils/AppError');
const { parseOrderRef } = require('../utils/orderRef');
const orderRepository = require('../repositories/order.repository');
const refundRepository = require('../repositories/refund.repository');
const policyRepository = require('../repositories/policy.repository');
const { evaluateRefundEligibility } = require('./refundEligibility');
const { toCustomerRefund } = require('./refundView');

// ONE error for "doesn't exist" and "belongs to someone else", so a customer
// (or the AI acting for them) cannot probe which order numbers exist.
const orderNotFound = () => AppError.notFound('Order not found', 'ORDER_NOT_FOUND');

const toPagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

function parseRefOrThrow(orderRef) {
  const ref = parseOrderRef(orderRef);
  if (!ref) throw AppError.badRequest('Invalid order reference. Use an order number like ORD-10001.');
  return ref;
}

/**
 * Order + items + refunds + computed refund eligibility.
 * view = 'customer' strips staff-only refund fields.
 */
async function buildOrderDetails(order, { view }, now = new Date()) {
  const [items, refunds, policies] = await Promise.all([
    orderRepository.findItems(order.id),
    refundRepository.listByOrder(order.id),
    policyRepository.findAllAsMap(),
  ]);

  const eligibility = evaluateRefundEligibility({ order, items, policies, refunds, now });

  return {
    ...order,
    items: eligibility.items,
    refundSummary: {
      eligible: eligibility.eligible,
      reasonCode: eligibility.reasonCode,
      reason: eligibility.reason,
      refundablePaise: eligibility.refundablePaise,
      refundedPaise: eligibility.refundedPaise,
      pendingRefundPaise: eligibility.pendingRefundPaise,
    },
    refunds: view === 'customer' ? refunds.map(toCustomerRefund) : refunds,
  };
}

// ---------------- Customer ----------------

async function listCustomerOrders(customerId, { status, page, limit }) {
  const { items, total } = await orderRepository.listByCustomer(customerId, {
    status, limit, offset: (page - 1) * limit,
  });
  return { items, pagination: toPagination(page, limit, total) };
}

/**
 * The ONLY way customer-facing code (routes and, in Phase 8, AI tools)
 * loads an order. customerId must come from req.user, never from input.
 */
async function getCustomerOrder(customerId, orderRef) {
  const ref = parseRefOrThrow(orderRef);
  const order = await orderRepository.findByRefForCustomer(ref, customerId);
  if (!order) throw orderNotFound();
  return buildOrderDetails(order, { view: 'customer' });
}

// ---------------- Staff ----------------

async function listAllOrders({ status, customerId, q, page, limit }) {
  const { items, total } = await orderRepository.listAll({
    status, customerId, q, limit, offset: (page - 1) * limit,
  });
  return { items, pagination: toPagination(page, limit, total) };
}

async function getOrderForStaff(orderRef) {
  const ref = parseRefOrThrow(orderRef);
  const order = await orderRepository.findByRef(ref);
  if (!order) throw orderNotFound();
  return buildOrderDetails(order, { view: 'staff' });
}

module.exports = { listCustomerOrders, getCustomerOrder, listAllOrders, getOrderForStaff };
