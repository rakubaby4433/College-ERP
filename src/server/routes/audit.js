const router = require('express').Router();
const { pool } = require('../db');
const asyncHandler = require('../middleware/asyncHandler');
const { authorize } = require('../middleware/auth');

router.get('/', authorize('admin'), asyncHandler(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.action) { where.push('a.action = ?'); params.push(String(req.query.action)); }
  if (req.query.entity_type) { where.push('a.entity_type = ?'); params.push(String(req.query.entity_type)); }
  const [rows] = await pool.query(
    `SELECT a.id, a.created_at, u.username, a.action, a.entity_type, a.entity_id, a.details
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT 300`, params);
  res.json(rows);
}));
module.exports = router;
