/**
 * Verifies that the database itself enforces the critical rules — these are
 * the last line of defence if application code has a bug.
 * Every test runs inside a transaction that is rolled back, so nothing persists.
 */
const { pool, closePool } = require('../../src/db/pool');

let client;

beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
});

afterEach(async () => {
  await client.query('ROLLBACK');
  client.release();
});

afterAll(async () => {
  await closePool();
});

/** Runs a statement expected to fail, isolated by a savepoint. */
async function expectDbError(sql, params, pgCode) {
  await client.query('SAVEPOINT expect_fail');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code: pgCode });
  await client.query('ROLLBACK TO SAVEPOINT expect_fail');
}

async function createCustomerWithDeliveredOrder() {
  const { rows: [user] } = await client.query(
    `INSERT INTO users (name, email, password_hash) VALUES ('Test User', $1, 'x') RETURNING id`,
    [`user-${Date.now()}-${Math.random()}@example.com`]
  );
  const { rows: [order] } = await client.query(
    `INSERT INTO orders (customer_id, status, total_amount_paise, ordered_at, delivered_at)
     VALUES ($1, 'delivered', 299800, now() - interval '5 days', now() - interval '1 day') RETURNING id, order_number`,
    [user.id]
  );
  return { userId: user.id, orderId: order.id, orderNumber: order.order_number };
}

describe('Database schema', () => {
  it('creates all expected tables', async () => {
    const { rows } = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const tables = rows.map((r) => r.table_name);
    expect(tables).toEqual(
      expect.arrayContaining([
        'users', 'refund_policies', 'orders', 'order_items', 'tickets', 'messages', 'refunds',
        'escalations', 'internal_notes', 'notifications', 'audit_logs',
        'policy_chunks', 'schema_migrations',
      ])
    );
  });

  it('seeds the six category refund policies via migration', async () => {
    const { rows } = await client.query('SELECT category, return_window_days, is_returnable FROM refund_policies');
    expect(rows).toHaveLength(6);
    expect(rows).toEqual(expect.arrayContaining([
      { category: 'electronics', return_window_days: 7, is_returnable: true },
      { category: 'groceries', return_window_days: 0, is_returnable: false },
    ]));
  });

  it('treats emails as case-insensitive unique', async () => {
    await client.query(`INSERT INTO users (name, email, password_hash) VALUES ('A', 'Case@Example.com', 'x')`);
    await expectDbError(
      `INSERT INTO users (name, email, password_hash) VALUES ('B', 'case@example.com', 'x')`, [], '23505'
    );
  });

  it('rejects an invalid role', async () => {
    await expectDbError(
      `INSERT INTO users (name, email, password_hash, role) VALUES ('A', 'r@example.com', 'x', 'superuser')`, [], '23514'
    );
  });

  it('generates order numbers and returns BIGINT money as a JS number', async () => {
    const { orderId, orderNumber } = await createCustomerWithDeliveredOrder();
    expect(orderNumber).toMatch(/^ORD-\d+$/);

    await client.query(
      `INSERT INTO order_items (order_id, product_name, sku, category, quantity, unit_price_paise)
       VALUES ($1, 'Socks', 'APP-SOC-1', 'apparel', 2, 149900)`,
      [orderId]
    );
    const { rows: [item] } = await client.query('SELECT line_total_paise FROM order_items WHERE order_id = $1', [orderId]);
    expect(item.line_total_paise).toBe(299800);
  });

  it('requires a delivery date for delivered orders', async () => {
    const { userId } = await createCustomerWithDeliveredOrder();
    await expectDbError(
      `INSERT INTO orders (customer_id, status, total_amount_paise) VALUES ($1, 'delivered', 100)`, [userId], '23514'
    );
  });

  it('rejects order items with an unknown category (no policy)', async () => {
    const { orderId } = await createCustomerWithDeliveredOrder();
    await expectDbError(
      `INSERT INTO order_items (order_id, product_name, sku, category, quantity, unit_price_paise)
       VALUES ($1, 'Car', 'X', 'vehicles', 1, 100)`,
      [orderId], '23503'
    );
  });

  it('allows only ONE open refund per order (duplicate protection)', async () => {
    const { userId, orderId } = await createCustomerWithDeliveredOrder();
    const insert = `INSERT INTO refunds (order_id, requested_by, amount_paise, reason, status, source)
                    VALUES ($1, $2, 1000, 'test', $3, 'customer_form')`;

    await client.query(insert, [orderId, userId, 'pending_review']);
    await expectDbError(insert, [orderId, userId, 'approved'], '23505');
  });

  it('allows a new refund once the previous one is closed', async () => {
    const { userId, orderId } = await createCustomerWithDeliveredOrder();
    await client.query(
      `INSERT INTO refunds (order_id, requested_by, amount_paise, reason, status, source, gateway_reference, processed_at)
       VALUES ($1, $2, 1000, 'first', 'completed', 'customer_form', 'SIMREF-TEST1', now())`,
      [orderId, userId]
    );
    await expect(
      client.query(
        `INSERT INTO refunds (order_id, requested_by, amount_paise, reason, status, source)
         VALUES ($1, $2, 500, 'second', 'pending_review', 'customer_form')`,
        [orderId, userId]
      )
    ).resolves.toBeDefined();
  });

  it('rejects a completed refund without a gateway reference', async () => {
    const { userId, orderId } = await createCustomerWithDeliveredOrder();
    await expectDbError(
      `INSERT INTO refunds (order_id, requested_by, amount_paise, reason, status, source)
       VALUES ($1, $2, 1000, 'x', 'completed', 'customer_form')`,
      [orderId, userId], '23514'
    );
  });

  it('rejects zero or negative refund amounts', async () => {
    const { userId, orderId } = await createCustomerWithDeliveredOrder();
    await expectDbError(
      `INSERT INTO refunds (order_id, requested_by, amount_paise, reason, source)
       VALUES ($1, $2, 0, 'x', 'customer_form')`,
      [orderId, userId], '23514'
    );
  });

  it('requires sender_id for customer messages and forbids it for AI messages', async () => {
    const { userId, orderId } = await createCustomerWithDeliveredOrder();
    const { rows: [ticket] } = await client.query(
      `INSERT INTO tickets (customer_id, order_id, subject, description, category)
       VALUES ($1, $2, 'Help', 'Need help', 'general') RETURNING id, ticket_number`,
      [userId, orderId]
    );
    expect(ticket.ticket_number).toMatch(/^TKT-\d{6}$/);

    await expectDbError(
      `INSERT INTO messages (ticket_id, sender_type, content) VALUES ($1, 'customer', 'hi')`, [ticket.id], '23514'
    );
    await expectDbError(
      `INSERT INTO messages (ticket_id, sender_type, sender_id, content) VALUES ($1, 'ai', $2, 'hi')`,
      [ticket.id, userId], '23514'
    );
  });

  it('allows only one open escalation per ticket', async () => {
    const { userId } = await createCustomerWithDeliveredOrder();
    const { rows: [ticket] } = await client.query(
      `INSERT INTO tickets (customer_id, subject, description, category)
       VALUES ($1, 'Help', 'Need help', 'general') RETURNING id`,
      [userId]
    );
    const insert = `INSERT INTO escalations (ticket_id, summary, reason, created_by_type)
                    VALUES ($1, 'needs human', 'customer_request', 'ai')`;
    await client.query(insert, [ticket.id]);
    await expectDbError(insert, [ticket.id], '23505');
  });

  it('makes audit_logs append-only', async () => {
    const { rows: [log] } = await client.query(
      `INSERT INTO audit_logs (actor_type, action, entity_type) VALUES ('system', 'test.event', 'test') RETURNING id`
    );
    await expectDbError(`UPDATE audit_logs SET action = 'tampered' WHERE id = $1`, [log.id], 'P0001');
    await expectDbError(`DELETE FROM audit_logs WHERE id = $1`, [log.id], 'P0001');
  });
});
