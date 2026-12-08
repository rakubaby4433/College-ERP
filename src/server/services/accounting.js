// Core fee-accounting logic. Every money-changing function runs in ONE MySQL transaction.
const crypto = require('crypto');
const { pool, withTransaction } = require('../db');
const { AppError } = require('../errors');
const { logAudit } = require('./audit');
const { toCents, fromCents, splitInstallments, addMonths, today } = require('./money');

const INSTALLMENT_SQL = `
  SELECT i.id, i.fee_assignment_id, i.installment_no, i.due_date, i.amount_due, fa.student_id,
    COALESCE((SELECT SUM(pa.amount) FROM payment_allocations pa
              JOIN payments p ON p.id = pa.payment_id
              WHERE pa.installment_id = i.id
                AND NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = p.id)), 0) AS paid,
    COALESCE((SELECT SUM(aa.amount) FROM adjustment_allocations aa WHERE aa.installment_id = i.id), 0) AS adjusted
  FROM installments i JOIN fee_assignments fa ON fa.id = i.fee_assignment_id`;

// Payment status and due status are never stored: they are derived from allocations here.
function decorate(row, now = today()) {
  const due = toCents(row.amount_due);
  const paid = toCents(row.paid);
  const adjusted = toCents(row.adjusted);
  const remaining = due - paid - adjusted;
  const payment_status = remaining <= 0 ? 'Fully Paid' : paid + adjusted > 0 ? 'Partially Paid' : 'Unpaid';
  let due_status = 'Settled';
  if (remaining > 0) due_status = row.due_date < now ? 'Overdue' : row.due_date === now ? 'Due Today' : 'Upcoming';
  return {
    id: row.id,
    fee_assignment_id: row.fee_assignment_id,
    student_id: row.student_id,
    installment_no: row.installment_no,
    due_date: row.due_date,
    amount_due: fromCents(due),
    paid: fromCents(paid),
    adjusted: fromCents(adjusted),
    remaining: fromCents(Math.max(remaining, 0)),
    remaining_cents: Math.max(remaining, 0),
    payment_status,
    due_status,
  };
}

async function fetchInstallments(db, { studentId, assignmentId } = {}) {
  const where = [];
  const params = [];
  if (studentId) { where.push('fa.student_id = ?'); params.push(studentId); }
  if (assignmentId) { where.push('fa.id = ?'); params.push(assignmentId); }
  const sql = `${INSTALLMENT_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.due_date, i.id`;
  const [rows] = await db.query(sql, params);
  return rows.map((r) => decorate(r));
}

// Locks all installments of a student so concurrent payments/adjustments for the same student queue up.
async function lockStudent(conn, studentId) {
  await conn.query(
    `SELECT i.id FROM installments i JOIN fee_assignments fa ON fa.id = i.fee_assignment_id
     WHERE fa.student_id = ? ORDER BY i.id FOR UPDATE`, [studentId]);
}

async function getStudentSummary(db, studentId) {
  const inst = await fetchInstallments(db, { studentId });
  const sum = (k) => inst.reduce((s, i) => s + toCents(i[k]), 0);
  const totalAssigned = sum('amount_due');
  const adjusted = sum('adjusted');
  const paid = sum('paid');
  return {
    total_assigned: fromCents(totalAssigned),
    total_adjusted: fromCents(adjusted),
    total_paid: fromCents(paid),
    outstanding: fromCents(totalAssigned - adjusted - paid),
    overdue: fromCents(inst.filter((i) => i.due_status === 'Overdue').reduce((s, i) => s + i.remaining_cents, 0)),
  };
}

async function createFeeAssignment(userId, { student_id, structure_id, first_due_date }) {
  return withTransaction(async (conn) => {
    const [[student]] = await conn.query('SELECT id, course_id, is_active FROM students WHERE id = ? FOR UPDATE', [student_id]);
    if (!student) throw new AppError(404, 'Student not found');
    if (!student.is_active) throw new AppError(400, 'Student is inactive');
    const [[structure]] = await conn.query('SELECT * FROM course_fee_structures WHERE id = ?', [structure_id]);
    if (!structure) throw new AppError(404, 'Fee structure not found');
    if (structure.course_id !== student.course_id) throw new AppError(400, "Fee structure belongs to a different course than the student's");

    const [res] = await conn.execute(
      'INSERT INTO fee_assignments (student_id, structure_id, total_fee, first_due_date, created_by) VALUES (?,?,?,?,?)',
      [student_id, structure_id, structure.total_fee, first_due_date, userId]);
    const amounts = splitInstallments(toCents(structure.total_fee));
    for (let n = 0; n < 12; n++) {
      await conn.execute(
        'INSERT INTO installments (fee_assignment_id, installment_no, due_date, amount_due) VALUES (?,?,?,?)',
        [res.insertId, n + 1, addMonths(first_due_date, n), fromCents(amounts[n])]);
    }
    await logAudit(conn, userId, 'FEE_ASSIGNED', 'fee_assignment', res.insertId, { student_id, structure_id, total_fee: structure.total_fee });
    return { id: res.insertId };
  });
}

async function recordPayment(userId, { student_id, amount, payment_date, method, reference_no, allocations }) {
  const date = payment_date || today();
  if (date > today()) throw new AppError(400, 'Payment date cannot be in the future');
  const amountC = toCents(amount);

  return withTransaction(async (conn) => {
    const [[student]] = await conn.query('SELECT id, is_active FROM students WHERE id = ?', [student_id]);
    if (!student) throw new AppError(404, 'Student not found');
    if (!student.is_active) throw new AppError(400, 'Student is inactive');

    await lockStudent(conn, student_id);
    const eligible = (await fetchInstallments(conn, { studentId: student_id }))
      .filter((i) => i.remaining_cents > 0 && i.due_date <= date); // no advance payments
    const eligibleTotal = eligible.reduce((s, i) => s + i.remaining_cents, 0);
    if (amountC > eligibleTotal) {
      throw new AppError(400, `Amount exceeds the due/overdue balance (${fromCents(eligibleTotal)}). Advance payments are not supported.`);
    }

    let plan = [];
    if (allocations && allocations.length) {
      const seen = new Set();
      let sum = 0;
      for (const a of allocations) {
        const inst = eligible.find((i) => i.id === a.installment_id);
        const ac = toCents(a.amount);
        if (!inst) throw new AppError(400, `Installment ${a.installment_id} is not an eligible due/overdue installment of this student`);
        if (seen.has(a.installment_id)) throw new AppError(400, 'Duplicate installment in allocations');
        if (ac <= 0 || ac > inst.remaining_cents) throw new AppError(400, `Allocation to installment ${inst.installment_no} exceeds its remaining balance`);
        seen.add(a.installment_id);
        sum += ac;
        plan.push({ installment_id: inst.id, cents: ac });
      }
      if (sum !== amountC) throw new AppError(400, 'Allocations must add up exactly to the payment amount');
    } else {
      let left = amountC;
      for (const i of eligible) { // oldest first (already ordered by due date)
        if (left <= 0) break;
        const take = Math.min(left, i.remaining_cents);
        plan.push({ installment_id: i.id, cents: take });
        left -= take;
      }
    }

    const [res] = await conn.execute(
      'INSERT INTO payments (student_id, amount, payment_date, method, reference_no, receipt_no, recorded_by) VALUES (?,?,?,?,?,?,?)',
      [student_id, fromCents(amountC), date, method, reference_no || null, `TMP-${crypto.randomUUID()}`, userId]);
    const receiptNo = `RCPT-${date.slice(0, 4)}-${String(res.insertId).padStart(6, '0')}`;
    await conn.execute('UPDATE payments SET receipt_no = ? WHERE id = ?', [receiptNo, res.insertId]);
    for (const p of plan) {
      await conn.execute('INSERT INTO payment_allocations (payment_id, installment_id, amount) VALUES (?,?,?)',
        [res.insertId, p.installment_id, fromCents(p.cents)]);
    }
    await logAudit(conn, userId, 'PAYMENT_RECORDED', 'payment', res.insertId, {
      student_id, amount: fromCents(amountC), receipt_no: receiptNo, method,
      allocations: plan.map((p) => ({ installment_id: p.installment_id, amount: fromCents(p.cents) })),
    });
    return { id: res.insertId, receipt_no: receiptNo };
  });
}

async function reversePayment(userId, paymentId, reason) {
  return withTransaction(async (conn) => {
    const [[payment]] = await conn.query('SELECT * FROM payments WHERE id = ?', [paymentId]);
    if (!payment) throw new AppError(404, 'Payment not found');
    await lockStudent(conn, payment.student_id);
    const [[existing]] = await conn.query('SELECT id FROM payment_reversals WHERE payment_id = ?', [paymentId]);
    if (existing) throw new AppError(409, 'Payment has already been reversed');
    const [res] = await conn.execute('INSERT INTO payment_reversals (payment_id, reason, reversed_by) VALUES (?,?,?)', [paymentId, reason, userId]);
    await logAudit(conn, userId, 'PAYMENT_REVERSED', 'payment', paymentId, { reversal_id: res.insertId, amount: payment.amount, receipt_no: payment.receipt_no, reason });
    return { id: res.insertId };
  });
}

// Oldest-first allocation of an amount over an assignment's installments (any installment with a balance).
function allocateOldestFirst(installments, amountC) {
  const out = [];
  let left = amountC;
  for (const i of installments) {
    if (left <= 0) break;
    if (i.remaining_cents <= 0) continue;
    const take = Math.min(left, i.remaining_cents);
    out.push({ installment_id: i.id, cents: take });
    left -= take;
  }
  return out;
}

async function loadAssignment(conn, assignmentId) {
  const [[fa]] = await conn.query('SELECT id, student_id FROM fee_assignments WHERE id = ?', [assignmentId]);
  if (!fa) throw new AppError(404, 'Fee assignment not found');
  return fa;
}

async function createAdjustment(userId, { fee_assignment_id, type, amount, reason }) {
  const amountC = toCents(amount);
  return withTransaction(async (conn) => {
    const fa = await loadAssignment(conn, fee_assignment_id);
    await lockStudent(conn, fa.student_id);
    const inst = await fetchInstallments(conn, { assignmentId: fee_assignment_id });
    const outstanding = inst.reduce((s, i) => s + i.remaining_cents, 0);
    if (amountC > outstanding) throw new AppError(400, `Adjustment exceeds the outstanding balance (${fromCents(outstanding)})`);
    const plan = allocateOldestFirst(inst, amountC);

    const [res] = await conn.execute(
      'INSERT INTO fee_adjustments (fee_assignment_id, type, amount, reason, approved_by) VALUES (?,?,?,?,?)',
      [fee_assignment_id, type, fromCents(amountC), reason, userId]);
    for (const p of plan) {
      await conn.execute('INSERT INTO adjustment_allocations (adjustment_id, installment_id, amount) VALUES (?,?,?)',
        [res.insertId, p.installment_id, fromCents(p.cents)]);
    }
    await logAudit(conn, userId, 'ADJUSTMENT_APPROVED', 'fee_adjustment', res.insertId, {
      fee_assignment_id, type, amount: fromCents(amountC), reason,
      allocations: plan.map((p) => ({ installment_id: p.installment_id, amount: fromCents(p.cents) })),
    });
    return { id: res.insertId };
  });
}

async function correctAdjustment(userId, adjustmentId, { amount, reason }) {
  const newC = toCents(amount);
  return withTransaction(async (conn) => {
    const [[adj]] = await conn.query('SELECT * FROM fee_adjustments WHERE id = ?', [adjustmentId]);
    if (!adj) throw new AppError(404, 'Adjustment not found');
    const fa = await loadAssignment(conn, adj.fee_assignment_id);
    await lockStudent(conn, fa.student_id);

    const [oldAllocs] = await conn.query('SELECT installment_id, amount FROM adjustment_allocations WHERE adjustment_id = ?', [adjustmentId]);
    await conn.execute('DELETE FROM adjustment_allocations WHERE adjustment_id = ?', [adjustmentId]);

    const inst = await fetchInstallments(conn, { assignmentId: adj.fee_assignment_id }); // now without the old allocations
    const outstanding = inst.reduce((s, i) => s + i.remaining_cents, 0);
    if (newC > outstanding) throw new AppError(400, `Corrected amount exceeds the outstanding balance (${fromCents(outstanding)})`);
    const plan = allocateOldestFirst(inst, newC);
    for (const p of plan) {
      await conn.execute('INSERT INTO adjustment_allocations (adjustment_id, installment_id, amount) VALUES (?,?,?)',
        [adjustmentId, p.installment_id, fromCents(p.cents)]);
    }
    await conn.execute('UPDATE fee_adjustments SET amount = ? WHERE id = ?', [fromCents(newC), adjustmentId]);
    await logAudit(conn, userId, 'ADJUSTMENT_CORRECTED', 'fee_adjustment', adjustmentId, {
      original_amount: adj.amount, corrected_amount: fromCents(newC), reason,
      corrected_by: userId, corrected_at: new Date().toISOString(),
      previous_allocations: oldAllocs,
      new_allocations: plan.map((p) => ({ installment_id: p.installment_id, amount: fromCents(p.cents) })),
    });
    return { id: adjustmentId };
  });
}

module.exports = {
  fetchInstallments, getStudentSummary, createFeeAssignment, recordPayment,
  reversePayment, createAdjustment, correctAdjustment, decorate, pool,
};
