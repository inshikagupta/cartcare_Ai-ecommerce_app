const AppError = require('../utils/AppError');
const escalationRepository = require('../repositories/escalation.repository');
const escalationService = require('./escalation.service');
const refundService = require('./refund.service');

/**
 * Single entry point for a staff decision on an escalation:
 *  - request_info → ask the customer a question (escalation waits)
 *  - approve / reject on a REFUND escalation → refund approval/rejection
 *    (re-validated, transactional, payment simulated on approval)
 *  - approve / reject on a general escalation → resolved, human takes over
 */
async function decide(staffUser, escalationId, { decision, note }, context) {
  const escalation = await escalationRepository.findById(escalationId);
  if (!escalation) throw AppError.notFound('Escalation not found', 'ESCALATION_NOT_FOUND');
  if (escalation.status === 'resolved') {
    throw AppError.conflict('This escalation has already been decided', 'ESCALATION_ALREADY_RESOLVED');
  }

  if (decision === 'request_info') return escalationService.requestInfo(staffUser, escalationId, { note }, context);

  if (escalation.refundId) {
    if (decision === 'approve') await refundService.approveRefund(staffUser, escalation.refundId, { note }, context);
    else await refundService.rejectRefund(staffUser, escalation.refundId, { note }, context);
    return escalationService.getEscalation(escalationId);
  }

  return escalationService.resolveGeneral(
    staffUser, escalationId, { decision: decision === 'approve' ? 'approved' : 'rejected', note }, context
  );
}

module.exports = { decide };
