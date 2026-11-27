/**
 * What a CUSTOMER may see about a refund. Staff-only fields (reviewer ids,
 * internal approval notes, idempotency keys) are dropped. The review note is
 * shown only for rejections, where it is the explanation written for the
 * customer.
 */
function toCustomerRefund(r) {
  return {
    id: r.id,
    orderId: r.orderId,
    orderNumber: r.orderNumber,
    ticketId: r.ticketId,
    ticketNumber: r.ticketNumber,
    amountPaise: r.amountPaise,
    reason: r.reason,
    status: r.status,
    source: r.source,
    decisionNote: r.status === 'rejected' ? r.reviewNote : null,
    gatewayReference: r.status === 'completed' ? r.gatewayReference : null,
    createdAt: r.createdAt,
    reviewedAt: r.reviewedAt,
    processedAt: r.processedAt,
  };
}

module.exports = { toCustomerRefund };
