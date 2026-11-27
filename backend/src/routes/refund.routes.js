const { Router } = require('express');
const controller = require('../controllers/refund.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { ROLES } = require('../utils/roles');
const {
  refundIdParamSchema, createRefundSchema, idempotencyHeaderSchema, listMyRefundsQuerySchema,
} = require('../validators/refund.schemas');

// Customer refund routes. Staff use /api/admin/refunds.
const router = Router();

router.use(authenticate, authorize(ROLES.CUSTOMER));

router.get('/', validate({ query: listMyRefundsQuerySchema }), controller.listMyRefunds);
router.post('/', validate({ headers: idempotencyHeaderSchema, body: createRefundSchema }), controller.createRefund);
router.get('/:id', validate({ params: refundIdParamSchema }), controller.getMyRefund);

module.exports = router;
