const { Router } = require('express');
const { getHealth } = require('../controllers/health.controller');
const authRoutes = require('./auth.routes');
const orderRoutes = require('./order.routes');
const ticketRoutes = require('./ticket.routes');
const refundRoutes = require('./refund.routes');
const chatRoutes = require('./chat.routes');
const policyRoutes = require('./policy.routes');
const productRoutes = require('./product.routes');
const notificationRoutes = require('./notification.routes');
const adminRoutes = require('./admin.routes');
const docsRoutes = require('../docs/docs.routes');

// Root API router mounted at /api. Each module adds its own router here.
const router = Router();

router.get('/health', getHealth);
router.use('/docs', docsRoutes);
router.use('/auth', authRoutes);
router.use('/orders', orderRoutes);
router.use('/tickets', ticketRoutes);
router.use('/refunds', refundRoutes);
router.use('/chat', chatRoutes);
router.use('/policies', policyRoutes);
router.use('/products', productRoutes);
router.use('/notifications', notificationRoutes);
router.use('/admin', adminRoutes);

module.exports = router;
