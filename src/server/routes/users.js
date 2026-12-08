const router = require('express').Router();
const bcrypt = require('bcrypt');
const { pool } = require('../db');
const { AppError } = require('../errors');
const asyncHandler = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { authorize } = require('../middleware/auth');
const { logAudit } = require('../services/audit');
const v = require('../validators');

router.use(authorize('admin'));

router.get('/', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query('SELECT id, username, full_name, role, student_id, is_active, created_at FROM users ORDER BY id');
  res.json(rows);
}));

// Admin/accountant accounts only; student accounts are created with the student.
router.post('/', validate(v.user), asyncHandler(async (req, res) => {
  const b = req.body;
  const [r] = await pool.execute('INSERT INTO users (username, password_hash, full_name, role) VALUES (?,?,?,?)',
    [b.username, await bcrypt.hash(b.password, 12), b.full_name, b.role]);
  await logAudit(null, req.user.id, 'USER_CREATED', 'user', r.insertId, { username: b.username, role: b.role });
  res.status(201).json({ id: r.insertId });
}));

router.patch('/:id', validate(v.userUpdate), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id && req.body.is_active === false) throw new AppError(400, 'You cannot deactivate your own account');
  const sets = [];
  const params = [];
  if (req.body.is_active !== undefined) { sets.push('is_active = ?'); params.push(req.body.is_active ? 1 : 0); }
  if (req.body.password) { sets.push('password_hash = ?'); params.push(await bcrypt.hash(req.body.password, 12)); }
  if (!sets.length) throw new AppError(400, 'Nothing to update');
  const [r] = await pool.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
  if (!r.affectedRows) throw new AppError(404, 'User not found');
  await logAudit(null, req.user.id, 'USER_UPDATED', 'user', id, { is_active: req.body.is_active, password_reset: !!req.body.password });
  res.json({ ok: true });
}));

module.exports = router;
