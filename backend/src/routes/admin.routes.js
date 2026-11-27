const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { ROLES } = require('../utils/roles');
const userController = require('../controllers/user.controller');
const orderController = require('../controllers/order.controller');
const ticketController = require('../controllers/ticket.controller');
const refundController = require('../controllers/refund.controller');
const escalationController = require('../controllers/escalation.controller');
const auditController = require('../controllers/audit.controller');
const { listAuditLogsQuerySchema } = require('../validators/audit.schemas');
const productController = require('../controllers/product.controller');
const chatController = require('../controllers/chat.controller');
const { aiQualityQuerySchema } = require('../validators/chat.schemas');
const { listUsersQuerySchema, createStaffSchema, userIdParamSchema, setActiveSchema } = require('../validators/user.schemas');
const { adminListOrdersQuerySchema, orderRefParamSchema, updateOrderStatusSchema } = require('../validators/order.schemas');
const {
  listProductsQuerySchema, productIdParamSchema, createProductSchema, updateProductSchema,
} = require('../validators/product.schemas');
const {
  ticketIdParamSchema, adminListTicketsQuerySchema, updateTicketSchema, agentMessageSchema, internalNoteSchema,
} = require('../validators/ticket.schemas');
const {
  refundIdParamSchema, adminListRefundsQuerySchema, approveRefundSchema, rejectRefundSchema,
} = require('../validators/refund.schemas');
const { escalationIdParamSchema, listEscalationsQuerySchema, decisionSchema } = require('../validators/escalation.schemas');

/**
 * Staff-only routes under /api/admin. Every route here requires an
 * authenticated agent or admin; some are further restricted to admin.
 */
const router = Router();

router.use(authenticate, authorize(ROLES.AGENT, ROLES.ADMIN));

// Dashboard & staff directory
router.get('/dashboard/stats', ticketController.getDashboardStats);
router.get('/staff', ticketController.listStaff);

router.get('/settings', orderController.getOrderSettings);
router.get('/ai-quality', validate({ query: aiQualityQuerySchema }), chatController.getAiQuality);

// Users, staff accounts and audit log (admin only)
const adminOnly = authorize(ROLES.ADMIN);
router.get('/users', adminOnly, validate({ query: listUsersQuerySchema }), userController.listUsers);
router.post('/users', adminOnly, validate({ body: createStaffSchema }), userController.createStaff);
router.patch('/users/:id', adminOnly, validate({ params: userIdParamSchema, body: setActiveSchema }), userController.setActive);
router.get('/audit-logs', adminOnly, validate({ query: listAuditLogsQuerySchema }), auditController.listAuditLogs);

// Product catalog (admin manages; agents may view)
router.get('/products', validate({ query: listProductsQuerySchema }), productController.listAllProducts);
router.post('/products', adminOnly, validate({ body: createProductSchema }), productController.createProduct);
router.patch('/products/:id', adminOnly, validate({ params: productIdParamSchema, body: updateProductSchema }), productController.updateProduct);

// Orders (agents + admins move orders through fulfilment; back-dating is admin-only in the service)
router.get('/orders', validate({ query: adminListOrdersQuerySchema }), orderController.listAllOrders);
router.get('/orders/:orderRef', validate({ params: orderRefParamSchema }), orderController.getOrderForStaff);
router.patch('/orders/:orderRef/status', validate({ params: orderRefParamSchema, body: updateOrderStatusSchema }), orderController.updateOrderStatus);

// Tickets
router.get('/tickets', validate({ query: adminListTicketsQuerySchema }), ticketController.listTickets);
router.get('/tickets/:id', validate({ params: ticketIdParamSchema }), ticketController.getTicket);
router.patch('/tickets/:id', validate({ params: ticketIdParamSchema, body: updateTicketSchema }), ticketController.updateTicket);
router.post('/tickets/:id/messages', validate({ params: ticketIdParamSchema, body: agentMessageSchema }), ticketController.addAgentMessage);
router.get('/tickets/:id/notes', validate({ params: ticketIdParamSchema }), ticketController.listNotes);
router.post('/tickets/:id/notes', validate({ params: ticketIdParamSchema, body: internalNoteSchema }), ticketController.addNote);

// Refunds
router.get('/refunds', validate({ query: adminListRefundsQuerySchema }), refundController.listRefunds);
router.get('/refunds/:id', validate({ params: refundIdParamSchema }), refundController.getRefund);
router.post('/refunds/:id/approve', validate({ params: refundIdParamSchema, body: approveRefundSchema }), refundController.approveRefund);
router.post('/refunds/:id/reject', validate({ params: refundIdParamSchema, body: rejectRefundSchema }), refundController.rejectRefund);

// Escalations
router.get('/escalations', validate({ query: listEscalationsQuerySchema }), escalationController.listEscalations);
router.get('/escalations/:id', validate({ params: escalationIdParamSchema }), escalationController.getEscalation);
router.post('/escalations/:id/decision', validate({ params: escalationIdParamSchema, body: decisionSchema }), escalationController.decide);

module.exports = router;
