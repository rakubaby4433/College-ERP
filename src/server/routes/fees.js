const router = require('express').Router();
const { pool } = require('../db');
const { AppError } = require('../errors');
const asyncHandler = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { authorize } = require('../middleware/auth');
const acc = require('../services/accounting');
const { SELECT, present } = require('../services/students');
const { invoicePdf } = require('../services/pdf');
const v = require('../validators');

router.post('/fee-assignments', authorize('admin'), validate(v.assignment), asyncHandler(async (req, res) => {
  res.status(201).json(await acc.createFeeAssignment(req.user.id, req.body));
}));

router.get('/fee-assignments/:id/invoice.pdf', asyncHandler(async (req, res) => {
  const [[fa]] = await pool.query(
    `SELECT fa.*, cfs.academic_year FROM fee_assignments fa JOIN course_fee_structures cfs ON cfs.id = fa.structure_id WHERE fa.id = ?`, [req.params.id]);
  if (!fa) throw new AppError(404, 'Fee assignment not found');
  if (req.user.role === 'student' && req.user.student_id !== fa.student_id) throw new AppError(403, 'Not your invoice');
  const [[student]] = await pool.query(`${SELECT} WHERE s.id = ?`, [fa.student_id]);
  const installments = await acc.fetchInstallments(pool, { assignmentId: fa.id });
  const [adjustments] = await pool.query('SELECT * FROM fee_adjustments WHERE fee_assignment_id = ?', [fa.id]);
  res.type('pdf').send(await invoicePdf({ student: present(student), assignment: fa, installments, adjustments }));
}));

router.post('/adjustments', authorize('admin'), validate(v.adjustment), asyncHandler(async (req, res) => {
  res.status(201).json(await acc.createAdjustment(req.user.id, req.body));
}));

router.put('/adjustments/:id/correct', authorize('admin'), validate(v.correction), asyncHandler(async (req, res) => {
  res.json(await acc.correctAdjustment(req.user.id, Number(req.params.id), req.body));
}));

module.exports = router;
