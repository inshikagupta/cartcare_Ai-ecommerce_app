const refundService = require('../services/refund.service');
const { toCustomerRefund } = require('../services/refundView');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

// ---- Customer ----

/** 201 for a new refund, 200 (+ replayed: true) when the Idempotency-Key was already used. */
async function createRefund(req, res) {
  const { orderRef, amountPaise, reason, ticketId } = req.validated.body;
  const { refund, replayed } = await refundService.requestRefund(
    {
      customerId: req.user.id,
      orderRef, amountPaise, reason, ticketId,
      source: 'customer_form',
      idempotencyKey: req.validated.headers['idempotency-key'],
    },
    contextOf(req)
  );
  res.status(replayed ? 200 : 201).json({ refund: toCustomerRefund(refund), replayed });
}

async function listMyRefunds(req, res) {
  res.status(200).json(await refundService.listCustomerRefunds(req.user.id, req.validated.query));
}

async function getMyRefund(req, res) {
  res.status(200).json({ refund: await refundService.getCustomerRefund(req.user.id, req.validated.params.id) });
}

// ---- Staff ----

async function listRefunds(req, res) {
  res.status(200).json(await refundService.listRefundsForStaff(req.validated.query));
}

async function getRefund(req, res) {
  res.status(200).json({ refund: await refundService.getRefundForStaff(req.validated.params.id) });
}

async function approveRefund(req, res) {
  const refund = await refundService.approveRefund(req.user, req.validated.params.id, req.validated.body, contextOf(req));
  res.status(200).json({ refund });
}

async function rejectRefund(req, res) {
  const refund = await refundService.rejectRefund(req.user, req.validated.params.id, req.validated.body, contextOf(req));
  res.status(200).json({ refund });
}

module.exports = { createRefund, listMyRefunds, getMyRefund, listRefunds, getRefund, approveRefund, rejectRefund };
