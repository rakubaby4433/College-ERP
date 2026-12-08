const router = require('express').Router();
const bcrypt = require('bcrypt');
const { pool, withTransaction } = require('../db');
const { AppError } = require('../errors');
const asyncHandler = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { authorize } = require('../middleware/auth');
const { logAudit } = require('../services/audit');
const { SELECT, present, toColumns } = require('../services/students');
const { fetchInstallments, getStudentSummary } = require('../services/accounting');
const v = require('../validators');

const staff = authorize('admin', 'accountant');

// Students may only read their own records; staff may read anyone's.
function ownOrStaff(req, _res, next) {
  const id = Number(req.params.id);
  if (req.user.role === 'student' && req.user.student_id !== id) return next(new AppError(403, 'You can only view your own records'));
  next();
}

router.get('/', staff, asyncHandler(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.q) {
    where.push('(s.registration_no LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ?)');
    const like = `%${String(req.query.q).slice(0, 50)}%`;
    params.push(like, like, like);
  }
  if (req.query.course_id) { where.push('s.course_id = ?'); params.push(Number(req.query.course_id)); }
  if (req.query.active === '1' || req.query.active === '0') { where.push('s.is_active = ?'); params.push(Number(req.query.active)); }
  const [rows] = await pool.query(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.registration_no LIMIT 500`, params);
  res.json(rows.map(present));
}));

router.get('/:id', ownOrStaff, asyncHandler(async (req, res) => {
  const [[row]] = await pool.query(`${SELECT} WHERE s.id = ?`, [req.params.id]);
  if (!row) throw new AppError(404, 'Student not found');
  res.json(present(row));
}));

router.post('/', authorize('admin'), validate(v.student), asyncHandler(async (req, res) => {
  const d = req.body;
  const result = await withTransaction(async (conn) => {
    const [r] = await conn.execute(
      `INSERT INTO students (registration_no, first_name, last_name, date_of_birth, gender, phone_enc, email,
        address_enc, guardian_name, guardian_phone_enc, course_id, enrollment_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, toColumns(d));
    if (d.password) { // optional student login: username = registration number
      await conn.execute('INSERT INTO users (username, password_hash, full_name, role, student_id) VALUES (?,?,?,?,?)',
        [d.registration_no, await bcrypt.hash(d.password, 12), `${d.first_name} ${d.last_name}`, 'student', r.insertId]);
    }
    await logAudit(conn, req.user.id, 'STUDENT_CREATED', 'student', r.insertId, { registration_no: d.registration_no });
    return r.insertId;
  });
  res.status(201).json({ id: result });
}));

router.put('/:id', authorize('admin'), validate(v.studentUpdate), asyncHandler(async (req, res) => {
  const [r] = await pool.execute(
    `UPDATE students SET registration_no=?, first_name=?, last_name=?, date_of_birth=?, gender=?, phone_enc=?, email=?,
      address_enc=?, guardian_name=?, guardian_phone_enc=?, course_id=?, enrollment_date=? WHERE id=?`,
    [...toColumns(req.body), req.params.id]);
  if (!r.affectedRows) throw new AppError(404, 'Student not found');
  await logAudit(null, req.user.id, 'STUDENT_UPDATED', 'student', Number(req.params.id));
  res.json({ ok: true });
}));

// Students are never deleted; deactivation preserves financial history.
router.patch('/:id/status', authorize('admin'), validate(v.status), asyncHandler(async (req, res) => {
  const [r] = await pool.execute('UPDATE students SET is_active = ? WHERE id = ?', [req.body.is_active ? 1 : 0, req.params.id]);
  if (!r.affectedRows) throw new AppError(404, 'Student not found');
  await logAudit(null, req.user.id, req.body.is_active ? 'STUDENT_ACTIVATED' : 'STUDENT_DEACTIVATED', 'student', Number(req.params.id));
  res.json({ ok: true });
}));

router.get('/:id/fees', ownOrStaff, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [assignments] = await pool.query(
    `SELECT fa.id, fa.total_fee, fa.first_due_date, cfs.academic_year FROM fee_assignments fa
     JOIN course_fee_structures cfs ON cfs.id = fa.structure_id WHERE fa.student_id = ? ORDER BY fa.id`, [id]);
  const [adjustments] = await pool.query(
    `SELECT a.* FROM fee_adjustments a JOIN fee_assignments fa ON fa.id = a.fee_assignment_id WHERE fa.student_id = ? ORDER BY a.id`, [id]);
  res.json({
    summary: await getStudentSummary(pool, id),
    assignments,
    adjustments,
    installments: (await fetchInstallments(pool, { studentId: id })).map(({ remaining_cents, ...i }) => i),
  });
}));

router.get('/:id/payments', ownOrStaff, asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.id, p.amount, p.payment_date, p.method, p.reference_no, p.receipt_no, p.created_at,
       r.id IS NOT NULL AS reversed, r.reason AS reversal_reason
     FROM payments p LEFT JOIN payment_reversals r ON r.payment_id = p.id
     WHERE p.student_id = ? ORDER BY p.id DESC`, [req.params.id]);
  res.json(rows.map((r) => ({ ...r, reversed: !!r.reversed })));
}));

module.exports = router;
