const { Router } = require('express');
const controller = require('../controllers/order.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { ROLES } = require('../utils/roles');
const { listOrdersQuerySchema, orderRefParamSchema, placeOrderSchema } = require('../validators/order.schemas');
const { idempotencyHeaderSchema } = require('../validators/refund.schemas');

// Customer order routes. Staff use /api/admin/orders instead.
const router = Router();

router.use(authenticate, authorize(ROLES.CUSTOMER));

router.get('/', validate({ query: listOrdersQuerySchema }), controller.listMyOrders);
router.post('/', validate({ headers: idempotencyHeaderSchema, body: placeOrderSchema }), controller.placeOrder);
router.get('/:orderRef', validate({ params: orderRefParamSchema }), controller.getMyOrder);

module.exports = router;
