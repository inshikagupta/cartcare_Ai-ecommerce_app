const productService = require('../services/product.service');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

async function listCatalog(req, res) {
  res.status(200).json(await productService.listCatalog(req.validated.query));
}

async function getCatalogProduct(req, res) {
  res.status(200).json({ product: await productService.getCatalogProduct(req.validated.params.id) });
}

async function listAllProducts(req, res) {
  res.status(200).json(await productService.listAllProducts(req.validated.query));
}

async function createProduct(req, res) {
  res.status(201).json({ product: await productService.createProduct(req.user, req.validated.body, contextOf(req)) });
}

async function updateProduct(req, res) {
  res.status(200).json({ product: await productService.updateProduct(req.user, req.validated.params.id, req.validated.body, contextOf(req)) });
}

module.exports = { listCatalog, getCatalogProduct, listAllProducts, createProduct, updateProduct };
