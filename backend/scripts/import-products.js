#!/usr/bin/env node
/**
 * Imports the product catalog from a JSON file into the database.
 *
 *   npm run products:import                       # db/catalog/products.json
 *   npm run products:import -- path/to/file.json  # your own file
 *   npm run products:import -- --update          # also update existing SKUs
 *
 * File format: an array of
 *   { "sku", "name", "category", "price" (rupees), "stock", "description"?, "isActive"?, "imageUrl"? (https://) }
 * category ∈ electronics | apparel | home | books | beauty | groceries
 * (the category decides the return policy).
 *
 * Safe to re-run: products are matched by SKU. Existing SKUs are skipped
 * (or updated with --update). Every row is validated with the same rules as
 * the admin console; the whole import is one transaction — all or nothing.
 */
const fs = require('fs');
const path = require('path');
const { z } = require('zod');

const DEFAULT_FILE = path.resolve(__dirname, '../db/catalog/products.json');

const rowSchema = z.strictObject({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, 'use 3–40 letters, digits or dashes'),
  name: z.string().trim().min(2).max(200),
  category: z.enum(['electronics', 'apparel', 'home', 'books', 'beauty', 'groceries']),
  price: z.number().positive('must be greater than 0').max(10_000_000),
  stock: z.number().int().min(0).max(100_000),
  description: z.string().trim().max(2000).optional(),
  isActive: z.boolean().default(true),
  // Same rule as the admin console: https:// image URL, or omit / "" for none.
  imageUrl: require('../src/validators/product.schemas').imageUrl.optional(),
});

async function importProducts({ file = DEFAULT_FILE, update = false, log = console.log } = {}) {
  const { withTransaction } = require('../src/db/transaction');
  const auditService = require('../src/services/audit.service');
  const { rupeesToPaise } = require('../src/utils/money');

  let rows;
  try {
    rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${file}: ${err.message}`);
  }
  if (!Array.isArray(rows)) throw new Error('The file must contain a JSON array of products.');

  // Validate everything first; report every problem at once.
  const problems = [];
  const products = rows.map((row, i) => {
    const parsed = rowSchema.safeParse(row);
    if (!parsed.success) {
      problems.push(`#${i + 1} (${row?.sku || 'no sku'}): ${parsed.error.issues.map((x) => `${x.path.join('.') || 'row'} ${x.message}`).join('; ')}`);
      return null;
    }
    return parsed.data;
  });
  const skus = products.filter(Boolean).map((p) => p.sku);
  const dupes = skus.filter((s, i) => skus.indexOf(s) !== i);
  if (dupes.length) problems.push(`duplicate SKUs in file: ${[...new Set(dupes)].join(', ')}`);
  if (problems.length) throw new Error(`Invalid catalog file:\n  - ${problems.join('\n  - ')}`);

  const summary = { created: 0, updated: 0, skipped: 0 };
  await withTransaction(async (client) => {
    for (const p of products) {
      const values = [p.sku, p.name, p.description || null, p.category, rupeesToPaise(p.price), p.stock, p.isActive, p.imageUrl || null];
      const { rows: existing } = await client.query('SELECT id FROM products WHERE sku = $1', [p.sku]);

      if (existing.length && !update) {
        summary.skipped += 1;
        continue;
      }
      const { rows: [saved] } = existing.length
        ? await client.query(
          `UPDATE products SET name = $2, description = $3, category = $4, price_paise = $5, stock = $6, is_active = $7, image_url = $8
           WHERE sku = $1 RETURNING id`, values)
        : await client.query(
          `INSERT INTO products (sku, name, description, category, price_paise, stock, is_active, image_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, values);

      summary[existing.length ? 'updated' : 'created'] += 1;
      await auditService.record(
        { actorType: 'system', action: existing.length ? 'product.updated' : 'product.created', entityType: 'product', entityId: saved.id,
          metadata: { sku: p.sku, source: 'products:import' } },
        {},
        client
      );
    }
  });

  log(`  ✔ ${summary.created} created, ${summary.updated} updated, ${summary.skipped} skipped (already existed${update ? '' : ' — use --update to overwrite'})`);
  return summary;
}

module.exports = { importProducts };

if (require.main === module) {
  const config = require('../src/config/env');
  const { closePool } = require('../src/db/pool');
  const fileArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const file = fileArg ? path.resolve(process.cwd(), fileArg) : DEFAULT_FILE;

  console.log(`Importing products from ${path.relative(process.cwd(), file)} into "${config.db.name}"`);
  importProducts({ file, update: process.argv.includes('--update') })
    .then(() => closePool())
    .catch(async (err) => {
      console.error(`✖ ${err.message}`);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
