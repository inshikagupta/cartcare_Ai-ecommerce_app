const config = require('../config/env');
const logger = require('../config/logger');
const AppError = require('../utils/AppError');
const ticketRepository = require('../repositories/ticket.repository');
const messageRepository = require('../repositories/message.repository');
const ticketService = require('./ticket.service');
const escalationService = require('./escalation.service');
const { withTransaction } = require('../db/transaction');
const messageService = require('./message.service');
const auditService = require('./audit.service');
const { runAgent } = require('../ai/agent');
const { buildSystemInstruction } = require('../ai/systemPrompt');
const { detectPromptInjection, extractOrderNumbers, verifyReply, factualSummary, limitLength } = require('../ai/guardrails');

const MAX_HISTORY_MESSAGES = 30;
const MAX_STORED_RESULT_CHARS = 8000;

const AI_UNAVAILABLE_MESSAGE =
  'Our virtual assistant is temporarily unavailable. Your message has been saved and any updates to your orders or refunds are shown in this conversation. Please try again in a few minutes, or ask for a support specialist.';

/**
 * Who answers the next customer message?
 *  AI:    open / resolved tickets, or in_progress tickets nobody has picked up.
 *  Human: escalated, awaiting_customer (a human asked a question), or a
 *         ticket a specialist is working on. The AI never talks over a human.
 */
function isAiHandled(ticket) {
  return ['open', 'resolved'].includes(ticket.status) || (ticket.status === 'in_progress' && !ticket.assignedTo);
}

/**
 * Stored messages → Gemini contents. Only customer text is a real "user"
 * turn; agent and system messages are clearly labelled notes. Consecutive
 * same-role entries are merged (Gemini expects alternating roles).
 */
function toModelHistory(messages) {
  const contents = [];
  for (const m of messages) {
    let role;
    let text;
    if (m.senderType === 'customer') [role, text] = ['user', m.content];
    else if (m.senderType === 'ai') [role, text] = ['model', m.content];
    else if (m.senderType === 'agent') [role, text] = ['user', `[Support agent ${m.senderName || ''}]: ${m.content}`];
    else if (m.senderType === 'system') [role, text] = ['user', `[System notice]: ${m.content}`];
    else continue; // tool records are not replayed; the model can call tools again

    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text });
    else contents.push({ role, parts: [{ text }] });
  }
  while (contents.length && contents[0].role !== 'user') contents.shift();
  return contents;
}

function truncateForStorage(value) {
  const json = JSON.stringify(value ?? null);
  return json.length <= MAX_STORED_RESULT_CHARS ? value : { truncated: true, preview: json.slice(0, MAX_STORED_RESULT_CHARS) };
}

/** Persists an internal record of each tool call (visible to staff only). */
async function saveToolRecord(ticketId, { name, args, result }) {
  const outcome = result.ok ? 'ok' : `error ${result.error.code}`;
  await messageService.addMessage({
    ticketId,
    senderType: 'tool',
    content: `${name}(${JSON.stringify(args ?? {}).slice(0, 300)}) → ${outcome}`,
    metadata: {
      tool: name,
      args: truncateForStorage(args),
      ok: result.ok,
      ...(result.ok ? {} : { errorCode: result.error.code }),
      result: truncateForStorage(result),
    },
  });
}

/** Status indicators the chat UI can show next to the AI reply. */
function replyMetadata(toolResults) {
  const metadata = { toolsUsed: toolResults.map((t) => t.name) };
  // Orders the AI looked up → shown as order cards under the reply.
  const orderNumbers = [...new Set(toolResults.filter((t) => t.name === 'get_order_details' && t.result.ok).map((t) => t.result.data.orderNumber))];
  if (orderNumbers.length) metadata.orderNumbers = orderNumbers.slice(0, 3);
  // A refund proposal → Confirm / Cancel card under the reply.
  const refund = [...toolResults].reverse().find((t) => t.name === 'process_refund' && t.result.ok);
  if (refund) Object.assign(metadata, { actionId: refund.result.data.actionId, amountPaise: refund.result.data.amountPaise });
  const escalation = toolResults.find((t) => t.name === 'escalate_to_human' && t.result.ok);
  if (escalation) Object.assign(metadata, { escalationId: escalation.result.data.escalationId, ticketStatus: 'escalated' });
  return metadata;
}

/** Runs the agent for the latest customer message on a ticket and stores the reply. */
// Live progress shown to the customer while the assistant works (streaming).
const TOOL_PROGRESS = {
  get_order_details: 'Checking your order…',
  search_return_policy: 'Looking up the return policy…',
  process_refund: 'Checking refund eligibility…',
  escalate_to_human: 'Connecting you with a specialist…',
};

async function respondWithAi({ customerId, ticketId, provider, context, injectionSuspected, onProgress }) {
  const ticket = await ticketRepository.findByIdForCustomer(ticketId, customerId);
  const messages = await messageRepository.listByTicket(ticketId, { includeToolMessages: false });
  const customerTexts = messages.filter((m) => m.senderType === 'customer').map((m) => m.content);

  const toolContext = {
    customerId, // from the authenticated session — the ONLY identity tools ever use
    ticket: { id: ticket.id, ticketNumber: ticket.ticketNumber, orderId: ticket.orderId, orderNumber: ticket.orderNumber },
    referencedOrderNumbers: extractOrderNumbers(customerTexts),
    requestContext: context,
  };

  let result;
  try {
    if (onProgress) onProgress('Reading your message…');
    result = await runAgent({
      provider,
      systemInstruction: buildSystemInstruction({
        now: new Date(), ticketNumber: ticket.ticketNumber, linkedOrderNumber: ticket.orderNumber, injectionSuspected,
      }),
      history: toModelHistory(messages.slice(-MAX_HISTORY_MESSAGES)),
      toolContext,
      maxIterations: config.ai.maxToolIterations,
      onToolResult: (record) => saveToolRecord(ticketId, record),
      onToolStart: (name) => onProgress && onProgress(TOOL_PROGRESS[name] || 'Working on it…'),
    });
  } catch (err) {
    // LLM outage: never pretend, never lose the customer's message.
    logger.error({ err: { message: err.message, status: err.status }, ticketId }, 'AI agent failed');
    await messageService.addMessage({ ticketId, senderType: 'system', content: AI_UNAVAILABLE_MESSAGE, metadata: { aiUnavailable: true } });
    await auditService.record(
      { actorType: 'system', action: 'ai.unavailable', entityType: 'ticket', entityId: ticketId, metadata: { provider: provider.name } },
      context
    );
    return { aiAvailable: false };
  }

  let text = result.text;
  let correction = null;
  if (result.exhausted || !text) {
    text = factualSummary(result.toolResults);
    correction = result.exhausted ? 'max_iterations_reached' : 'empty_reply';
  }

  const ticketAfter = await ticketRepository.findById(ticketId);
  const verdict = verifyReply(text, result.toolResults, { ticketEscalated: ticketAfter.status === 'escalated' });
  if (verdict.corrected) correction = verdict.reason;

  await messageService.addMessage({
    ticketId,
    senderType: 'ai',
    content: limitLength(verdict.text),
    metadata: {
      ...replyMetadata(result.toolResults),
      ...(correction ? { replyCorrected: correction } : {}),
      // Staff-only (not in CUSTOMER_VISIBLE_METADATA): what the model wrote before the guardrail replaced it.
      ...(verdict.corrected ? { originalReply: limitLength(text) } : {}),
    },
  });
  await ticketRepository.touch(ticketId);

  if (correction) {
    logger.warn({ ticketId, correction }, 'AI reply replaced by guardrail');
    await auditService.record(
      { actorType: 'ai', action: 'ai.reply_corrected', entityType: 'ticket', entityId: ticketId, metadata: { reason: correction } },
      context
    );
  }
  return { aiAvailable: true };
}

async function flagInjection(customerId, ticketId, content, context) {
  const injection = detectPromptInjection(content);
  if (injection.flagged) {
    await auditService.record(
      { actorId: customerId, actorType: 'user', action: 'ai.prompt_injection_suspected', entityType: 'ticket', entityId: ticketId,
        metadata: { patterns: injection.patterns } },
      context
    );
  }
  return injection;
}

/**
 * POST /api/tickets/:id/chat — customer message on an existing ticket.
 * The message is saved FIRST (committed), so it survives any AI failure.
 */
async function sendMessage({ customerId, ticketId, content, provider, context, onProgress }) {
  const ticket = await ticketRepository.findByIdForCustomer(ticketId, customerId);
  if (!ticket) throw AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');

  const aiHandled = isAiHandled(ticket);
  const injection = detectPromptInjection(content);
  await ticketService.addCustomerMessage(customerId, ticketId, content, {
    metadata: injection.flagged ? { injectionSuspected: true, injectionPatterns: injection.patterns } : {},
  });
  await flagInjection(customerId, ticketId, content, context);

  let aiAvailable = null;
  if (aiHandled) {
    ({ aiAvailable } = await respondWithAi({ customerId, ticketId, provider, context, injectionSuspected: injection.flagged, onProgress }));
  }

  return {
    handledBy: aiHandled ? 'ai' : 'human',
    aiAvailable,
    ticket: await ticketService.getCustomerTicket(customerId, ticketId),
  };
}

/** POST /api/chat — start a new AI conversation (creates a general ticket). */
async function startConversation({ customerId, message, orderRef, provider, context, onProgress }) {
  const subject = message.length > 80 ? `${message.slice(0, 77)}…` : message;
  const injection = detectPromptInjection(message);
  const created = await ticketService.createTicket(
    customerId, { subject, description: message, category: 'general', orderRef }, context,
    { messageMetadata: injection.flagged ? { injectionSuspected: true, injectionPatterns: injection.patterns } : {} }
  );
  await flagInjection(customerId, created.id, message, context);
  const { aiAvailable } = await respondWithAi({
    customerId, ticketId: created.id, provider, context, injectionSuspected: injection.flagged, onProgress,
  });
  return { handledBy: 'ai', aiAvailable, ticket: await ticketService.getCustomerTicket(customerId, created.id) };
}

/**
 * "Talk to a human" button: escalates the ticket directly (no AI involved),
 * so it works even during an AI outage. Idempotent: an already-open
 * escalation is reused.
 */
async function requestHuman({ customerId, ticketId, context }) {
  const ticket = await ticketRepository.findByIdForCustomer(ticketId, customerId);
  if (!ticket) throw AppError.notFound('Ticket not found', 'TICKET_NOT_FOUND');
  if (ticket.status === 'closed') throw AppError.conflict('This ticket is closed. Please create a new ticket.', 'TICKET_CLOSED');

  const messages = await messageRepository.listByTicket(ticketId, { includeToolMessages: false });
  const lastCustomer = [...messages].reverse().find((m) => m.senderType === 'customer');
  await withTransaction((client) =>
    escalationService.createEscalation(
      {
        ticketId,
        summary: `Customer pressed "Talk to a human".${ticket.orderNumber ? ` Order: ${ticket.orderNumber}.` : ''}${lastCustomer ? ` Last message: "${lastCustomer.content.slice(0, 300)}"` : ''}`,
        reason: 'customer_request',
        priority: 'medium',
        createdByType: 'system',
        actorId: customerId,
        customerMessage: 'You asked for a person — a support specialist will join this conversation shortly. You can keep adding details here.',
      },
      context,
      client
    )
  );
  return { handledBy: 'human', ticket: await ticketService.getCustomerTicket(customerId, ticketId) };
}

module.exports = { sendMessage, startConversation, requestHuman, isAiHandled, toModelHistory, TOOL_PROGRESS };
