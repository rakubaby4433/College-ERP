const router = require('express').Router();
const { pool } = require('../db');
const asyncHandler = require('../middleware/asyncHandler');
const { authorize } = require('../middleware/auth');
const acc = require('../services/accounting');
const { toCents, fromCents, today } = require('../services/money');

const netPaid = async (extra = '', params = []) => {
  const [[r]] = await pool.query(
    `SELECT COALESCE(SUM(p.amount),0) AS s, COUNT(*) AS n FROM payments p
     LEFT JOIN payment_reversals r ON r.payment_id = p.id WHERE r.id IS NULL ${extra}`, params);
  return { total: r.s, count: r.n };
};

router.get('/admin', authorize('admin'), asyncHandler(async (_req, res) => {
  const [[s]] = await pool.query('SELECT COUNT(*) AS total, COALESCE(SUM(is_active),0) AS active FROM students');
  const inst = await acc.fetchInstallments(pool);
  res.json({
    total_students: s.total, active_students: Number(s.active),
    fees_collected: fromCents(toCents((await netPaid()).total)),
    outstanding_dues: fromCents(inst.reduce((a, i) => a + i.remaining_cents, 0)),
    overdue_amount: fromCents(inst.filter((i) => i.due_status === 'Overdue').reduce((a, i) => a + i.remaining_cents, 0)),
  });
}));

router.get('/accountant', authorize('accountant'), asyncHandler(async (_req, res) => {
  const t = today();
  const inst = await acc.fetchInstallments(pool);
  const todayPaid = await netPaid('AND p.payment_date = ?', [t]);
  const [[rec]] = await pool.query('SELECT COUNT(*) AS n FROM payments WHERE DATE(created_at) = CURDATE()');
  const due = inst.filter((i) => i.due_status === 'Overdue' || i.due_status === 'Due Today');
  res.json({
    todays_collection: fromCents(toCents(todayPaid.total)),
    pending_dues: fromCents(due.reduce((a, i) => a + i.remaining_cents, 0)),
    overdue_installments: inst.filter((i) => i.due_status === 'Overdue').length,
    payments_recorded_today: rec.n,
  });
}));

router.get('/student', authorize('student'), asyncHandler(async (req, res) => {
  const id = req.user.student_id;
  res.json({ student_id: id, summary: await acc.getStudentSummary(pool, id) });
}));

// Notifications are computed on the fly from installments and payments (no extra table).
router.get('/student/notifications', authorize('student'), asyncHandler(async (req, res) => {
  const id = req.user.student_id;
  const inst = await acc.fetchInstallments(pool, { studentId: id });
  const out = [];
  const t = new Date(today());
  for (const i of inst) {
    if (i.due_status === 'Overdue') out.push({ level: 'danger', message: `Installment #${i.installment_no} was due on ${i.due_date}. Outstanding: NPR ${i.remaining}.` });
    else if (i.due_status === 'Due Today') out.push({ level: 'warning', message: `Installment #${i.installment_no} is due today. Outstanding: NPR ${i.remaining}.` });
    else if (i.due_status === 'Upcoming' && (new Date(i.due_date) - t) / 86400000 <= 7) out.push({ level: 'info', message: `Installment #${i.installment_no} is due on ${i.due_date} (NPR ${i.remaining}).` });
  }
  const [recent] = await pool.query(
    `SELECT p.amount, p.receipt_no, p.payment_date, r.id IS NOT NULL AS reversed FROM payments p
     LEFT JOIN payment_reversals r ON r.payment_id = p.id
     WHERE p.student_id = ? AND p.created_at >= NOW() - INTERVAL 30 DAY ORDER BY p.id DESC`, [id]);
  for (const p of recent) {
    out.push({ level: p.reversed ? 'warning' : 'success',
      message: p.reversed ? `Payment ${p.receipt_no} (NPR ${p.amount}) was reversed.` : `Payment of NPR ${p.amount} received (${p.receipt_no}).` });
  }
  res.json(out);
}));

module.exports = router;
