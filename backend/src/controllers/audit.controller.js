const auditService = require('../services/audit.service');

async function listAuditLogs(req, res) {
  res.status(200).json(await auditService.listAuditLogs(req.validated.query));
}

module.exports = { listAuditLogs };
