const config = require('../config/env');
const logger = require('../config/logger');
const { runAutoFulfilment } = require('../services/ordering.service');

const INTERVAL_MS = 15000;

/** Starts the simulated courier (ORDER_AUTO_FULFILMENT=true). Returns a stop function. */
function startOrderFulfilmentJob() {
  if (!config.orders.autoFulfilment) {
    logger.info('Automatic order fulfilment is disabled');
    return () => {};
  }
  logger.info({ shipAfterSeconds: config.orders.autoShipAfterSeconds, deliverAfterSeconds: config.orders.autoDeliverAfterSeconds }, 'Automatic order fulfilment started');

  let running = false;
  const timer = setInterval(async () => {
    if (running) return; // never overlap runs
    running = true;
    try {
      const result = await runAutoFulfilment();
      if (result.shipped || result.delivered) logger.info(result, 'Orders advanced by fulfilment job');
    } catch (err) {
      logger.error({ err: { message: err.message, code: err.code } }, 'Order fulfilment run failed');
    } finally {
      running = false;
    }
  }, INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { startOrderFulfilmentJob };
