const fs = require('fs');
const os = require('os');
const path = require('path');
const { query, closePool } = require('../../src/db/pool');
const { importProducts, } = require('../../scripts/import-products');
const { truncateAll } = require('../helpers/db');

const silent = () => {};
const writeCatalog = (rows) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-')), 'products.json');
  fs.writeFileSync(file, JSON.stringify(rows));
  return file;
};

beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await closePool();
});

it('imports the default catalog file (12 products, prices converted to paise)', async () => {
  const summary = await importProducts({ log: silent });
  expect(summary).toEqual({ created: 12, updated: 0, skipped: 0 });
  const { rows } = await query(`SELECT price_paise, category FROM products WHERE sku = 'APP-KUR-001'`);
  expect(rows[0]).toEqual({ price_paise: 149900, category: 'apparel' });
});

it('is safe to re-run; --update overwrites existing SKUs', async () => {
  const file = writeCatalog([{ sku: 'TST-1', name: 'Mug', category: 'home', price: 299, stock: 5 }]);
  await importProducts({ file, log: silent });
  expect(await importProducts({ file, log: silent })).toEqual({ created: 0, updated: 0, skipped: 1 });

  const changed = writeCatalog([{ sku: 'tst-1', name: 'Big Mug', category: 'home', price: 349, stock: 9 }]);
  expect(await importProducts({ file: changed, update: true, log: silent })).toEqual({ created: 0, updated: 1, skipped: 0 });
  const { rows } = await query(`SELECT name, price_paise, stock FROM products WHERE sku = 'TST-1'`);
  expect(rows[0]).toEqual({ name: 'Big Mug', price_paise: 34900, stock: 9 });
});

it('rejects an invalid file completely (all or nothing) and lists every problem', async () => {
  const file = writeCatalog([
    { sku: 'OK-1', name: 'Fine', category: 'books', price: 100, stock: 1 },
    { sku: 'BAD-1', name: 'Car', category: 'vehicles', price: 100, stock: 1 },
    { sku: 'BAD-2', name: 'Free', category: 'books', price: 0, stock: 1 },
    { sku: 'OK-1', name: 'Dupe', category: 'books', price: 100, stock: 1 },
  ]);
  await expect(importProducts({ file, log: silent })).rejects.toThrow(/BAD-1.*category[\s\S]*BAD-2.*price[\s\S]*duplicate SKUs in file: OK-1/);
  const { rows } = await query('SELECT COUNT(*) AS n FROM products');
  expect(rows[0].n).toBe(0);
});
