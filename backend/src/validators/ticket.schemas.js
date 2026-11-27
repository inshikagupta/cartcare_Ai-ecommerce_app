const { z } = require('zod');
const { uuid, pagination } = require('./common.schemas');
const { parseOrderRef } = require('../utils/orderRef');

const TICKET_CATEGORIES = ['order_issue', 'refund', 'delivery', 'product', 'account', 'general'];
const TICKET_STATUSES = ['open', 'in_progress', 'awaiting_customer', 'escalated', 'resolved', 'closed'];
const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'];

/**
 * Free text from users: NUL characters are removed (PostgreSQL rejects them),
 * then trimmed and length-checked. Text is stored as-is and rendered as plain
 * text by React (escaped), never as HTML.
 */
const text = (min, max, minMessage) =>
  z
    .string()
    .transform((s) => s.replace(/\u0000/g, '').trim())
    .pipe(z.string().min(min, minMessage || `must be at least ${min} characters`).max(max, `must be at most ${max} characters`));

const ticketIdParamSchema = z.object({ id: uuid });

// Customers cannot set status, priority or assignee (strictObject rejects them).
const createTicketSchema = z.strictObject({
  subject: text(3, 200),
  description: text(10, 5000),
  category: z.enum(TICKET_CATEGORIES),
  orderRef: z
    .string()
    .trim()
    .refine((v) => parseOrderRef(v) !== null, 'must be an order number like ORD-10001')
    .nullish(),
});

const listMyTicketsQuerySchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  ...pagination,
});

const customerMessageSchema = z.strictObject({
  content: text(1, 4000, 'cannot be empty'),
});

const adminListTicketsQuerySchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
  assignedTo: z.union([z.literal('me'), z.literal('unassigned'), uuid]).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(['newest', 'oldest', 'updated', 'priority']).default('newest'),
  ...pagination,
});

const updateTicketSchema = z
  .strictObject({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assignedTo: uuid.nullable().optional(), // null = unassign
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one of status, priority or assignedTo');

const agentMessageSchema = z.strictObject({
  content: text(1, 4000, 'cannot be empty'),
  // true = "I need more information from the customer" → awaiting_customer
  awaitingCustomer: z.boolean().default(false),
});

const internalNoteSchema = z.strictObject({
  body: text(1, 5000, 'cannot be empty'),
});

module.exports = {
  TICKET_CATEGORIES, TICKET_STATUSES, TICKET_PRIORITIES,
  ticketIdParamSchema, createTicketSchema, listMyTicketsQuerySchema, customerMessageSchema,
  adminListTicketsQuerySchema, updateTicketSchema, agentMessageSchema, internalNoteSchema,
};
