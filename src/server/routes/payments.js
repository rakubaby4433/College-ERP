const router = require('express').Router();
const { pool } = require('../db');
const { AppError } = require('../errors');
const asyncHandler = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { authorize } = require('../middleware/auth');
const acc = require('../services/accounting');
const { SELECT, present } = require('../services/students');
const { receiptPdf } = require('../services/pdf');
const v = require('../validators');

router.get('/', authorize('admin', 'accountant'), asyncHandler(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.student_id) { where.push('p.student_id = ?'); params.push(Number(req.query.student_id)); }
  if (req.query.date) { where.push('p.payment_date = ?'); params.push(String(req.query.date)); }
  const [rows] = await pool.query(
    `SELECT p.id, p.student_id, s.registration_no, CONCAT(s.first_name,' ',s.last_name) AS student_name, p.amount, p.payment_date,
       p.method, p.reference_no, p.receipt_no, u.username AS recorded_by, r.id IS NOT NULL AS reversed, r.reason AS reversal_reason
     FROM payments p JOIN students s ON s.id = p.student_id JOIN users u ON u.id = p.recorded_by
     LEFT JOIN payment_reversals r ON r.payment_id = p.id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC LIMIT 500`, params);
  res.json(rows.map((r) => ({ ...r, reversed: !!r.reversed })));
}));

router.post('/', authorize('accountant'), validate(v.payment), asyncHandler(async (req, res) => {
  res.status(201).json(await acc.recordPayment(req.user.id, req.body));
}));

router.post('/:id/reverse', authorize('admin', 'accountant'), validate(v.reversal), asyncHandler(async (req, res) => {
  res.status(201).json(await acc.reversePayment(req.user.id, Number(req.params.id), req.body.reason));
}));

router.get('/:id/receipt.pdf', asyncHandler(async (req, res) => {
  const [[payment]] = await pool.query(
    `SELECT p.*, r.id IS NOT NULL AS reversed, r.reason AS reversal_reason FROM payments p
     LEFT JOIN payment_reversals r ON r.payment_id = p.id WHERE p.id = ?`, [req.params.id]);
  if (!payment) throw new AppError(404, 'Payment not found');
  if (req.user.role === 'student' && req.user.student_id !== payment.student_id) throw new AppError(403, 'Not your receipt');
  const [[student]] = await pool.query(`${SELECT} WHERE s.id = ?`, [payment.student_id]);
  const [allocations] = await pool.query(
    `SELECT pa.amount, i.installment_no, i.due_date FROM payment_allocations pa
     JOIN installments i ON i.id = pa.installment_id WHERE pa.payment_id = ? ORDER BY i.installment_no`, [payment.id]);
  res.type('pdf').send(await receiptPdf({ payment: { ...payment, reversed: !!payment.reversed }, student: present(student), allocations }));
}));

module.exports = router;
