const { z } = require('zod');
const { pagination, uuid } = require('./common.schemas');
const { parseOrderRef } = require('../utils/orderRef');

const ORDER_STATUSES = ['placed', 'shipped', 'delivered', 'cancelled', 'returned'];

// Accepts a UUID, "ORD-10001", "ord-10001" or "10001".
const orderRefParamSchema = z.object({
  orderRef: z.string().refine((v) => parseOrderRef(v) !== null, 'must be an order number like ORD-10001'),
});

const listOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  ...pagination,
});

const adminListOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  customerId: uuid.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  ...pagination,
});

// Checkout: ONLY product ids + quantities. Prices come from the database;
// strictObject rejects attempts to send a price, total or customerId.
const placeOrderSchema = z.strictObject({
  items: z
    .array(z.strictObject({ productId: uuid, quantity: z.number().int().min(1).max(10) }))
    .min(1, 'Add at least one product')
    .max(20, 'At most 20 different products per order'),
  shippingCity: z
    .string()
    .transform((s) => s.replace(/\u0000/g, '').trim())
    .pipe(z.string().min(2, 'Enter your city').max(80)),
});

const updateOrderStatusSchema = z.strictObject({
  status: z.enum(['shipped', 'delivered', 'cancelled']),
  // Admin-only demo feature: back-date the delivery (ISO date/time).
  deliveredAt: z.coerce
    .date()
    .refine((d) => d.getTime() <= Date.now() + 60 * 1000, 'cannot be in the future')
    .refine((d) => d.getTime() >= Date.now() - 365 * 24 * 3600 * 1000, 'cannot be more than a year ago')
    .optional(),
});

module.exports = {
  ORDER_STATUSES, orderRefParamSchema, listOrdersQuerySchema, adminListOrdersQuerySchema, placeOrderSchema, updateOrderStatusSchema,
};
