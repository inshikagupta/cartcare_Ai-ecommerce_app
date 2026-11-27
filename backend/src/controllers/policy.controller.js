const policyService = require('../services/policy.service');

async function getPolicy(req, res) {
  res.status(200).json(await policyService.getPublicPolicy());
}

/** Same retrieval the AI uses — lets anyone inspect what the AI is given. */
async function searchPolicy(req, res) {
  const { category, q } = req.validated.query;
  res.status(200).json(await policyService.searchPolicy(category, q));
}

module.exports = { getPolicy, searchPolicy };
