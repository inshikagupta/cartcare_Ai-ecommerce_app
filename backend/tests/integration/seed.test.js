/**
 * Verifies the seed produces the scenario data later phases depend on.
 */
const bcrypt = require('bcrypt');
const { seedDatabase } = require('../../scripts/seed');
const { query, closePool } = require('../../src/db/pool');

const TEST_PASSWORD = 'TestPassword@123';

beforeAll(async () => {
  await seedDatabase({ password: TEST_PASSWORD, log: () => {} });
});

afterAll(async () => {
  await closePool();
});

const daysSinceDelivery = async (orderNumber) => {
  const { rows } = await query(
    `SELECT EXTRACT(EPOCH FROM (now() - delivered_at)) / 86400 AS days FROM orders WHERE order_number = $1`,
    [orderNumber]
  );
  return Number(rows[0].days);
};

describe('Seed data', () => {
  it('creates customers, an agent and an admin with bcrypt-hashed passwords', async () => {
    const { rows } = await query('SELECT email, role, password_hash FROM users ORDER BY email');
    expect(rows.map((r) => r.role).sort()).toEqual(['admin', 'agent', 'customer', 'customer', 'customer']);

    for (const user of rows) {
      expect(user.password_hash).not.toContain(TEST_PASSWORD);
      expect(user.password_hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    }
    expect(await bcrypt.compare(TEST_PASSWORD, rows[0].password_hash)).toBe(true);
  });

  it('keeps order totals consistent with their items', async () => {
    const { rows } = await query(`
      SELECT o.order_number, o.total_amount_paise, SUM(i.line_total_paise) AS items_total
      FROM orders o JOIN order_items i ON i.order_id = o.id
      GROUP BY o.id`);
    expect(rows).toHaveLength(12);
    for (const r of rows) expect(Number(r.items_total)).toBe(r.total_amount_paise);
  });

  it('places scenario orders inside / outside their return windows', async () => {
    expect(await daysSinceDelivery('ORD-10001')).toBeLessThan(30); // apparel window → eligible
    expect(await daysSinceDelivery('ORD-10002')).toBeLessThan(7); // electronics window → eligible
    expect(await daysSinceDelivery('ORD-10003')).toBeGreaterThan(7); // electronics → expired
    expect(await daysSinceDelivery('ORD-10012')).toBeGreaterThan(10); // books → expired
  });

  it('assigns ORD-10009 to Rahul, not Priya (used for access-control tests)', async () => {
    const { rows } = await query(
      `SELECT u.email FROM orders o JOIN users u ON u.id = o.customer_id WHERE o.order_number = 'ORD-10009'`
    );
    expect(rows[0].email).toBe('rahul@example.com');
  });

  it('creates the pending escalated refund for ORD-10010 and the completed refund for ORD-10007', async () => {
    const { rows } = await query(`
      SELECT o.order_number, r.status, r.amount_paise, r.gateway_reference, e.status AS escalation_status
      FROM refunds r
      JOIN orders o ON o.id = r.order_id
      LEFT JOIN escalations e ON e.refund_id = r.id
      ORDER BY o.order_number`);

    expect(rows).toEqual([
      expect.objectContaining({ order_number: 'ORD-10007', status: 'completed', amount_paise: 49900, escalation_status: null }),
      expect.objectContaining({ order_number: 'ORD-10010', status: 'pending_review', amount_paise: 649900, escalation_status: 'open' }),
    ]);
    expect(rows[0].gateway_reference).toMatch(/^SIMREF-/);
  });

  it('is idempotent: seeding twice gives the same counts', async () => {
    await seedDatabase({ password: TEST_PASSWORD, log: () => {} });
    const { rows } = await query(`
      SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM orders) AS orders,
             (SELECT COUNT(*) FROM tickets) AS tickets, (SELECT COUNT(*) FROM refunds) AS refunds`);
    expect(rows[0]).toEqual({ users: 5, orders: 12, tickets: 4, refunds: 2 });
  });
});
