const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { MockProvider } = require('../../src/ai/providers/mockProvider');
const { verifyReply } = require('../../src/ai/guardrails');
const { BASE_INSTRUCTIONS } = require('../../src/ai/systemPrompt');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { createOrder } = require('../helpers/orders');

const app = createApp({ llmProvider: new MockProvider() });
let customer;
let session;
let otherSession;
let agentSession;

beforeAll(async () => {
  await truncateAll();
  customer = await createUser({ name: 'Ira' });
  const [other, agent] = await Promise.all([createUser(), createUser({ role: 'agent' })]);
  [session, otherSession, agentSession] = await Promise.all([loginAs(app, customer), loginAs(app, other), loginAs(app, agent)]);
  await createOrder({ customerId: customer.id, orderNumber: 'ORD-70001', deliveredDaysAgo: 2, items: [{ category: 'apparel', unitPricePaise: 120000 }] });
});

afterAll(async () => {
  await closePool();
});

/** Parses a text/event-stream body into [{ event, data }]. */
const parseSse = (text) =>
  text.trim().split('\n\n').map((block) => {
    const event = block.match(/^event: (.+)$/m)[1];
    const data = JSON.parse(block.match(/^data: (.+)$/m)[1]);
    return { event, data };
  });

describe('Streaming chat (Server-Sent Events)', () => {
  it('streams live progress, then the final conversation', async () => {
    const res = await session.post('/api/chat/stream').send({ message: 'Where is my order ORD-70001?' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    const events = parseSse(res.text);
    expect(events.filter((e) => e.event === 'status').map((e) => e.data.text)).toEqual(['Reading your message…', 'Checking your order…']);
    const done = events.at(-1);
    expect(done.event).toBe('done');
    expect(done.data.ticket.messages.at(-1)).toMatchObject({ senderType: 'ai', metadata: { orderNumbers: ['ORD-70001'] } });
  });

  it('errors arrive as an SSE error event with the usual error shape', async () => {
    const res = await session.post('/api/tickets/00000000-0000-4000-8000-000000000000/chat/stream').send({ message: 'hi' });
    const [event] = parseSse(res.text);
    expect(event).toMatchObject({ event: 'error', data: { error: { code: 'TICKET_NOT_FOUND' } } });
  });

  it('validation errors are normal JSON 400s (before the stream opens)', async () => {
    const res = await session.post('/api/chat/stream').send({ message: '' });
    expect(res.status).toBe(400);
  });
});

describe('"Talk to a human" button', () => {
  it('escalates without the AI, is idempotent, and hands the ticket to humans', async () => {
    const started = await session.post('/api/chat').send({ message: 'My kurta ORD-70001 has a tear' });
    const ticketId = started.body.ticket.id;

    const first = await session.post(`/api/tickets/${ticketId}/escalate`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ handledBy: 'human', ticket: { status: 'escalated', hasOpenEscalation: true } });
    expect(first.body.ticket.messages.at(-1).content).toMatch(/support specialist will join/);

    await session.post(`/api/tickets/${ticketId}/escalate`).expect(200);
    const { rows } = await query(`SELECT reason, summary FROM escalations WHERE ticket_id = $1`, [ticketId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: 'customer_request' });
    expect(rows[0].summary).toMatch(/Talk to a human/);

    expect((await otherSession.post(`/api/tickets/${ticketId}/escalate`)).status).toBe(404);
    const reply = await session.post(`/api/tickets/${ticketId}/chat`).send({ message: 'Hello?' });
    expect(reply.body.handledBy).toBe('human');
  });
});

describe('👍/👎 feedback and the AI-quality report', () => {
  let ticketId;
  let aiMessageId;
  let customerMessageId;

  beforeAll(async () => {
    const res = await session.post('/api/chat').send({ message: 'What is the return policy for books?' });
    ticketId = res.body.ticket.id;
    aiMessageId = res.body.ticket.messages.find((m) => m.senderType === 'ai').id;
    customerMessageId = res.body.ticket.messages.find((m) => m.senderType === 'customer').id;
  });

  it('customer rates an AI reply (and can change it); the rating appears in the conversation', async () => {
    await session.post(`/api/tickets/${ticketId}/messages/${aiMessageId}/feedback`).send({ rating: 'up' }).expect(200);
    const changed = await session.post(`/api/tickets/${ticketId}/messages/${aiMessageId}/feedback`).send({ rating: 'down', comment: 'Did not answer my question' });
    expect(changed.body.feedback).toMatchObject({ rating: 'down', comment: 'Did not answer my question' });

    const { body } = await session.get(`/api/tickets/${ticketId}`);
    expect(body.ticket.messages.find((m) => m.id === aiMessageId).feedback).toBe('down');
  });

  it('only AI messages on your OWN ticket can be rated', async () => {
    expect((await session.post(`/api/tickets/${ticketId}/messages/${customerMessageId}/feedback`).send({ rating: 'up' })).status).toBe(404);
    expect((await otherSession.post(`/api/tickets/${ticketId}/messages/${aiMessageId}/feedback`).send({ rating: 'up' })).status).toBe(404);
    expect((await session.post(`/api/tickets/${ticketId}/messages/${aiMessageId}/feedback`).send({ rating: 'meh' })).status).toBe(400);
  });

  it('staff see AI quality stats and recent 👎 replies; customers cannot', async () => {
    expect((await session.get('/api/admin/ai-quality')).status).toBe(403);
    const res = await agentSession.get('/api/admin/ai-quality?days=7');
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ thumbsDown: 1, thumbsUp: 0, satisfactionPercent: 0 });
    expect(res.body.summary.aiReplies).toBeGreaterThan(0);
    expect(res.body.recentNegative[0]).toMatchObject({ messageId: aiMessageId, comment: 'Did not answer my question', ticketId });
  });
});

describe('Language support', () => {
  it('the system prompt asks for replies in English, Hindi or Hinglish', () => {
    expect(BASE_INSTRUCTIONS).toMatch(/Hindi \(Devanagari\) or Hinglish/);
  });

  it('Hindi / Hinglish success claims are also caught by the guardrail', () => {
    expect(verifyReply('Aapka refund ho gaya hai!', []).corrected).toBe(true);
    expect(verifyReply('आपका रिफंड हो गया है।', []).corrected).toBe(true);
    expect(verifyReply('Kripya Confirm button dabaiye.', []).corrected).toBe(false);
    // Future tense ("will be processed after you confirm") is not a claim.
    expect(verifyReply('Aapka refund process ho jayega jab aap Confirm dabayenge.', []).corrected).toBe(false);
    expect(verifyReply('आपका रिफंड प्रोसेस होगा जब आप Confirm दबाएँगे।', []).corrected).toBe(false);
    expect(verifyReply('Refund process kar diya hai.', []).corrected).toBe(true);
  });
});
