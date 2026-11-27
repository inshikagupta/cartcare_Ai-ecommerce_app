const crypto = require('crypto');
const config = require('../config/env');

/**
 * SIMULATED payment gateway. There is NO connection to any real payment
 * provider and no money ever moves. It exists so the refund workflow can
 * demonstrate realistic behaviour: latency, a gateway reference on success,
 * and failures (PAYMENT_SIMULATOR_MODE=fail) that must never be reported
 * to the customer as success.
 *
 * @returns {Promise<{success: true, gatewayReference: string} | {success: false, errorCode: string}>}
 */
async function processRefund({ refundId, amountPaise }) {
  if (!refundId || !Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('Invalid refund payment request');
  }

  if (config.payment.simulatorLatencyMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, config.payment.simulatorLatencyMs));
  }

  if (config.payment.simulatorMode === 'fail') {
    return { success: false, errorCode: 'SIMULATED_GATEWAY_DECLINE' };
  }

  return { success: true, gatewayReference: `SIMREF-${crypto.randomBytes(6).toString('hex').toUpperCase()}` };
}

module.exports = { processRefund };
