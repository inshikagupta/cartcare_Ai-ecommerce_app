const bcrypt = require('bcrypt');
const request = require('supertest');
const { query } = require('../../src/db/pool');

const DEFAULT_PASSWORD = 'Passw0rd!test';
let counter = 0;

const uniqueEmail = (prefix = 'user') => `${prefix}.${Date.now()}.${(counter += 1)}@example.com`;

/** Inserts a user directly in the database (any role). */
async function createUser({ name = 'Test User', email = uniqueEmail(), role = 'customer', password = DEFAULT_PASSWORD, isActive = true } = {}) {
  const passwordHash = await bcrypt.hash(password, 4);
  const { rows } = await query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role`,
    [name, email, passwordHash, role, isActive]
  );
  return { ...rows[0], password };
}

/**
 * Returns a supertest agent that is logged in as `user` (cookie stored in
 * the agent's cookie jar and sent automatically on later requests).
 */
async function loginAs(app, user) {
  const agent = request.agent(app);
  const portal = user.role === 'customer' ? 'customer' : 'staff';
  const res = await agent.post('/api/auth/login').send({ email: user.email, password: user.password, portal });
  if (res.status !== 200) {
    throw new Error(`loginAs failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return agent;
}

module.exports = { DEFAULT_PASSWORD, uniqueEmail, createUser, loginAs };
