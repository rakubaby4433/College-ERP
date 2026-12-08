const { pool } = require('../db');
const { fetchInstallments } = require('./accounting');
const { toCents, fromCents } = require('./money');

const num = (k, h) => ({ key: k, header: h, numeric: true });

async function studentFees({ course_id }) {
  const [students] = await pool.query(
    `SELECT s.id, s.registration_no, s.first_name, s.last_name, c.name AS course FROM students s
     JOIN courses c ON c.id = s.course_id ${course_id ? 'WHERE s.course_id = ?' : ''} ORDER BY s.registration_no`,
    course_id ? [Number(course_id)] : []);
  const inst = await fetchInstallments(pool);
  const rows = students.map((s) => {
    const mine = inst.filter((i) => i.student_id === s.id);
    const sum = (k) => mine.reduce((a, i) => a + toCents(i[k]), 0);
    const total = sum('amount_due'), adj = sum('adjusted'), paid = sum('paid');
    return { registration_no: s.registration_no, name: `${s.first_name} ${s.last_name}`, course: s.course,
      total: fromCents(total), adjusted: fromCents(adj), paid: fromCents(paid), outstanding: fromCents(total - adj - paid) };
  });
  return { title: 'Student Fee Report', rows, columns: [
    { key: 'registration_no', header: 'Reg No' }, { key: 'name', header: 'Student' }, { key: 'course', header: 'Course' },
    num('total', 'Assigned'), num('adjusted', 'Adjusted'), num('paid', 'Paid'), num('outstanding', 'Outstanding')] };
}

async function collection({ from, to }) {
  const [rows] = await pool.query(
    `SELECT p.payment_date AS date, COUNT(*) AS payments,
       SUM(CASE WHEN p.method='cash' THEN p.amount ELSE 0 END) AS cash,
       SUM(CASE WHEN p.method='bank_transfer' THEN p.amount ELSE 0 END) AS bank,
       SUM(p.amount) AS total
     FROM payments p LEFT JOIN payment_reversals r ON r.payment_id = p.id
     WHERE r.id IS NULL AND p.payment_date BETWEEN ? AND ? GROUP BY p.payment_date ORDER BY p.payment_date`,
    [from || '1900-01-01', to || '9999-12-31']);
  return { title: 'Fee Collection Report', rows: rows.map((r) => ({ ...r, cash: fromCents(toCents(r.cash)), bank: fromCents(toCents(r.bank)), total: fromCents(toCents(r.total)) })),
    columns: [{ key: 'date', header: 'Date' }, num('payments', 'Payments'), num('cash', 'Cash'), num('bank', 'Bank transfer'), num('total', 'Total')] };
}

async function outstanding() {
  const [students] = await pool.query('SELECT id, registration_no, first_name, last_name FROM students');
  const byId = new Map(students.map((s) => [s.id, s]));
  const rows = (await fetchInstallments(pool))
    .filter((i) => i.remaining_cents > 0 && i.due_status !== 'Upcoming')
    .map((i) => { const s = byId.get(i.student_id); return {
      registration_no: s.registration_no, name: `${s.first_name} ${s.last_name}`, installment: i.installment_no,
      due_date: i.due_date, remaining: i.remaining, status: i.due_status }; });
  return { title: 'Outstanding Dues Report', rows, columns: [
    { key: 'registration_no', header: 'Reg No' }, { key: 'name', header: 'Student' }, num('installment', 'Inst #'),
    { key: 'due_date', header: 'Due date' }, num('remaining', 'Outstanding'), { key: 'status', header: 'Status' }] };
}

async function transactions({ from, to }) {
  const [rows] = await pool.query(
    `SELECT p.receipt_no, p.payment_date, s.registration_no, CONCAT(s.first_name,' ',s.last_name) AS student,
       p.method, p.reference_no, p.amount, IF(r.id IS NULL,'Active','Reversed') AS status, u.username AS recorded_by
     FROM payments p JOIN students s ON s.id = p.student_id JOIN users u ON u.id = p.recorded_by
     LEFT JOIN payment_reversals r ON r.payment_id = p.id
     WHERE p.payment_date BETWEEN ? AND ? ORDER BY p.id`, [from || '1900-01-01', to || '9999-12-31']);
  return { title: 'Payment Transaction Report', rows: rows.map((r) => ({ ...r, reference_no: r.reference_no || '' })), columns: [
    { key: 'receipt_no', header: 'Receipt' }, { key: 'payment_date', header: 'Date' }, { key: 'registration_no', header: 'Reg No' },
    { key: 'student', header: 'Student' }, { key: 'method', header: 'Method' }, { key: 'reference_no', header: 'Reference' },
    num('amount', 'Amount'), { key: 'status', header: 'Status' }, { key: 'recorded_by', header: 'By' }] };
}

module.exports = { 'student-fees': studentFees, collection, outstanding, transactions };
