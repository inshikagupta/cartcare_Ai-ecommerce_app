/**
 * Builds the OpenAPI 3.0 description of the API.
 *
 * Request parameters and bodies are generated from the SAME Zod schemas the
 * routes validate with, so the docs cannot drift from what the API accepts.
 * tests/unit/openapi.test.js fails if a route is added without being listed
 * here. Served at GET /api/docs (Swagger UI) and GET /api/docs/openapi.json;
 * `npm run docs:export` writes ../docs/openapi.json for Postman/Insomnia.
 */
const { z } = require('zod');

const auth = require('../validators/auth.schemas');
const order = require('../validators/order.schemas');
const ticket = require('../validators/ticket.schemas');
const refund = require('../validators/refund.schemas');
const chat = require('../validators/chat.schemas');
const policy = require('../validators/policy.schemas');
const product = require('../validators/product.schemas');
const notification = require('../validators/notification.schemas');
const escalation = require('../validators/escalation.schemas');
const user = require('../validators/user.schemas');
const audit = require('../validators/audit.schemas');
const { idParamSchema } = require('../validators/common.schemas');

// ---------- Zod → JSON Schema ----------

const toJson = (schema, io) =>
  z.toJSONSchema(schema, { io, target: 'openapi-3.0', unrepresentable: 'any' });

/**
 * Input mode keeps defaults optional; output mode keeps the length/format
 * limits that sit behind a .transform().pipe(). Combine the two: constraints
 * from the output schema, `required` and defaults from the input schema.
 */
function schemaFor(zodSchema) {
  const input = toJson(zodSchema, 'input');
  const output = toJson(zodSchema, 'output');
  if (input.type !== 'object' || !output.properties) return input;
  const properties = {};
  for (const [key, inProp] of Object.entries(input.properties || {})) {
    const outProp = output.properties[key] || {};
    properties[key] = { ...inProp, ...outProp };
    if ('default' in inProp) properties[key].default = inProp.default;
    else delete properties[key].default;
  }
  const result = { ...input, properties };
  if (!input.required?.length) delete result.required;
  return result;
}

/** Turns a Zod object schema for params/query/headers into OpenAPI parameters. */
function parametersFrom(zodSchema, location) {
  const json = schemaFor(zodSchema);
  const required = new Set(json.required || []);
  return Object.entries(json.properties || {}).map(([name, schema]) => ({
    name: location === 'header' ? 'Idempotency-Key' : name,
    in: location,
    required: location === 'path' || required.has(name),
    schema,
  }));
}

// ---------- Shared pieces ----------

const errorResponse = (description) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

const COMMON_ERRORS = {
  400: errorResponse('Validation failed (`VALIDATION_ERROR`) or the body is not valid JSON'),
  401: errorResponse('Not signed in, or the session expired'),
  403: errorResponse('Signed in, but this role is not allowed'),
  404: errorResponse('Not found, or it belongs to someone else (the API never says which)'),
  429: errorResponse('Rate limit exceeded'),
  500: errorResponse('Unexpected server error (details are logged, never returned)'),
};

const PUBLIC_ERRORS = { 400: COMMON_ERRORS[400], 404: COMMON_ERRORS[404], 429: COMMON_ERRORS[429], 500: COMMON_ERRORS[500] };

/** A JSON success response whose body has the given top-level keys. */
const ok = (description, keys) => ({
  description,
  content: {
    'application/json': {
      schema: keys === 'list'
        ? { $ref: '#/components/schemas/PaginatedList' }
        : { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'object' }])) },
    },
  },
});

const SSE = {
  description:
    'Server-Sent Events. `status` events report progress ("Checking your order…"), then one `done` event ' +
    'carries the same body as the JSON endpoint, or one `error` event carries an `Error` body.',
  content: { 'text/event-stream': { schema: { type: 'string' } } },
};

// ---------- Routes ----------
// access: 'public' | 'any' (any signed-in user) | 'customer' | 'staff' (agent or admin) | 'admin'

const ACCESS_TEXT = {
  public: 'No sign-in needed.',
  any: 'Any signed-in user.',
  customer: 'Customers only. Only ever returns the signed-in customer\'s own records.',
  staff: 'Support agents and admins.',
  admin: 'Admins only.',
};

const ROUTES = [
  // Health
  { method: 'get', path: '/health', tag: 'Health', access: 'public', summary: 'Health check (API and database)',
    responses: { 200: ok('API and database are up', ['status', 'checks']), 503: errorResponse('Database is down') } },

  // Auth
  { method: 'post', path: '/auth/register', tag: 'Auth', access: 'public', summary: 'Register a customer account',
    description: 'Always creates a customer. Extra fields such as `role` are rejected.',
    body: auth.registerSchema, success: 201, responses: { 201: ok('Account created and signed in (sets the auth cookie)', ['user']), 409: errorResponse('`EMAIL_TAKEN`') } },
  { method: 'post', path: '/auth/login', tag: 'Auth', access: 'public', summary: 'Sign in',
    description: 'Sets the HttpOnly `access_token` cookie. Use `portal: "staff"` for the staff console; customers cannot sign in there and staff cannot sign in to the store.',
    body: auth.loginSchema, responses: { 200: ok('Signed in (sets the auth cookie)', ['user']), 401: errorResponse('`INVALID_CREDENTIALS`'), 403: errorResponse('`WRONG_PORTAL` or `ACCOUNT_DISABLED`') } },
  { method: 'post', path: '/auth/logout', tag: 'Auth', access: 'public', summary: 'Sign out (clears the cookie)',
    responses: { 204: { description: 'Signed out' } } },
  { method: 'get', path: '/auth/me', tag: 'Auth', access: 'any', summary: 'The signed-in user',
    responses: { 200: ok('Current user', ['user']) } },

  // Products
  { method: 'get', path: '/products', tag: 'Products', access: 'public', summary: 'Browse the catalog (active products)',
    query: product.listProductsQuerySchema, responses: { 200: ok('Page of products', 'list') } },
  { method: 'get', path: '/products/{id}', tag: 'Products', access: 'public', summary: 'One product',
    params: product.productIdParamSchema, responses: { 200: ok('Product', ['product']) } },

  // Orders
  { method: 'get', path: '/orders', tag: 'Orders', access: 'customer', summary: 'My orders',
    query: order.listOrdersQuerySchema, responses: { 200: ok('Page of orders', 'list') } },
  { method: 'post', path: '/orders', tag: 'Orders', access: 'customer', summary: 'Place an order (simulated payment)',
    description: 'Send only product ids and quantities; prices come from the database. Retrying with the same `Idempotency-Key` returns the first order instead of charging twice.',
    headers: refund.idempotencyHeaderSchema, body: order.placeOrderSchema,
    responses: { 201: ok('Order placed', ['order', 'replayed']), 200: ok('Replay of an earlier request with the same key', ['order', 'replayed']), 409: errorResponse('`OUT_OF_STOCK`'), 422: errorResponse('`PRODUCT_UNAVAILABLE`, `QUANTITY_LIMIT`, or the key was reused for a different request') } },
  { method: 'get', path: '/orders/{orderRef}', tag: 'Orders', access: 'customer', summary: 'One of my orders',
    description: '`orderRef` may be `ORD-10001`, `10001` or the order\'s UUID.',
    params: order.orderRefParamSchema, responses: { 200: ok('Order with items, timeline and refundable amounts', ['order']) } },

  // Tickets
  { method: 'get', path: '/tickets', tag: 'Tickets', access: 'customer', summary: 'My support tickets',
    query: ticket.listMyTicketsQuerySchema, responses: { 200: ok('Page of tickets', 'list') } },
  { method: 'post', path: '/tickets', tag: 'Tickets', access: 'customer', summary: 'Create a support ticket',
    description: 'Customers cannot set status, priority or assignee.',
    body: ticket.createTicketSchema, responses: { 201: ok('Ticket created', ['ticket']) } },
  { method: 'get', path: '/tickets/{id}', tag: 'Tickets', access: 'customer', summary: 'One of my tickets',
    params: ticket.ticketIdParamSchema, responses: { 200: ok('Ticket', ['ticket']) } },
  { method: 'get', path: '/tickets/{id}/messages', tag: 'Tickets', access: 'customer', summary: 'Conversation history',
    params: ticket.ticketIdParamSchema, responses: { 200: ok('Messages, oldest first', ['messages']) } },
  { method: 'post', path: '/tickets/{id}/messages', tag: 'Tickets', access: 'customer', summary: 'Reply to support staff (no AI)',
    params: ticket.ticketIdParamSchema, body: ticket.customerMessageSchema, responses: { 201: ok('Message saved', ['message']) } },

  // AI chat
  { method: 'post', path: '/chat', tag: 'AI chat', access: 'customer', summary: 'Start a new AI conversation',
    description: 'Creates a ticket and returns the assistant\'s first reply. Limited per user per minute (`CHAT_RATE_LIMIT_PER_MINUTE`).',
    body: chat.startChatSchema, responses: { 201: ok('Ticket with the conversation so far', ['handledBy', 'aiAvailable', 'ticket']) } },
  { method: 'post', path: '/chat/stream', tag: 'AI chat', access: 'customer', summary: 'Start a new AI conversation (streamed)',
    body: chat.startChatSchema, responses: { 200: SSE } },
  { method: 'post', path: '/tickets/{id}/chat', tag: 'AI chat', access: 'customer', summary: 'Send a message to the AI on an existing ticket',
    params: ticket.ticketIdParamSchema, body: chat.chatMessageSchema, responses: { 200: ok('Ticket with the new replies', ['handledBy', 'aiAvailable', 'ticket']) } },
  { method: 'post', path: '/tickets/{id}/chat/stream', tag: 'AI chat', access: 'customer', summary: 'Send a message to the AI (streamed)',
    params: ticket.ticketIdParamSchema, body: chat.chatMessageSchema, responses: { 200: SSE } },
  { method: 'post', path: '/tickets/{id}/actions/{actionId}/confirm', tag: 'AI chat', access: 'customer', summary: 'Confirm a refund the AI proposed',
    description: 'The AI can only propose a refund. Every rule (ownership, delivery, return window, refundable amount, ₹5,000 limit) is checked again here. Above ₹5,000 an escalation is created instead of paying.',
    params: chat.actionParamsSchema, responses: { 200: ok('What happened, plus the updated ticket', ['outcome', 'ticket']), 409: errorResponse('`ACTION_NOT_PENDING`: already confirmed or cancelled'), 410: errorResponse('`ACTION_EXPIRED`'), 422: errorResponse('No longer eligible (same codes as `POST /refunds`)') } },
  { method: 'post', path: '/tickets/{id}/actions/{actionId}/cancel', tag: 'AI chat', access: 'customer', summary: 'Cancel a refund the AI proposed',
    params: chat.actionParamsSchema, responses: { 200: ok('Updated ticket', ['ticket']) } },
  { method: 'post', path: '/tickets/{id}/escalate', tag: 'AI chat', access: 'customer', summary: '"Talk to a human"',
    description: 'Works even when the AI is down.',
    params: ticket.ticketIdParamSchema, responses: { 200: ok('Escalated ticket', ['handledBy', 'ticket']) } },
  { method: 'post', path: '/tickets/{id}/messages/{messageId}/feedback', tag: 'AI chat', access: 'customer', summary: 'Rate an AI reply (👍/👎)',
    params: chat.messageParamsSchema, body: chat.feedbackSchema, responses: { 200: ok('Saved rating', ['feedback']) } },

  // Refunds
  { method: 'get', path: '/refunds', tag: 'Refunds', access: 'customer', summary: 'My refunds',
    query: refund.listMyRefundsQuerySchema, responses: { 200: ok('Page of refunds', 'list') } },
  { method: 'post', path: '/refunds', tag: 'Refunds', access: 'customer', summary: 'Request a refund',
    description: 'The server checks ownership, delivery date, return window, refundable amount and existing refunds. Up to ₹5,000 is paid through the payment simulator; above that the refund waits for staff review. Retrying with the same `Idempotency-Key` never creates a second refund.',
    headers: refund.idempotencyHeaderSchema, body: refund.createRefundSchema,
    responses: { 201: ok('Refund created (completed, failed or pending_review)', ['refund', 'replayed']), 200: ok('Replay of an earlier request with the same key', ['refund', 'replayed']), 409: errorResponse('`REFUND_ALREADY_IN_PROGRESS`'), 422: errorResponse('Not eligible: `RETURN_WINDOW_EXPIRED`, `ORDER_NOT_DELIVERED`, `NOT_RETURNABLE`, `AMOUNT_EXCEEDS_REFUNDABLE`, `FULLY_REFUNDED`, …') } },
  { method: 'get', path: '/refunds/{id}', tag: 'Refunds', access: 'customer', summary: 'One of my refunds',
    params: refund.refundIdParamSchema, responses: { 200: ok('Refund', ['refund']) } },

  // Policy
  { method: 'get', path: '/policies', tag: 'Return policy', access: 'public', summary: 'The return policy and per-category rules',
    responses: { 200: ok('Policy document, category rules and index status', ['source', 'document', 'rules', 'index']) } },
  { method: 'get', path: '/policies/search', tag: 'Return policy', access: 'any', summary: 'Search the policy (the same retrieval the AI uses)',
    query: policy.searchPolicyQuerySchema, responses: { 200: ok('Category rules and matching policy passages', ['rules', 'passages', 'retrievalMode']) } },

  // Notifications
  { method: 'get', path: '/notifications', tag: 'Notifications', access: 'any', summary: 'My notifications',
    query: notification.listNotificationsQuerySchema, responses: { 200: ok('Notifications and unread count', ['items', 'unreadCount']) } },
  { method: 'post', path: '/notifications/read-all', tag: 'Notifications', access: 'any', summary: 'Mark all as read',
    responses: { 200: ok('Number marked', ['updated']) } },
  { method: 'patch', path: '/notifications/{id}/read', tag: 'Notifications', access: 'any', summary: 'Mark one as read',
    params: idParamSchema, responses: { 200: ok('Notification', ['notification']) } },

  // Staff: dashboard
  { method: 'get', path: '/admin/dashboard/stats', tag: 'Staff: dashboard', access: 'staff', summary: 'Counts for the dashboard',
    responses: { 200: ok('Stats', ['stats']) } },
  { method: 'get', path: '/admin/staff', tag: 'Staff: dashboard', access: 'staff', summary: 'Staff members (for assigning tickets)',
    responses: { 200: ok('Staff', ['staff']) } },
  { method: 'get', path: '/admin/settings', tag: 'Staff: dashboard', access: 'staff', summary: 'Order fulfilment settings',
    responses: { 200: ok('Settings', ['orders']) } },
  { method: 'get', path: '/admin/ai-quality', tag: 'Staff: dashboard', access: 'staff', summary: 'AI quality report',
    description: 'Satisfaction rate, guardrail corrections, prompt-injection attempts and recent 👎 replies.',
    query: chat.aiQualityQuerySchema, responses: { 200: ok('Report', ['days', 'summary', 'recentNegative']) } },

  // Staff: tickets
  { method: 'get', path: '/admin/tickets', tag: 'Staff: tickets', access: 'staff', summary: 'Ticket queue (search, filter, sort)',
    query: ticket.adminListTicketsQuerySchema, responses: { 200: ok('Page of tickets', 'list') } },
  { method: 'get', path: '/admin/tickets/{id}', tag: 'Staff: tickets', access: 'staff', summary: 'Ticket with order and conversation context',
    params: ticket.ticketIdParamSchema, responses: { 200: ok('Ticket', ['ticket']) } },
  { method: 'patch', path: '/admin/tickets/{id}', tag: 'Staff: tickets', access: 'staff', summary: 'Change status, priority or assignee',
    params: ticket.ticketIdParamSchema, body: ticket.updateTicketSchema, responses: { 200: ok('Updated ticket', ['ticket']) } },
  { method: 'post', path: '/admin/tickets/{id}/messages', tag: 'Staff: tickets', access: 'staff', summary: 'Reply to the customer',
    params: ticket.ticketIdParamSchema, body: ticket.agentMessageSchema, responses: { 201: ok('Message saved', ['message']) } },
  { method: 'get', path: '/admin/tickets/{id}/notes', tag: 'Staff: tickets', access: 'staff', summary: 'Internal notes (never shown to customers)',
    params: ticket.ticketIdParamSchema, responses: { 200: ok('Notes', ['notes']) } },
  { method: 'post', path: '/admin/tickets/{id}/notes', tag: 'Staff: tickets', access: 'staff', summary: 'Add an internal note',
    params: ticket.ticketIdParamSchema, body: ticket.internalNoteSchema, responses: { 201: ok('Note saved', ['note']) } },

  // Staff: refunds and escalations
  { method: 'get', path: '/admin/refunds', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'All refunds',
    query: refund.adminListRefundsQuerySchema, responses: { 200: ok('Page of refunds', 'list') } },
  { method: 'get', path: '/admin/refunds/{id}', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'One refund',
    params: refund.refundIdParamSchema, responses: { 200: ok('Refund', ['refund']) } },
  { method: 'post', path: '/admin/refunds/{id}/approve', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'Approve a refund waiting for review',
    description: 'Eligibility is re-checked before the simulated payment runs.',
    params: refund.refundIdParamSchema, body: refund.approveRefundSchema, responses: { 200: ok('Refund (completed or failed)', ['refund']), 409: errorResponse('`REFUND_NOT_PENDING`') } },
  { method: 'post', path: '/admin/refunds/{id}/reject', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'Reject a refund waiting for review',
    params: refund.refundIdParamSchema, body: refund.rejectRefundSchema, responses: { 200: ok('Rejected refund', ['refund']), 409: errorResponse('`REFUND_NOT_PENDING`') } },
  { method: 'get', path: '/admin/escalations', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'Escalations',
    query: escalation.listEscalationsQuerySchema, responses: { 200: ok('Page of escalations', 'list') } },
  { method: 'get', path: '/admin/escalations/{id}', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'One escalation with its context',
    params: escalation.escalationIdParamSchema, responses: { 200: ok('Escalation', ['escalation']) } },
  { method: 'post', path: '/admin/escalations/{id}/decision', tag: 'Staff: refunds & escalations', access: 'staff', summary: 'Approve, reject or ask the customer for more information',
    description: '`reject` and `request_info` need a `note` of at least 5 characters, because the customer sees it.',
    params: escalation.escalationIdParamSchema, body: escalation.decisionSchema, responses: { 200: ok('Updated escalation', ['escalation']), 409: errorResponse('`ESCALATION_ALREADY_RESOLVED`') } },

  // Staff: orders and products
  { method: 'get', path: '/admin/orders', tag: 'Staff: orders & products', access: 'staff', summary: 'All orders',
    query: order.adminListOrdersQuerySchema, responses: { 200: ok('Page of orders', 'list') } },
  { method: 'get', path: '/admin/orders/{orderRef}', tag: 'Staff: orders & products', access: 'staff', summary: 'Any order',
    params: order.orderRefParamSchema, responses: { 200: ok('Order', ['order']) } },
  { method: 'patch', path: '/admin/orders/{orderRef}/status', tag: 'Staff: orders & products', access: 'staff', summary: 'Mark shipped, delivered or cancelled',
    description: '`deliveredAt` (back-dating, to demo an expired return window) is admin-only and needs `ORDER_BACKDATING_ENABLED=true`.',
    params: order.orderRefParamSchema, body: order.updateOrderStatusSchema, responses: { 200: ok('Updated order', ['order']), 422: errorResponse('`INVALID_ORDER_TRANSITION`') } },
  { method: 'get', path: '/admin/products', tag: 'Staff: orders & products', access: 'staff', summary: 'All products, including inactive',
    query: product.listProductsQuerySchema, responses: { 200: ok('Page of products', 'list') } },
  { method: 'post', path: '/admin/products', tag: 'Staff: orders & products', access: 'admin', summary: 'Create a product',
    body: product.createProductSchema, responses: { 201: ok('Product created', ['product']), 409: errorResponse('`SKU_TAKEN`') } },
  { method: 'patch', path: '/admin/products/{id}', tag: 'Staff: orders & products', access: 'admin', summary: 'Update a product (SKU cannot change)',
    params: product.productIdParamSchema, body: product.updateProductSchema, responses: { 200: ok('Updated product', ['product']) } },

  // Admin: users and audit
  { method: 'get', path: '/admin/users', tag: 'Admin: users & audit', access: 'admin', summary: 'All users',
    query: user.listUsersQuerySchema, responses: { 200: ok('Page of users', 'list') } },
  { method: 'post', path: '/admin/users', tag: 'Admin: users & audit', access: 'admin', summary: 'Add a staff account (agent or admin)',
    body: user.createStaffSchema, responses: { 201: ok('Staff account created', ['user']), 409: errorResponse('`EMAIL_TAKEN`') } },
  { method: 'patch', path: '/admin/users/{id}', tag: 'Admin: users & audit', access: 'admin', summary: 'Activate or deactivate an account',
    params: user.userIdParamSchema, body: user.setActiveSchema, responses: { 200: ok('Updated user', ['user']) } },
  { method: 'get', path: '/admin/audit-logs', tag: 'Admin: users & audit', access: 'admin', summary: 'Audit log',
    description: 'Refund requests, approvals, rejections, escalations, staff actions and AI events.',
    query: audit.listAuditLogsQuerySchema, responses: { 200: ok('Page of audit entries', 'list') } },
];

function buildOperation(route) {
  const parameters = [
    ...(route.params ? parametersFrom(route.params, 'path') : []),
    ...(route.query ? parametersFrom(route.query, 'query') : []),
    ...(route.headers ? parametersFrom(route.headers, 'header') : []),
  ];
  const errors = route.access === 'public' ? PUBLIC_ERRORS : COMMON_ERRORS;
  const operation = {
    tags: [route.tag],
    summary: route.summary,
    description: [route.description, `**Access:** ${ACCESS_TEXT[route.access]}`].filter(Boolean).join('\n\n'),
    ...(route.access === 'public' ? { security: [] } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(route.body
      ? { requestBody: { required: true, content: { 'application/json': { schema: schemaFor(route.body) } } } }
      : {}),
    responses: { ...errors, ...route.responses },
  };
  return operation;
}

function buildOpenApiSpec() {
  const paths = {};
  for (const route of ROUTES) {
    paths[route.path] = paths[route.path] || {};
    paths[route.path][route.method] = buildOperation(route);
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'CartCare API',
      version: '1.0.0',
      description: [
        'REST API for the CartCare store, its AI support assistant and the staff console.',
        '**Signing in:** call `POST /auth/login`. The API sets an HttpOnly `access_token` cookie that the browser (or Postman) sends automatically. In Swagger UI, use **Try it out** on the login endpoint first.',
        '**Money:** all amounts are integer paise (₹1,499.00 = `149900`).',
        '**Errors:** every error has the same shape: `{ "error": { "code", "message", "details?", "requestId" } }`.',
        '**CSRF:** state-changing requests must send JSON, and a browser `Origin` must be in `CORS_ORIGIN`.',
      ].join('\n\n'),
    },
    servers: [{ url: '/api', description: 'This server' }],
    security: [{ cookieAuth: [] }],
    tags: [...new Set(ROUTES.map((r) => r.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        cookieAuth: { type: 'apiKey', in: 'cookie', name: 'access_token', description: 'Set by POST /auth/login' },
      },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message', 'requestId'],
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string', example: 'Request validation failed' },
                details: {
                  type: 'array',
                  items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } },
                },
                requestId: { type: 'string' },
              },
            },
          },
        },
        PaginatedList: {
          type: 'object',
          properties: {
            items: { type: 'array', items: { type: 'object' } },
            pagination: {
              type: 'object',
              properties: {
                page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  };
}

module.exports = { buildOpenApiSpec, ROUTES };
