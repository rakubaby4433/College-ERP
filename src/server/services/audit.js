const { pool } = require('../db');

// Pass the transaction connection so the audit row commits/rolls back with the business change.
async function logAudit(conn, userId, action, entityType, entityId, details = null) {
  await (conn || pool).execute(
    'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?,?,?,?,?)',
    [userId, action, entityType, entityId, details ? JSON.stringify(details) : null]
  );
}
module.exports = { logAudit };
