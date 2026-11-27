const AppError = require('../utils/AppError');
const { parseOrderRef } = require('../utils/orderRef');
const { isStaff } = require('../utils/roles');
const { withTransaction } = require('../db/transaction');
const ticketRepository = require('../repositories/ticket.repository');
const orderRepository = require('../repositories/order.repository');
const refundRepository = require('../repositories/refund.repository');
const escalationRepository = require('../repositories/escalation.repository');
const noteRepository = require('../repositories/note.repository');
const userRepository = require('../repositories/user.repository');
const messageService = require('./message.service');
const notificationService = require('./notification.service');
const orderService = require('./order.service');
const auditService = require('./audit.service');
const { toCustomerRefund } = require('./refundView');
const chatActionRepository = require('../repositories/chatAction.repository');

const STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  awaiting_customer: 'Awaiting your reply',
  escalated: 'Escalated',
  resolved: 'Resolved',
  closed: 'Closed',
};

/**
 * Status changes staff may make by hand. 'escalated' is never a manual
 * target — it is set only by the escalation workflow, which also creates the
 * escalation record. 'closed' is final.
 */
const ALLOWED_TRANSITIONS = {
  open: ['in_progress', 'awaiting_customer', 'resolved', 'closed'],
  in_progress: ['open', 'awaiting_customer', 'resolved', 'closed'],
  awaiting_customer: ['open', 'in_progress', 'resolved', 'closed'],
  escalated: ['in_progress', 'awaiting_customer', 'resolved', 'closed'],
  resolved: ['open', 'in_progress', 'closed'],
  closed: [],
};

const ticketNotFound = () => AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');
const ticketClosed = () => AppError.conflict('This ticket is closed. Please create a new ticket.', 'TICKET_CLOSED');
const toPagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });


// =====================================================================
// Customer operations — customerId ALWAYS comes from req.user
// =====================================================================

async function createTicket(customerId, { subject, description, category, orderRef }, context, { messageMetadata = {} } = {}) {
  let orderId = null;
  if (orderRef) {
    // Same ownership-checked lookup as the orders API: linking someone
    // else's order gives the same 404 as a non-existent order.
    const order = await orderRepository.findByRefForCustomer(parseOrderRef(orderRef), customerId);
    if (!order) throw AppError.notFound('Order not found', 'ORDER_NOT_FOUND');
    orderId = order.id;
  }

  const ticket = await withTransaction(async (client) => {
    const created = await ticketRepository.create({ customerId, orderId, subject, description, category }, client);
    // The description is the first message, so the conversation is complete.
    await messageService.addMessage(
      { ticketId: created.id, senderType: 'customer', senderId: customerId, content: description, metadata: messageMetadata },
      client
    );
    await auditService.record(
      { actorId: customerId, actorType: 'user', action: 'ticket.created', entityType: 'ticket', entityId: created.id,
        metadata: { ticketNumber: created.ticketNumber, category, hasOrder: Boolean(orderId) } },
      context,
      client
    );
    return created;
  });

  return getCustomerTicket(customerId, ticket.id);
}

async function listCustomerTickets(customerId, { status, page, limit }) {
  const { items, total } = await ticketRepository.listByCustomer(customerId, { status, limit, offset: (page - 1) * limit });
  return { items, pagination: toPagination(page, limit, total) };
}

async function getOwnedTicketOrThrow(customerId, ticketId) {
  const ticket = await ticketRepository.findByIdForCustomer(ticketId, customerId);
  if (!ticket) throw ticketNotFound();
  return ticket;
}

async function getCustomerTicket(customerId, ticketId) {
  const ticket = await getOwnedTicketOrThrow(customerId, ticketId);
  const [messages, refunds, hasOpenEscalation, actions] = await Promise.all([
    messageService.listForCustomer(ticket.id),
    refundRepository.listByTicket(ticket.id),
    escalationRepository.hasOpenForTicket(ticket.id),
    chatActionRepository.listByTicket(ticket.id),
  ]);

  const { orderNumber, orderStatus, assignedTo, ...rest } = ticket;
  return {
    ...rest,
    isAssigned: Boolean(assignedTo),
    order: ticket.orderId ? { id: ticket.orderId, orderNumber, status: orderStatus } : null,
    hasOpenEscalation,
    refunds: refunds.map(toCustomerRefund),
    messages,
    // Refund proposals the customer can Confirm/Cancel (rendered as cards).
    actions: actions.map((a) => ({
      id: a.id, type: a.type, status: a.status, orderNumber: a.payload.orderNumber, amountPaise: a.payload.amountPaise,
      needsHumanApproval: a.payload.needsHumanApproval, expiresAt: a.expiresAt,
      result: a.result ? { refundStatus: a.result.refundStatus || null, error: a.result.error || null } : null,
    })),
  };
}

async function listCustomerMessages(customerId, ticketId) {
  const ticket = await getOwnedTicketOrThrow(customerId, ticketId);
  return messageService.listForCustomer(ticket.id);
}

/**
 * Customer reply (to a human agent). Phase 8 adds the AI chat endpoint,
 * which reuses the same ownership and status rules.
 */
async function addCustomerMessage(customerId, ticketId, content, { metadata = {} } = {}) {
  await getOwnedTicketOrThrow(customerId, ticketId);

  const message = await withTransaction(async (client) => {
    const ticket = await ticketRepository.findByIdForUpdate(ticketId, client);
    if (ticket.status === 'closed') throw ticketClosed();

    const created = await messageService.addMessage(
      { ticketId, senderType: 'customer', senderId: customerId, content, metadata },
      client
    );

    if (ticket.status === 'resolved') {
      await ticketRepository.update(ticketId, { status: 'open', resolvedAt: null }, client);
      await messageService.addMessage(
        { ticketId, senderType: 'system', content: 'Ticket reopened by customer reply.', metadata: { ticketStatus: 'open' } },
        client
      );
    } else if (ticket.status === 'awaiting_customer') {
      // If staff had asked for more info on an escalation, the customer's
      // answer sends the escalation back to the review queue.
      const reopened = await escalationRepository.reopenInfoRequested(ticketId, client);
      const nextStatus = reopened ? 'escalated' : ticket.assignedTo ? 'in_progress' : 'open';
      await ticketRepository.update(ticketId, { status: nextStatus }, client);
    } else {
      await ticketRepository.touch(ticketId, client);
    }

    if (ticket.assignedTo) {
      await notificationService.notify(
        ticket.assignedTo,
        { type: 'ticket.customer_replied', title: `Customer replied on ${ticket.ticketNumber}`,
          body: content.slice(0, 140), link: `/admin/tickets/${ticketId}` },
        client
      );
    }
    return created;
  });

  return messageService.toCustomerView(message);
}

// =====================================================================
// Staff operations
// =====================================================================

async function listTicketsForStaff(staffUserId, filters) {
  const { page, limit, ...rest } = filters;
  const { items, total } = await ticketRepository.listAll({
    ...rest, limit, offset: (page - 1) * limit, currentUserId: staffUserId,
  });
  return { items, pagination: toPagination(page, limit, total) };
}

async function getTicketForStaff(ticketId) {
  const ticket = await ticketRepository.findById(ticketId);
  if (!ticket) throw ticketNotFound();

  const [messages, notes, refunds, escalations, order] = await Promise.all([
    messageService.listForStaff(ticket.id),
    noteRepository.listByTicket(ticket.id),
    refundRepository.listByTicket(ticket.id),
    escalationRepository.listByTicket(ticket.id),
    ticket.orderId ? orderService.getOrderForStaff(ticket.orderId) : null,
  ]);

  // The UI offers exactly the transitions the backend will accept.
  const allowedStatuses = ticket.hasOpenEscalation ? [] : ALLOWED_TRANSITIONS[ticket.status];
  return { ...ticket, allowedStatuses, order, messages, notes, refunds, escalations };
}

async function assertValidAssignee(assigneeId) {
  if (assigneeId === null) return;
  const user = await userRepository.findById(assigneeId);
  if (!user || !user.isActive || !isStaff(user.role)) {
    throw AppError.unprocessable('Tickets can only be assigned to an active support agent or admin', 'INVALID_ASSIGNEE');
  }
}

/** PATCH status / priority / assignedTo with transition rules, audit and notifications. */
async function updateTicket(staffUser, ticketId, changes, context) {
  if (changes.assignedTo !== undefined) await assertValidAssignee(changes.assignedTo);

  await withTransaction(async (client) => {
    const ticket = await ticketRepository.findByIdForUpdate(ticketId, client);
    if (!ticket) throw ticketNotFound();

    const fields = {};
    const statusChanged = changes.status !== undefined && changes.status !== ticket.status;

    if (statusChanged) {
      if (changes.status === 'escalated') {
        throw AppError.unprocessable('Tickets are escalated through the escalation workflow, not by status change', 'INVALID_STATUS_TRANSITION');
      }
      if (!ALLOWED_TRANSITIONS[ticket.status].includes(changes.status)) {
        throw AppError.unprocessable(
          `Cannot change status from "${ticket.status}" to "${changes.status}"`,
          'INVALID_STATUS_TRANSITION'
        );
      }
      if (await escalationRepository.hasOpenForTicket(ticketId, client)) {
        throw AppError.conflict('This ticket has an open escalation. Decide the escalation first.', 'ESCALATION_PENDING');
      }
      fields.status = changes.status;
      if (['resolved', 'closed'].includes(changes.status)) fields.resolvedAt = ticket.resolvedAt || new Date();
      else fields.resolvedAt = null;
    }
    if (changes.priority !== undefined && changes.priority !== ticket.priority) fields.priority = changes.priority;
    if (changes.assignedTo !== undefined && changes.assignedTo !== ticket.assignedTo) fields.assignedTo = changes.assignedTo;

    if (Object.keys(fields).length === 0) return; // nothing actually changed

    await ticketRepository.update(ticketId, fields, client);

    if (statusChanged) {
      await messageService.addMessage(
        { ticketId, senderType: 'system', content: `Status changed to "${STATUS_LABELS[changes.status]}".`,
          metadata: { ticketStatus: changes.status } },
        client
      );
      if (['resolved', 'awaiting_customer', 'closed'].includes(changes.status)) {
        await notificationService.notify(
          ticket.customerId,
          { type: 'ticket.status_changed', title: `Ticket ${ticket.ticketNumber}: ${STATUS_LABELS[changes.status]}`,
            body: ticket.subject, link: `/tickets/${ticketId}` },
          client
        );
      }
    }
    if (fields.assignedTo && fields.assignedTo !== staffUser.id) {
      await notificationService.notify(
        fields.assignedTo,
        { type: 'ticket.assigned', title: `${ticket.ticketNumber} was assigned to you`, body: ticket.subject,
          link: `/admin/tickets/${ticketId}` },
        client
      );
    }

    const before = {};
    for (const key of Object.keys(fields)) before[key] = ticket[key] ?? null;
    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: 'ticket.updated', entityType: 'ticket', entityId: ticketId,
        metadata: { before, after: fields } },
      context,
      client
    );
  });

  return getTicketForStaff(ticketId);
}

/** Agent reply visible to the customer. Unassigned tickets are assigned to the replying agent. */
async function addAgentMessage(staffUser, ticketId, { content, awaitingCustomer }) {
  const message = await withTransaction(async (client) => {
    const ticket = await ticketRepository.findByIdForUpdate(ticketId, client);
    if (!ticket) throw ticketNotFound();
    if (ticket.status === 'closed') throw ticketClosed();

    const created = await messageService.addMessage(
      { ticketId, senderType: 'agent', senderId: staffUser.id, content },
      client
    );

    const fields = {};
    if (!ticket.assignedTo) fields.assignedTo = staffUser.id;
    // An escalated ticket stays escalated until the escalation is decided.
    if (ticket.status !== 'escalated') {
      const next = awaitingCustomer ? 'awaiting_customer' : 'in_progress';
      if (next !== ticket.status) {
        fields.status = next;
        fields.resolvedAt = null;
      }
    }
    if (Object.keys(fields).length) await ticketRepository.update(ticketId, fields, client);
    else await ticketRepository.touch(ticketId, client);

    await notificationService.notify(
      ticket.customerId,
      { type: 'ticket.agent_replied', title: `New reply on ${ticket.ticketNumber}`, body: content.slice(0, 140),
        link: `/tickets/${ticketId}` },
      client
    );
    return created;
  });

  return message;
}

async function addInternalNote(staffUser, ticketId, { body }, context) {
  const ticket = await ticketRepository.findById(ticketId);
  if (!ticket) throw ticketNotFound();

  return withTransaction(async (client) => {
    const note = await noteRepository.create({ ticketId, authorId: staffUser.id, body }, client);
    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: 'note.created', entityType: 'ticket', entityId: ticketId,
        metadata: { noteId: note.id } },
      context,
      client
    );
    return note;
  });
}

async function listInternalNotes(ticketId) {
  const ticket = await ticketRepository.findById(ticketId);
  if (!ticket) throw ticketNotFound();
  return noteRepository.listByTicket(ticketId);
}

async function getDashboardStats() {
  return ticketRepository.getStats();
}

async function listStaff() {
  return userRepository.listActiveStaff();
}

module.exports = {
  ALLOWED_TRANSITIONS,
  createTicket, listCustomerTickets, getCustomerTicket, listCustomerMessages, addCustomerMessage,
  listTicketsForStaff, getTicketForStaff, updateTicket, addAgentMessage, addInternalNote, listInternalNotes,
  getDashboardStats, listStaff,
};
