const request = require('supertest');
const bcrypt = require('bcrypt');
const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { createAdmin } = require('../../scripts/create-admin');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');

const app = createApp();
const silent = () => {};

let adminSession;
let admin;

beforeAll(async () => {
  await truncateAll();
  admin = await createUser({ role: 'admin', name: 'Root Admin' });
  adminSession = await loginAs(app, admin);
});

afterAll(async () => {
  await closePool();
});

describe('npm run admin:create (createAdmin)', () => {
  const details = { name: 'Store Owner', email: 'owner@example.com', password: 'OwnerPassw0rd!x' };

  it('creates the admin with a bcrypt-hashed password, and is safe to re-run', async () => {
    const first = await createAdmin({ ...details, log: silent });
    const second = await createAdmin({ ...details, log: silent });
    expect(first.created).toBe(true);
    expect(second).toMatchObject({ created: false, updated: false, id: first.id });

    const { rows } = await query(`SELECT role, password_hash FROM users WHERE email = 'owner@example.com'`);
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe('admin');
    expect(await bcrypt.compare(details.password, rows[0].password_hash)).toBe(true);

    const login = await request(app).post('/api/auth/login').send({ email: details.email, password: details.password, portal: 'staff' });
    expect(login.status).toBe(200);
  });

  it('--reset-password updates the existing admin', async () => {
    await createAdmin({ ...details, password: 'NewOwnerPassw0rd', resetPassword: true, log: silent });
    const login = await request(app).post('/api/auth/login').send({ email: details.email, password: 'NewOwnerPassw0rd', portal: 'staff' });
    expect(login.status).toBe(200);
  });

  it('never promotes an existing customer to admin', async () => {
    const customer = await createUser({ email: 'shopper@example.com' });
    await expect(createAdmin({ name: 'X', email: customer.email, password: 'SomePassw0rd123', log: silent })).rejects.toThrow(/belongs to a customer account/);
  });
});

describe('Admin manages staff accounts', () => {
  it('admin creates an agent who can then sign in to the staff portal', async () => {
    const res = await adminSession.post('/api/admin/users').send({ name: 'New Agent', email: 'new.agent@example.com', password: 'AgentPassw0rd12', role: 'agent' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ role: 'agent', isActive: true });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    const login = await request(app).post('/api/auth/login').send({ email: 'new.agent@example.com', password: 'AgentPassw0rd12', portal: 'staff' });
    expect(login.body.user.role).toBe('agent');
  });

  it('validates input: weak password, customer role, duplicate email', async () => {
    const base = { name: 'Agent', email: 'a2@example.com', password: 'AgentPassw0rd12', role: 'agent' };
    expect((await adminSession.post('/api/admin/users').send({ ...base, password: 'short1' })).status).toBe(400);
    expect((await adminSession.post('/api/admin/users').send({ ...base, role: 'customer' })).status).toBe(400);
    await adminSession.post('/api/admin/users').send(base).expect(201);
    expect((await adminSession.post('/api/admin/users').send(base)).body.error.code).toBe('EMAIL_TAKEN');
  });

  it('agents cannot create staff; admin can deactivate (immediately locked out) and reactivate', async () => {
    const agent = await createUser({ role: 'agent' });
    const agentSession = await loginAs(app, agent);
    expect((await agentSession.post('/api/admin/users').send({ name: 'Evil', email: 'evil@example.com', password: 'EvilPassw0rd123', role: 'admin' })).status).toBe(403);

    await adminSession.patch(`/api/admin/users/${agent.id}`).send({ isActive: false }).expect(200);
    expect((await agentSession.get('/api/admin/tickets')).status).toBe(401);

    await adminSession.patch(`/api/admin/users/${agent.id}`).send({ isActive: true }).expect(200);
    expect((await (await loginAs(app, agent)).get('/api/admin/tickets')).status).toBe(200);
  });

  it('an admin cannot deactivate their own account', async () => {
    const res = await adminSession.patch(`/api/admin/users/${admin.id}`).send({ isActive: false });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CANNOT_DEACTIVATE_SELF');
  });
});
