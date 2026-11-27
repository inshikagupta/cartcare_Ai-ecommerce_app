const { pool } = require('../db/pool');
const { escapeLike } = require('../utils/sql');

const PRODUCT_COLUMNS = `
  p.id, p.sku, p.name, p.description, p.category,
  rp.display_name       AS "categoryName",
  rp.is_returnable      AS "isReturnable",
  rp.return_window_days AS "returnWindowDays",
  p.price_paise         AS "pricePaise",
  p.image_url           AS "imageUrl",
  p.stock,
  p.is_active           AS "isActive",
  p.created_at          AS "createdAt",
  p.updated_at          AS "updatedAt"`;

const FROM = 'FROM products p JOIN refund_policies rp ON rp.category = p.category';

const UPDATABLE = {
  name: 'name', description: 'description', category: 'category', pricePaise: 'price_paise', stock: 'stock', isActive: 'is_active',
  imageUrl: 'image_url',
};

/** activeOnly=true for the customer catalog. */
async function list({ category, q, activeOnly, limit, offset }, db = pool) {
  const params = [];
  const conditions = [];
  if (activeOnly) conditions.push('p.is_active');
  if (category) {
    params.push(category);
    conditions.push(`p.category = $${params.length}`);
  }
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    conditions.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: [{ total }] } = await db.query(`SELECT COUNT(*) AS total FROM products p ${where}`, params);
  const { rows } = await db.query(
    `SELECT ${PRODUCT_COLUMNS} ${FROM} ${where}
     ORDER BY p.is_active DESC, p.name
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { items: rows, total };
}

async function findById(id, db = pool) {
  const { rows } = await db.query(`SELECT ${PRODUCT_COLUMNS} ${FROM} WHERE p.id = $1`, [id]);
  return rows[0] || null;
}

/**
 * Locks the given products until the transaction ends. Locking in a fixed
 * (id) order means two checkouts for the same products can never deadlock,
 * and stock can never be oversold.
 */
async function findByIdsForUpdate(ids, db) {
  const { rows } = await db.query(
    `SELECT p.id, p.sku, p.name, p.category, p.price_paise AS "pricePaise", p.stock, p.is_active AS "isActive"
     FROM products p WHERE p.id = ANY($1::uuid[])
     ORDER BY p.id
     FOR UPDATE`,
    [ids]
  );
  return rows;
}

async function create({ sku, name, description, category, pricePaise, stock, isActive = true, imageUrl = null }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO products (sku, name, description, category, price_paise, stock, is_active, image_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [sku, name, description || null, category, pricePaise, stock, isActive, imageUrl || null]
  );
  return findById(rows[0].id, db);
}

async function update(id, fields, db = pool) {
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (fields[key] !== undefined) {
      params.push(fields[key]);
      sets.push(`${column} = $${params.length}`);
    }
  }
  if (sets.length) {
    params.push(id);
    await db.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  }
  return findById(id, db);
}

async function adjustStock(id, delta, db) {
  await db.query('UPDATE products SET stock = stock + $2 WHERE id = $1', [id, delta]);
}

module.exports = { list, findById, findByIdsForUpdate, create, update, adjustStock };
