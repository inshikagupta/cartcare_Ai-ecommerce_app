const { Router } = require('express');
const controller = require('../controllers/policy.controller');
const authenticate = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { searchPolicyQuerySchema } = require('../validators/policy.schemas');

const router = Router();

// Public: the policy is customer-facing information and must be inspectable.
router.get('/', controller.getPolicy);
// Logged-in users only: may trigger a (paid) embedding call in vector mode.
router.get('/search', authenticate, validate({ query: searchPolicyQuerySchema }), controller.searchPolicy);

module.exports = router;
