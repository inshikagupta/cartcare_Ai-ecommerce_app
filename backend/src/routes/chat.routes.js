const { Router } = require('express');
const controller = require('../controllers/chat.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { chatLimiter } = require('../middleware/rateLimiters');
const { ROLES } = require('../utils/roles');
const { startChatSchema } = require('../validators/chat.schemas');

// POST /api/chat — start a new AI conversation. Replies on an existing ticket
// go to POST /api/tickets/:id/chat.
const router = Router();

router.use(authenticate, authorize(ROLES.CUSTOMER));
router.post('/', chatLimiter, validate({ body: startChatSchema }), controller.startConversation);
router.post('/stream', chatLimiter, validate({ body: startChatSchema }), controller.streamStart);

module.exports = router;
