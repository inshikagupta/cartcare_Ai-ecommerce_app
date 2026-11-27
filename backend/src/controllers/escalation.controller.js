const escalationService = require('../services/escalation.service');
const escalationDecisionService = require('../services/escalationDecision.service');

const contextOf = (req) => ({ ip: req.ip, requestId: req.id });

async function listEscalations(req, res) {
  res.status(200).json(await escalationService.listEscalations(req.validated.query));
}

async function getEscalation(req, res) {
  res.status(200).json({ escalation: await escalationService.getEscalation(req.validated.params.id) });
}

async function decide(req, res) {
  const escalation = await escalationDecisionService.decide(req.user, req.validated.params.id, req.validated.body, contextOf(req));
  res.status(200).json({ escalation });
}

module.exports = { listEscalations, getEscalation, decide };
