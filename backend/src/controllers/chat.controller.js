const chatService = require('../services/chat.service');
const chatActionService = require('../services/chatAction.service');
const feedbackService = require('../services/feedback.service');
const ticketService = require('../services/ticket.service');
const { toErrorResponse } = require('../middleware/errorHandler');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

// ---------------- Classic JSON endpoints ----------------

async function sendMessage(req, res) {
  const result = await chatService.sendMessage({
    customerId: req.user.id, // identity from the session, never from the body
    ticketId: req.validated.params.id,
    content: req.validated.body.message,
    provider: req.app.locals.llmProvider,
    context: contextOf(req),
  });
  res.status(200).json(result);
}

async function startConversation(req, res) {
  const result = await chatService.startConversation({
    customerId: req.user.id,
    message: req.validated.body.message,
    orderRef: req.validated.body.orderRef,
    provider: req.app.locals.llmProvider,
    context: contextOf(req),
  });
  res.status(201).json(result);
}

// ---------------- Streaming (Server-Sent Events) ----------------
//
// event: status → { text: "Checking your order…" }   (live progress)
// event: done   → { handledBy, aiAvailable, ticket }  (same body as the JSON endpoints)
// event: error  → { error: { code, message, requestId } }

function openEventStream(res) {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // tell nginx not to buffer (Phase 14)
  });
  res.flushHeaders();
  return (event, data) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

async function stream(req, res, run) {
  const send = openEventStream(res);
  try {
    const result = await run((text) => send('status', { text }));
    send('done', result);
  } catch (err) {
    send('error', toErrorResponse(err, req).body);
  } finally {
    res.end();
  }
}

function streamMessage(req, res) {
  return stream(req, res, (onProgress) =>
    chatService.sendMessage({
      customerId: req.user.id, ticketId: req.validated.params.id, content: req.validated.body.message,
      provider: req.app.locals.llmProvider, context: contextOf(req), onProgress,
    })
  );
}

function streamStart(req, res) {
  return stream(req, res, (onProgress) =>
    chatService.startConversation({
      customerId: req.user.id, message: req.validated.body.message, orderRef: req.validated.body.orderRef,
      provider: req.app.locals.llmProvider, context: contextOf(req), onProgress,
    })
  );
}

// ---------------- Confirm / cancel / human / feedback ----------------

async function confirmAction(req, res) {
  const { id, actionId } = req.validated.params;
  const outcome = await chatActionService.confirm(req.user.id, id, actionId, contextOf(req));
  res.status(200).json({ outcome, ticket: await ticketService.getCustomerTicket(req.user.id, id) });
}

async function cancelAction(req, res) {
  const { id, actionId } = req.validated.params;
  await chatActionService.cancel(req.user.id, id, actionId, contextOf(req));
  res.status(200).json({ ticket: await ticketService.getCustomerTicket(req.user.id, id) });
}

async function requestHuman(req, res) {
  res.status(200).json(await chatService.requestHuman({ customerId: req.user.id, ticketId: req.validated.params.id, context: contextOf(req) }));
}

async function rateMessage(req, res) {
  const { id, messageId } = req.validated.params;
  res.status(200).json({ feedback: await feedbackService.rateMessage(req.user.id, id, messageId, req.validated.body) });
}

async function getAiQuality(req, res) {
  res.status(200).json(await feedbackService.getAiQualityReport(req.validated.query));
}

module.exports = {
  sendMessage, startConversation, streamMessage, streamStart, confirmAction, cancelAction, requestHuman, rateMessage, getAiQuality,
};
