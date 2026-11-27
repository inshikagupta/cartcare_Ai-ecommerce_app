const AppError = require('../utils/AppError');
const { withTransaction } = require('../db/transaction');
const productRepository = require('../repositories/product.repository');
const auditService = require('./audit.service');

const toPagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const productNotFound = () => AppError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

/** Customer catalog: active products only (stock shown so the UI can disable "Add"). */
async function listCatalog({ category, q, page, limit }) {
  const { items, total } = await productRepository.list({ category, q, activeOnly: true, limit, offset: (page - 1) * limit });
  return { items, pagination: toPagination(page, limit, total) };
}

async function getCatalogProduct(id) {
  const product = await productRepository.findById(id);
  if (!product || !product.isActive) throw productNotFound();
  return product;
}

// ---------------- Admin ----------------

async function listAllProducts({ category, q, page, limit }) {
  const { items, total } = await productRepository.list({ category, q, activeOnly: false, limit, offset: (page - 1) * limit });
  return { items, pagination: toPagination(page, limit, total) };
}

async function createProduct(adminUser, data, context) {
  return withTransaction(async (client) => {
    let product;
    try {
      product = await productRepository.create(data, client);
    } catch (err) {
      if (err.code === '23505') throw AppError.conflict(`A product with SKU ${data.sku} already exists`, 'SKU_TAKEN');
      throw err;
    }
    await auditService.record(
      { actorId: adminUser.id, actorType: 'user', action: 'product.created', entityType: 'product', entityId: product.id,
        metadata: { sku: product.sku, pricePaise: product.pricePaise, stock: product.stock } },
      context,
      client
    );
    return product;
  });
}

/**
 * Price/category changes only affect FUTURE orders: existing order lines
 * keep their snapshot, so refund eligibility of past orders never changes.
 */
async function updateProduct(adminUser, id, changes, context) {
  return withTransaction(async (client) => {
    const before = await productRepository.findById(id, client);
    if (!before) throw productNotFound();
    const after = await productRepository.update(id, changes, client);
    const diff = {};
    for (const key of Object.keys(changes)) if (before[key] !== after[key]) diff[key] = { from: before[key], to: after[key] };
    await auditService.record(
      { actorId: adminUser.id, actorType: 'user', action: 'product.updated', entityType: 'product', entityId: id, metadata: { changes: diff } },
      context,
      client
    );
    return after;
  });
}

module.exports = { listCatalog, getCatalogProduct, listAllProducts, createProduct, updateProduct };
