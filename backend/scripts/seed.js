#!/usr/bin/env node
/**
 * OPTIONAL demo data: mock users, products, scenario orders and support history.
 * NOT part of the normal setup (which starts empty: `npm run admin:create`).
 *
 *   npm run db:seed:demo
 *
 * ⚠ Wipes ALL users (including an admin created with admin:create), products,
 * orders and tickets first. Refuses to run in production.
 * All demo users get the password from SEED_USER_PASSWORD (.env).
 */
if (process.argv.includes('--test')) process.env.NODE_ENV = 'test';

const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { users, orders, tickets, products } = require('../db/seeds/seed-data');
const { rupeesToPaise, formatINR } = require('../src/utils/money');


const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);
const minutesAgo = (minutes) => new Date(Date.now() - minutes * MINUTE_MS);
const simulatedGatewayRef = () => `SIMREF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

async function seedDatabase({ log = console.log, password } = {}) {
  const config = require('../src/config/env'); // loads .env into process.env
  password = password ?? process.env.SEED_USER_PASSWORD;
  if (config.isProduction) throw new Error('Refusing to seed mock data in production.');
  if (!password || password.length < 8) {
    throw new Error('SEED_USER_PASSWORD must be set in .env (at least 8 characters).');
  }

  const { withTransaction } = require('../src/db/transaction');
  // Same password for every demo user → hash once.
  const passwordHash = await bcrypt.hash(password, config.auth.bcryptRounds);

  const summary = await withTransaction(async (client) => {
    await client.query(`
      TRUNCATE users, products, orders, order_items, tickets, messages, refunds, escalations,
               internal_notes, notifications, audit_logs
      RESTART IDENTITY CASCADE`);

    // ---- Demo catalog (so the shop is usable in demo mode) ----
    for (const p of products) {
      await client.query(
        `INSERT INTO products (sku, name, description, category, price_paise, stock) VALUES ($1, $2, $3, $4, $5, $6)`,
        [p.sku, p.name, p.description, p.category, rupeesToPaise(p.price), p.stock]
      );
    }

    // ---- Users ----
    const userIds = {};
    for (const u of users) {
      const { rows } = await client.query(
        `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id`,
        [u.name, u.email, passwordHash, u.role]
      );
      userIds[u.key] = rows[0].id;
    }

    // ---- Orders + items ----
    const orderIds = {};
    for (const o of orders) {
      const deliveredAt = o.deliveredDaysAgo !== undefined ? daysAgo(o.deliveredDaysAgo) : null;
      const orderedAt = daysAgo(o.orderedDaysAgo ?? o.deliveredDaysAgo + 4);
      const totalPaise = o.items.reduce((sum, i) => sum + i.qty * rupeesToPaise(i.price), 0);

      const { rows } = await client.query(
        `INSERT INTO orders (order_number, customer_id, status, total_amount_paise, shipping_city, ordered_at, delivered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [o.orderNumber, userIds[o.customer], o.status, totalPaise, o.city, orderedAt, deliveredAt]
      );
      orderIds[o.orderNumber] = rows[0].id;

      for (const i of o.items) {
        await client.query(
          `INSERT INTO order_items (order_id, product_name, sku, category, quantity, unit_price_paise)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [rows[0].id, i.name, i.sku, i.category, i.qty, rupeesToPaise(i.price)]
        );
      }
    }

    // ---- Tickets, messages, refunds, escalations, notes, notifications, audit ----
    let messageCount = 0;
    for (const t of tickets) {
      const createdAt = minutesAgo(t.createdMinutesAgo);
      const { rows: [ticket] } = await client.query(
        `INSERT INTO tickets (customer_id, order_id, subject, description, category, status, priority,
                              assigned_to, resolved_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id, ticket_number`,
        [
          userIds[t.customer], t.orderNumber ? orderIds[t.orderNumber] : null, t.subject, t.description,
          t.category, t.status, t.priority, t.assignedTo ? userIds[t.assignedTo] : null,
          t.resolvedMinutesAgo !== undefined ? minutesAgo(t.resolvedMinutesAgo) : null, createdAt,
        ]
      );

      // +index seconds keeps messages with the same minute in a stable order.
      for (const [index, m] of t.messages.entries()) {
        const senderId = m.sender === 'customer' ? userIds[t.customer] : m.sender === 'agent' ? userIds[t.assignedTo] : null;
        await client.query(
          `INSERT INTO messages (ticket_id, sender_type, sender_id, content, metadata, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [ticket.id, m.sender, senderId, m.content, m.metadata || {},
           new Date(minutesAgo(m.minutesAgo).getTime() + index * 1000)]
        );
        messageCount += 1;
      }

      let refundId = null;
      if (t.refund) {
        const r = t.refund;
        const completed = r.status === 'completed';
        const { rows: [refund] } = await client.query(
          `INSERT INTO refunds (order_id, ticket_id, requested_by, amount_paise, reason, status, source,
                                gateway_reference, processed_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
          [
            orderIds[t.orderNumber], ticket.id, userIds[t.customer], rupeesToPaise(r.amount), r.reason,
            r.status, r.source, completed ? simulatedGatewayRef() : null, completed ? createdAt : null, createdAt,
          ]
        );
        refundId = refund.id;

        await client.query(
          `INSERT INTO audit_logs (actor_id, actor_type, action, entity_type, entity_id, metadata, created_at)
           VALUES ($1, 'ai', 'refund.requested', 'refund', $2, $3, $4)`,
          [userIds[t.customer], refundId, { orderNumber: t.orderNumber, amountPaise: rupeesToPaise(r.amount), seeded: true }, createdAt]
        );
        if (completed) {
          await client.query(
            `INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, metadata, created_at)
             VALUES ('system', 'refund.completed', 'refund', $1, $2, $3)`,
            [refundId, { orderNumber: t.orderNumber, seeded: true }, createdAt]
          );
          await client.query(
            `INSERT INTO notifications (user_id, type, title, body, link, created_at)
             VALUES ($1, 'refund.completed', $2, $3, '/refunds', $4)`,
            [userIds[t.customer], 'Refund completed',
             `Your refund of ${formatINR(rupeesToPaise(r.amount))} for ${t.orderNumber} has been processed.`, createdAt]
          );
        }
      }

      if (t.escalation) {
        const e = t.escalation;
        const { rows: [esc] } = await client.query(
          `INSERT INTO escalations (ticket_id, refund_id, summary, reason, priority, status, created_by_type, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'ai', $7, $7) RETURNING id`,
          [ticket.id, refundId, e.summary, e.reason, e.priority, e.status, createdAt]
        );
        await client.query(
          `INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, metadata, created_at)
           VALUES ('ai', 'escalation.created', 'escalation', $1, $2, $3)`,
          [esc.id, { ticketNumber: ticket.ticket_number, reason: e.reason, seeded: true }, createdAt]
        );
        await client.query(
          `INSERT INTO notifications (user_id, type, title, body, link, created_at)
           VALUES ($1, 'refund.pending_review', 'Refund under review', $2, '/refunds', $3)`,
          [userIds[t.customer], `Your refund request for ${t.orderNumber} is being reviewed by our support team.`, createdAt]
        );
      }

      for (const n of t.notes || []) {
        await client.query(
          `INSERT INTO internal_notes (ticket_id, author_id, body, created_at) VALUES ($1, $2, $3, $4)`,
          [ticket.id, userIds[n.author], n.body, minutesAgo(n.minutesAgo)]
        );
      }
    }

    return { users: users.length, orders: orders.length, tickets: tickets.length, messages: messageCount };
  });

  log(`  ✔ Seeded ${summary.users} users, ${summary.orders} orders, ${summary.tickets} tickets, ${summary.messages} messages.`);
  log('\n  Demo logins (password = SEED_USER_PASSWORD from .env):');
  for (const u of users) log(`    ${u.role.padEnd(8)} ${u.email}`);
  log('\n  Scenario orders:');
  for (const o of orders) log(`    ${o.orderNumber}  ${o.customer.padEnd(6)}  ${o.scenario}`);
  return summary;
}

module.exports = { seedDatabase };

if (require.main === module) {
  const config = require('../src/config/env');
  const { closePool } = require('../src/db/pool');
  console.log(`Seeding "${config.db.name}" (${config.nodeEnv})`);
  seedDatabase()
    .then(() => closePool())
    .catch(async (err) => {
      console.error(`✖ ${err.message}`);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
