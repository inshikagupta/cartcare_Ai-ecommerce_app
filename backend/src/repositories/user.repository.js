const { pool } = require('../db/pool');

/**
 * Data access for users. Every function accepts an optional `db` argument
 * (pool by default, or a transaction client from withTransaction()).
 * Columns are aliased to camelCase so the API uses one naming style.
 * password_hash is ONLY returned by findByEmailWithPassword (used for login).
 */
const PUBLIC_COLUMNS = `
  id, name, email, role,
  is_active     AS "isActive",
  last_login_at AS "lastLoginAt",
  created_at    AS "createdAt"`;

async function findById(id, db = pool) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function findByEmailWithPassword(email, db = pool) {
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS}, password_hash AS "passwordHash" FROM users WHERE email = $1`,
    [email]
  );
  return rows[0] || null;
}

async function create({ name, email, passwordHash, role = 'customer' }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING ${PUBLIC_COLUMNS}`,
    [name, email, passwordHash, role]
  );
  return rows[0];
}

async function updateLastLogin(id, db = pool) {
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [id]);
}

async function list({ role, limit, offset }, db = pool) {
  const params = [];
  let where = '';
  if (role) {
    params.push(role);
    where = `WHERE role = $${params.length}`;
  }

  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM users ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS} FROM users ${where}
     ORDER BY created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

/** Active agents and admins — used for the "assign to" dropdown. */
async function listActiveStaff(db = pool) {
  const { rows } = await db.query(
    `SELECT id, name, role FROM users
     WHERE role IN ('agent', 'admin') AND is_active
     ORDER BY name`
  );
  return rows;
}

async function setActive(id, isActive, db = pool) {
  const { rows } = await db.query(`UPDATE users SET is_active = $2 WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`, [id, isActive]);
  return rows[0] || null;
}

async function updatePassword(id, passwordHash, db = pool) {
  await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
}

module.exports = { findById, findByEmailWithPassword, create, updateLastLogin, list, listActiveStaff, setActive, updatePassword };
