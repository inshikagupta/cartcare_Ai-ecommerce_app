const { pool } = require('../db/pool');
const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/transaction');
const escalationRepository = require('../repositories/escalation.repository');
const ticketRepository = require('../repositories/ticket.repository');
const noteRepository = require('../repositories/note.repository');
const messageService = require('./message.service');
const notificationService = require('./notification.service');
const auditService = require('./audit.service');
const orderService = require('./order.service');

const PRIORITY_RANK = { low: 0, medium: 1, high: 2, urgent: 3 };
const toPagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const escalationNotFound = () => AppError.notFound('Escalation not found', 'ESCALATION_NOT_FOUND');
const actorTypeFor = (createdByType) => (createdByType === 'agent' ? 'user' : createdByType);

/**
 * Creates an escalation for a ticket (MUST run inside the caller's transaction).
 * Idempotent per ticket: if an open escalation already exists it is reused
 * (and linked to the refund if it had none), so repeated AI calls to
 * escalate_to_human cannot flood the review queue.
 *
 * Side effects: ticket → 'escalated', priority raised if needed, customer-
 * visible system message, audit event.
 */
async function createEscalation(
  { ticketId, refundId = null, summary, reason, priority = 'medium', createdByType, actorId = null, customerMessage },
  context,
  client
) {
  const ticket = await ticketRepository.findByIdForUpdate(ticketId, client);
  if (!ticket) throw AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');

  const existing = await escalationRepository.findOpenByTicket(ticketId, client);
  if (existing) {
    if (refundId && !existing.refundId) {
      await escalationRepository.update(existing.id, { refundId, summary: `${existing.summary}\n\n${summary}` }, client);
    }
    return { escalation: { ...existing, refundId: existing.refundId || refundId }, created: false };
  }

  const escalation = await escalationRepository.create(
    { ticketId, refundId, summary, reason, priority, createdByType },
    client
  );

  const ticketFields = { status: 'escalated', resolvedAt: null };
  if (PRIORITY_RANK[priority] > PRIORITY_RANK[ticket.priority]) ticketFields.priority = priority;
  await ticketRepository.update(ticketId, ticketFields, client);

  await messageService.addMessage(
    {
      ticketId,
      senderType: 'system',
      content: customerMessage || 'Your request has been escalated to a support specialist, who will review it shortly.',
      metadata: { escalationId: escalation.id, ticketStatus: 'escalated', ...(refundId ? { refundId } : {}) },
    },
    client
  );

  await auditService.record(
    { actorId, actorType: actorTypeFor(createdByType), action: 'escalation.created', entityType: 'escalation',
      entityId: escalation.id, metadata: { ticketNumber: ticket.ticketNumber, reason, priority, refundId } },
    context,
    client
  );

  return { escalation, created: true };
}

/**
 * Marks the escalation linked to a refund as decided (inside the caller's
 * transaction). Used by refund approval/rejection.
 */
async function resolveForRefund(refundId, { staffUserId, decision, note }, context, client) {
  const escalation = await escalationRepository.findByRefundId(refundId, client);
  if (!escalation || escalation.status === 'resolved') return null;

  await escalationRepository.update(
    escalation.id,
    { status: 'resolved', decision, decisionNote: note || null, decidedBy: staffUserId, decidedAt: new Date() },
    client
  );
  await auditService.record(
    { actorId: staffUserId, actorType: 'user', action: 'escalation.resolved', entityType: 'escalation',
      entityId: escalation.id, metadata: { decision, refundId } },
    context,
    client
  );
  return escalation;
}

/** "Request more information" — the customer is asked a question; the escalation waits. */
async function requestInfo(staffUser, escalationId, { note }, context) {
  await withTransaction(async (client) => {
    const escalation = await escalationRepository.findByIdForUpdate(escalationId, client);
    if (!escalation) throw escalationNotFound();
    if (escalation.status === 'resolved') {
      throw AppError.conflict('This escalation has already been decided', 'ESCALATION_ALREADY_RESOLVED');
    }
    const ticket = await ticketRepository.findByIdForUpdate(escalation.ticketId, client);

    await escalationRepository.update(
      escalationId,
      { status: 'info_requested', decision: 'info_requested', decisionNote: note, decidedBy: staffUser.id, decidedAt: new Date() },
      client
    );
    await ticketRepository.update(
      ticket.id,
      { status: 'awaiting_customer', ...(ticket.assignedTo ? {} : { assignedTo: staffUser.id }) },
      client
    );
    // The question is sent to the customer as a normal agent message.
    await messageService.addMessage({ ticketId: ticket.id, senderType: 'agent', senderId: staffUser.id, content: note }, client);
    await notificationService.notify(
      ticket.customerId,
      { type: 'escalation.info_requested', title: `More information needed on ${ticket.ticketNumber}`,
        body: note.slice(0, 140), link: `/tickets/${ticket.id}` },
      client
    );
    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: 'escalation.info_requested', entityType: 'escalation',
        entityId: escalationId, metadata: { ticketNumber: ticket.ticketNumber } },
      context,
      client
    );
  });
  return getEscalation(escalationId);
}

/** Approve/reject an escalation that has NO refund attached (e.g. a general AI hand-off). */
async function resolveGeneral(staffUser, escalationId, { decision, note }, context) {
  await withTransaction(async (client) => {
    const escalation = await escalationRepository.findByIdForUpdate(escalationId, client);
    if (!escalation) throw escalationNotFound();
    if (escalation.status === 'resolved') {
      throw AppError.conflict('This escalation has already been decided', 'ESCALATION_ALREADY_RESOLVED');
    }
    const ticket = await ticketRepository.findByIdForUpdate(escalation.ticketId, client);

    await escalationRepository.update(
      escalationId,
      { status: 'resolved', decision, decisionNote: note || null, decidedBy: staffUser.id, decidedAt: new Date() },
      client
    );
    // A human now owns the conversation.
    await ticketRepository.update(
      ticket.id,
      { status: 'in_progress', ...(ticket.assignedTo ? {} : { assignedTo: staffUser.id }) },
      client
    );
    await messageService.addMessage(
      { ticketId: ticket.id, senderType: 'system', content: 'A support specialist has reviewed your request and is now handling this ticket.',
        metadata: { escalationId, ticketStatus: 'in_progress' } },
      client
    );
    if (note) await noteRepository.create({ ticketId: ticket.id, escalationId, authorId: staffUser.id, body: note }, client);
    await auditService.record(
      { actorId: staffUser.id, actorType: 'user', action: 'escalation.resolved', entityType: 'escalation',
        entityId: escalationId, metadata: { decision } },
      context,
      client
    );
  });
  return getEscalation(escalationId);
}

async function listEscalations({ status, priority, reason, page, limit }) {
  const { items, total } = await escalationRepository.list({ status, priority, reason, limit, offset: (page - 1) * limit });
  return { items, pagination: toPagination(page, limit, total) };
}

async function getEscalation(escalationId, db = pool) {
  const escalation = await escalationRepository.findById(escalationId, db);
  if (!escalation) throw escalationNotFound();
  const order = escalation.orderId ? await orderService.getOrderForStaff(escalation.orderId) : null;
  return { ...escalation, order };
}

module.exports = { createEscalation, resolveForRefund, requestInfo, resolveGeneral, listEscalations, getEscalation };
