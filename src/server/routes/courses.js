const router = require('express').Router();
const { pool } = require('../db');
const { AppError } = require('../errors');
const asyncHandler = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { authorize } = require('../middleware/auth');
const { logAudit } = require('../services/audit');
const v = require('../validators');

const staff = authorize('admin', 'accountant');

router.get('/courses', staff, asyncHandler(async (_req, res) => {
  const [rows] = await pool.query('SELECT * FROM courses ORDER BY name');
  res.json(rows);
}));

router.post('/courses', authorize('admin'), validate(v.course), asyncHandler(async (req, res) => {
  const [r] = await pool.execute('INSERT INTO courses (name, duration_months) VALUES (?,?)', [req.body.name, req.body.duration_months]);
  await logAudit(null, req.user.id, 'COURSE_CREATED', 'course', r.insertId, req.body);
  res.status(201).json({ id: r.insertId });
}));

router.put('/courses/:id', authorize('admin'), validate(v.courseUpdate), asyncHandler(async (req, res) => {
  const b = req.body;
  const [r] = await pool.execute('UPDATE courses SET name=?, duration_months=?, is_active=? WHERE id=?',
    [b.name, b.duration_months, b.is_active ? 1 : 0, req.params.id]);
  if (!r.affectedRows) throw new AppError(404, 'Course not found');
  await logAudit(null, req.user.id, 'COURSE_UPDATED', 'course', Number(req.params.id), b);
  res.json({ ok: true });
}));

router.get('/fee-structures', staff, asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT cfs.*, c.name AS course_name FROM course_fee_structures cfs JOIN courses c ON c.id = cfs.course_id
     ${req.query.course_id ? 'WHERE cfs.course_id = ?' : ''} ORDER BY c.name, cfs.academic_year DESC`,
    req.query.course_id ? [Number(req.query.course_id)] : []);
  res.json(rows);
}));

router.post('/fee-structures', authorize('admin'), validate(v.structure), asyncHandler(async (req, res) => {
  const b = req.body;
  const [r] = await pool.execute('INSERT INTO course_fee_structures (course_id, academic_year, total_fee) VALUES (?,?,?)',
    [b.course_id, b.academic_year, b.total_fee.toFixed(2)]);
  await logAudit(null, req.user.id, 'FEE_STRUCTURE_CREATED', 'course_fee_structure', r.insertId, b);
  res.status(201).json({ id: r.insertId });
}));

module.exports = router;
