const { pool } = require('../db/pool');

async function findAll(db = pool) {
  const { rows } = await db.query(
    `SELECT category,
            display_name       AS "displayName",
            return_window_days AS "returnWindowDays",
            is_returnable      AS "isReturnable",
            description
     FROM refund_policies
     ORDER BY category`
  );
  return rows;
}

/** @returns {Promise<Map<string, object>>} category → policy */
async function findAllAsMap(db = pool) {
  const rows = await findAll(db);
  return new Map(rows.map((p) => [p.category, p]));
}

module.exports = { findAll, findAllAsMap };
