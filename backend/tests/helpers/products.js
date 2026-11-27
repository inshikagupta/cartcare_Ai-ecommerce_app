const { query } = require('../../src/db/pool');

let counter = 0;

/** Inserts a catalog product directly (prices in paise). */
async function createProduct({ name = 'Test Product', category = 'apparel', pricePaise = 149900, stock = 10, isActive = true, sku } = {}) {
  counter += 1;
  const { rows: [p] } = await query(
    `INSERT INTO products (sku, name, category, price_paise, stock, is_active)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, sku, name, category, price_paise AS "pricePaise", stock`,
    [sku || `TST-${Date.now().toString(36).toUpperCase()}-${counter}`, name, category, pricePaise, stock, isActive]
  );
  return p;
}

async function stockOf(productId) {
  const { rows } = await query('SELECT stock FROM products WHERE id = $1', [productId]);
  return rows[0].stock;
}

module.exports = { createProduct, stockOf };
