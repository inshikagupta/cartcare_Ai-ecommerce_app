const { Router } = require('express');
const controller = require('../controllers/product.controller');
const validate = require('../middleware/validate');
const { listProductsQuerySchema, productIdParamSchema } = require('../validators/product.schemas');

// Public catalog (active products only). Management is under /api/admin/products.
const router = Router();

router.get('/', validate({ query: listProductsQuerySchema }), controller.listCatalog);
router.get('/:id', validate({ params: productIdParamSchema }), controller.getCatalogProduct);

module.exports = router;
