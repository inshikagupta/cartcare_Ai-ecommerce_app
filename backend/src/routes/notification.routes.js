const { Router } = require('express');
const controller = require('../controllers/notification.controller');
const authenticate = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { idParamSchema } = require('../validators/common.schemas');
const { listNotificationsQuerySchema } = require('../validators/notification.schemas');

// Any logged-in user (customer or staff) — always scoped to req.user.id.
const router = Router();

router.use(authenticate);

router.get('/', validate({ query: listNotificationsQuerySchema }), controller.list);
router.post('/read-all', controller.markAllRead);
router.patch('/:id/read', validate({ params: idParamSchema }), controller.markRead);

module.exports = router;
