const { checkConnection } = require('../db/pool');

/**
 * Liveness + dependency check. Returns 503 when the database is unreachable
 * so Docker / load balancers / the UI can tell the service is degraded.
 */
async function getHealth(req, res) {
  let database = 'up';
  try {
    await checkConnection();
  } catch (err) {
    database = 'down';
    req.log.error({ err }, 'Database health check failed');
  }

  const healthy = database === 'up';
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    service: 'ecom-support-backend',
    checks: { database },
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

module.exports = { getHealth };
