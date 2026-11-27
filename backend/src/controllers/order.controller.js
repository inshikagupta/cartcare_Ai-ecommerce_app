const orderService = require('../services/order.service');
const orderingService = require('../services/ordering.service');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

// ---- Customer: always scoped to req.user.id ----

async function listMyOrders(req, res) {
  res.status(200).json(await orderService.listCustomerOrders(req.user.id, req.validated.query));
}

async function getMyOrder(req, res) {
  const order = await orderService.getCustomerOrder(req.user.id, req.validated.params.orderRef);
  res.status(200).json({ order });
}

/** 201 for a new order, 200 + replayed when the Idempotency-Key was already used. */
async function placeOrder(req, res) {
  const { order, replayed } = await orderingService.placeOrder(
    req.user.id, req.validated.body, req.validated.headers['idempotency-key'], contextOf(req)
  );
  res.status(replayed ? 200 : 201).json({ order, replayed });
}

// ---- Staff ----

async function listAllOrders(req, res) {
  res.status(200).json(await orderService.listAllOrders(req.validated.query));
}

async function getOrderForStaff(req, res) {
  const order = await orderService.getOrderForStaff(req.validated.params.orderRef);
  res.status(200).json({ order });
}

async function updateOrderStatus(req, res) {
  const order = await orderingService.updateOrderStatus(req.user, req.validated.params.orderRef, req.validated.body, contextOf(req));
  res.status(200).json({ order });
}

async function getOrderSettings(req, res) {
  res.status(200).json({ orders: orderingService.getOrderSettings() });
}

module.exports = { listMyOrders, getMyOrder, placeOrder, listAllOrders, getOrderForStaff, updateOrderStatus, getOrderSettings };
