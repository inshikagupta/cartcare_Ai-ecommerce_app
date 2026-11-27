const { Router } = require('express');
const controller = require('../controllers/ticket.controller');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { ROLES } = require('../utils/roles');
const chatController = require('../controllers/chat.controller');
const { chatLimiter } = require('../middleware/rateLimiters');
const { chatMessageSchema, actionParamsSchema, messageParamsSchema, feedbackSchema } = require('../validators/chat.schemas');
const {
  ticketIdParamSchema, createTicketSchema, listMyTicketsQuerySchema, customerMessageSchema,
} = require('../validators/ticket.schemas');

// Customer ticket routes. Staff use /api/admin/tickets.
const router = Router();

router.use(authenticate, authorize(ROLES.CUSTOMER));

router.get('/', validate({ query: listMyTicketsQuerySchema }), controller.listMyTickets);
router.post('/', validate({ body: createTicketSchema }), controller.createTicket);
router.get('/:id', validate({ params: ticketIdParamSchema }), controller.getMyTicket);
router.get('/:id/messages', validate({ params: ticketIdParamSchema }), controller.listMyTicketMessages);
router.post(
  '/:id/messages',
  validate({ params: ticketIdParamSchema, body: customerMessageSchema }),
  controller.addMyTicketMessage
);
// AI chat on an existing ticket (JSON, or streamed progress via SSE)
const chatBody = validate({ params: ticketIdParamSchema, body: chatMessageSchema });
router.post('/:id/chat', chatLimiter, chatBody, chatController.sendMessage);
router.post('/:id/chat/stream', chatLimiter, chatBody, chatController.streamMessage);

// Customer confirms / cancels a refund the AI proposed (the AI never can)
router.post('/:id/actions/:actionId/confirm', validate({ params: actionParamsSchema }), chatController.confirmAction);
router.post('/:id/actions/:actionId/cancel', validate({ params: actionParamsSchema }), chatController.cancelAction);

// "Talk to a human" button — works without the AI
router.post('/:id/escalate', validate({ params: ticketIdParamSchema }), chatController.requestHuman);

// 👍/👎 on an AI reply
router.post('/:id/messages/:messageId/feedback', validate({ params: messageParamsSchema, body: feedbackSchema }), chatController.rateMessage);

module.exports = router;
