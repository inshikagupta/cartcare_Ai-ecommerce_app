const request = require('supertest');
const jwt = require('jsonwebtoken');
const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs, uniqueEmail } = require('../helpers/auth');

const app = createApp();
const COOKIE = 'access_token';

beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await closePool();
});

/** Extracts the auth cookie string (e.g. "access_token=...; Path=/; HttpOnly") from a response. */
const authCookieOf = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${COOKIE}=`));

const validRegistration = () => ({ name: 'Meera Nair', email: uniqueEmail('meera'), password: 'Secure123pass' });

describe('POST /api/auth/register', () => {
  it('creates a customer, sets a secure HttpOnly cookie and never returns the password hash', async () => {
    const body = validRegistration();
    const res = await request(app).post('/api/auth/register').send(body);

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: 'Meera Nair', email: body.email, role: 'customer' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(body.password);

    const cookie = authCookieOf(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  it('stores a bcrypt hash, not the plain password', async () => {
    const body = validRegistration();
    await request(app).post('/api/auth/register').send(body);

    const { rows } = await query('SELECT password_hash FROM users WHERE email = $1', [body.email]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0].password_hash).not.toContain(body.password);
  });

  it('rejects an attempt to self-assign the admin role', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...validRegistration(), role: 'admin' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const { rows } = await query(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`);
    expect(rows[0].n).toBe(0);
  });

  it('rejects a duplicate email case-insensitively with 409', async () => {
    const body = validRegistration();
    await request(app).post('/api/auth/register').send(body).expect(201);

    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...body, email: body.email.toUpperCase() });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('returns field-level validation errors', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'A', email: 'not-an-email', password: 'short' });

    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });

  it('writes a user.registered audit event', async () => {
    const res = await request(app).post('/api/auth/register').send(validRegistration());
    const { rows } = await query(`SELECT action, actor_id FROM audit_logs WHERE entity_id = $1`, [res.body.user.id]);
    expect(rows).toEqual([{ action: 'user.registered', actor_id: res.body.user.id }]);
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with valid credentials and sets the cookie', async () => {
    const user = await createUser();
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: user.password });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, role: 'customer' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(authCookieOf(res)).toBeDefined();
  });

  it('accepts the email in any letter case', async () => {
    const user = await createUser();
    const res = await request(app).post('/api/auth/login').send({ email: user.email.toUpperCase(), password: user.password });
    expect(res.status).toBe(200);
  });

  it('returns the SAME 401 for a wrong password and an unknown email (no user enumeration)', async () => {
    const user = await createUser();
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: user.email, password: 'WrongPass123' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'WrongPass123' });

    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(res.body.error.message).toBe('Invalid email or password');
      expect(authCookieOf(res)).toBeUndefined();
    }
  });

  it('audits failed logins without storing the email', async () => {
    await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'WrongPass123' });
    const { rows } = await query(`SELECT action, metadata FROM audit_logs`);
    expect(rows).toEqual([{ action: 'auth.login_failed', metadata: { reason: 'unknown_email' } }]);
    expect(JSON.stringify(rows)).not.toContain('ghost@example.com');
  });

  it('blocks a deactivated account', async () => {
    const user = await createUser({ isActive: false });
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: user.password });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('keeps customers out of the staff portal and staff out of the customer portal', async () => {
    const customer = await createUser();
    const agent = await createUser({ role: 'agent' });

    const customerOnStaff = await request(app).post('/api/auth/login')
      .send({ email: customer.email, password: customer.password, portal: 'staff' });
    const agentOnCustomer = await request(app).post('/api/auth/login')
      .send({ email: agent.email, password: agent.password, portal: 'customer' });
    const agentOnStaff = await request(app).post('/api/auth/login')
      .send({ email: agent.email, password: agent.password, portal: 'staff' });

    expect(customerOnStaff.status).toBe(403);
    expect(customerOnStaff.body.error.code).toBe('WRONG_PORTAL');
    expect(authCookieOf(customerOnStaff)).toBeUndefined();
    expect(agentOnCustomer.status).toBe(403);
    expect(agentOnStaff.status).toBe(200);
    expect(agentOnStaff.body.user.role).toBe('agent');
  });
});

describe('GET /api/auth/me and logout', () => {
  it('returns 401 without a session cookie', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns the current user when logged in', async () => {
    const user = await createUser({ name: 'Kiran Rao' });
    const agent = await loginAs(app, user);

    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, name: 'Kiran Rao', email: user.email, role: 'customer' });
  });

  it('logout clears the cookie so later requests are unauthenticated', async () => {
    const agent = await loginAs(app, await createUser());

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(204);
    expect(authCookieOf(logout)).toMatch(/Expires=Thu, 01 Jan 1970/);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(401);
  });

  it('rejects a session immediately after the account is deactivated', async () => {
    const user = await createUser();
    const agent = await loginAs(app, user);
    await query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);

    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  describe('rejects forged or invalid tokens', () => {
    const sign = (payload, secret, options = {}) =>
      jwt.sign(payload, secret, { issuer: 'ecom-support-api', audience: 'ecom-support-web', ...options });

    let user;
    beforeEach(async () => {
      user = await createUser();
    });

    const meWithToken = (token) => request(app).get('/api/auth/me').set('Cookie', `${COOKIE}=${token}`);

    it('expired token', async () => {
      const token = sign({ role: 'customer', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { subject: user.id });
      expect((await meWithToken(token)).status).toBe(401);
    });

    it('token signed with a different secret', async () => {
      const token = sign({ role: 'customer' }, 'attacker-secret-attacker-secret-attacker!', { subject: user.id, expiresIn: 600 });
      expect((await meWithToken(token)).status).toBe(401);
    });

    it('unsigned "alg: none" token', async () => {
      const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
      const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, role: 'admin' })}.`;
      expect((await meWithToken(token)).status).toBe(401);
    });

    it('tampered payload (role changed to admin)', async () => {
      const agent = await loginAs(app, user);
      const res = await agent.get('/api/auth/me');
      expect(res.status).toBe(200);

      const valid = sign({ role: 'customer' }, process.env.JWT_SECRET, { subject: user.id, expiresIn: 600 });
      const [header, , signature] = valid.split('.');
      const forgedPayload = Buffer.from(JSON.stringify({ sub: user.id, role: 'admin', iss: 'ecom-support-api', aud: 'ecom-support-web' })).toString('base64url');
      expect((await meWithToken(`${header}.${forgedPayload}.${signature}`)).status).toBe(401);
    });

    it('garbage token', async () => {
      expect((await meWithToken('not-a-jwt')).status).toBe(401);
    });
  });
});

describe('CSRF protection', () => {
  it('rejects state-changing requests from a foreign Origin', async () => {
    const user = await createUser();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_ORIGIN_REJECTED');
  });

  it('accepts the configured frontend Origin', async () => {
    const user = await createUser();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: user.email, password: user.password });
    expect(res.status).toBe(200);
  });

  it('rejects non-JSON bodies such as HTML form posts', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('email=a@example.com&password=x');

    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});
