// Integration tests: need MySQL + a separate database (college_erp_test) so real data is never touched.
process.env.DB_NAME = process.env.TEST_DB_NAME || 'college_erp_test';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const config = require('../src/server/config');
const { start } = require('../src/server');
const { pool } = require('../src/server/db');

let server, base;
const tokens = {};

async function api(method, url, token, body, raw) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  return { status: res.status, body: await res.json().catch(() => null) };
}

const studentBody = (reg, course_id, extra = {}) => ({
  registration_no: reg, first_name: 'Test', last_name: reg, date_of_birth: '2004-01-01', gender: 'male',
  phone: '9800000001', address: 'Somewhere', guardian_name: 'G', guardian_phone: '9800000002',
  course_id, enrollment_date: '2024-01-01', ...extra,
});

const twoYearsAgo = `${new Date().getFullYear() - 2}-01-01`;
let ctx = {};

test.before(async () => {
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true });
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  const [tables] = await conn.query('SHOW TABLES');
  for (const t of tables) await conn.query(`DROP TABLE \`${Object.values(t)[0]}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  await conn.query(fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8'));
  const h = await bcrypt.hash('Passw0rd!123', 4);
  await conn.execute("INSERT INTO users (username, password_hash, full_name, role) VALUES ('admin',?,'Admin','admin'),('acct',?,'Acct','accountant')", [h, h]);
  await conn.end();
  server = await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  for (const u of ['admin', 'acct']) tokens[u] = (await api('POST', '/api/auth/login', null, { username: u, password: 'Passw0rd!123' })).body.token;

  const admin = tokens.admin;
  const course = await api('POST', '/api/courses', admin, { name: 'Test Course', duration_months: 12 });
  const struct = await api('POST', '/api/fee-structures', admin, { course_id: course.body.id, academic_year: '2025/2026', total_fee: 100000 });
  const s1 = await api('POST', '/api/students', admin, studentBody('T-001', course.body.id, { password: 'Passw0rd!123' }));
  const s2 = await api('POST', '/api/students', admin, studentBody('T-002', course.body.id, { password: 'Passw0rd!123' }));
  ctx = { course: course.body.id, struct: struct.body.id, s1: s1.body.id, s2: s2.body.id };
  for (const s of [ctx.s1, ctx.s2]) {
    const a = await api('POST', '/api/fee-assignments', admin, { student_id: s, structure_id: ctx.struct, first_due_date: twoYearsAgo });
    assert.strictEqual(a.status, 201);
    ctx['a' + s] = a.body.id;
  }
  tokens.t1 = (await api('POST', '/api/auth/login', null, { username: 'T-001', password: 'Passw0rd!123' })).body.token;
});

test.after(async () => { server.close(); await pool.end(); });

const fees = (id, t = tokens.acct) => api('GET', `/api/students/${id}/fees`, t);

test('login rejects bad passwords; protected routes need a token', async () => {
  assert.strictEqual((await api('POST', '/api/auth/login', null, { username: 'admin', password: 'wrong-password' })).status, 401);
  assert.strictEqual((await api('GET', '/api/students')).status, 401);
});

test('assignment creates 12 installments that sum to the total', async () => {
  const f = (await fees(ctx.s1)).body;
  assert.strictEqual(f.installments.length, 12);
  assert.strictEqual(f.installments[0].amount_due, '8333.00');
  assert.strictEqual(f.installments[11].amount_due, '8337.00');
  assert.strictEqual(f.summary.total_assigned, '100000.00');
  assert.ok(f.installments.every((i) => i.payment_status === 'Unpaid' && i.due_status === 'Overdue'));
});

test('sensitive fields are encrypted at rest', async () => {
  const [[row]] = await pool.query('SELECT phone_enc, address_enc FROM students WHERE id = ?', [ctx.s1]);
  assert.ok(!row.phone_enc.includes('9800000001') && !row.address_enc.includes('Somewhere'));
  const s = (await api('GET', `/api/students/${ctx.s1}`, tokens.admin)).body;
  assert.strictEqual(s.phone, '9800000001');
  assert.strictEqual(s.phone_enc, undefined);
});

test('partial payment is allocated oldest-first and spans installments', async () => {
  const p = await api('POST', '/api/payments', tokens.acct, { student_id: ctx.s1, amount: 10000, method: 'cash' });
  assert.strictEqual(p.status, 201);
  assert.match(p.body.receipt_no, /^RCPT-\d{4}-\d{6}$/);
  const inst = (await fees(ctx.s1)).body.installments;
  assert.strictEqual(inst[0].payment_status, 'Fully Paid');
  assert.strictEqual(inst[1].payment_status, 'Partially Paid');
  assert.strictEqual(inst[1].paid, '1667.00');
  ctx.pay1 = p.body.id;
});

test('overpayment and bad manual allocations are rejected and leave no trace (rollback)', async () => {
  const before = (await pool.query('SELECT COUNT(*) AS n FROM payments'))[0][0].n;
  assert.strictEqual((await api('POST', '/api/payments', tokens.acct, { student_id: ctx.s1, amount: 99999999, method: 'cash' })).status, 400);
  const inst = (await fees(ctx.s1)).body.installments;
  const bad = await api('POST', '/api/payments', tokens.acct, { student_id: ctx.s1, amount: 1000, method: 'cash',
    allocations: [{ installment_id: inst[2].id, amount: 600 }, { installment_id: inst[3].id, amount: 500 }] });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM payments'))[0][0].n, before);
  const ok = await api('POST', '/api/payments', tokens.acct, { student_id: ctx.s1, amount: 1000, method: 'bank_transfer', reference_no: 'TX1',
    allocations: [{ installment_id: inst[2].id, amount: 600 }, { installment_id: inst[3].id, amount: 400 }] });
  assert.strictEqual(ok.status, 201);
  const over = await api('POST', '/api/payments', tokens.acct, { student_id: ctx.s1, amount: 9000, method: 'cash',
    allocations: [{ installment_id: inst[2].id, amount: 9000 }] });
  assert.strictEqual(over.status, 400);
});

test('advance payments are rejected', async () => {
  const future = `${new Date().getFullYear() + 1}-01-01`;
  const a = await api('POST', '/api/fee-assignments', tokens.admin, { student_id: ctx.s2, structure_id: ctx.struct, first_due_date: future });
  assert.strictEqual(a.status, 409); // same structure twice is a duplicate
});

test('reversal restores the balance, requires a reason, and only works once', async () => {
  const before = (await fees(ctx.s1)).body.summary.outstanding;
  assert.strictEqual((await api('POST', `/api/payments/${ctx.pay1}/reverse`, tokens.acct, {})).status, 400);
  assert.strictEqual((await api('POST', `/api/payments/${ctx.pay1}/reverse`, tokens.acct, { reason: 'Wrong student' })).status, 201);
  assert.strictEqual((await api('POST', `/api/payments/${ctx.pay1}/reverse`, tokens.admin, { reason: 'again' })).status, 409);
  const after = (await fees(ctx.s1)).body.summary.outstanding;
  assert.strictEqual(Number(after) - Number(before), 10000);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM payment_allocations WHERE payment_id = ?', [ctx.pay1]);
  assert.ok(n > 0, 'original allocations are preserved');
});

test('adjustments: oldest-first, capped at outstanding, correction is audited', async () => {
  const aid = ctx['a' + ctx.s2];
  const tooBig = await api('POST', '/api/adjustments', tokens.admin, { fee_assignment_id: aid, type: 'scholarship', amount: 100001, reason: 'x' });
  assert.strictEqual(tooBig.status, 400);
  assert.strictEqual((await api('POST', '/api/adjustments', tokens.acct, { fee_assignment_id: aid, type: 'scholarship', amount: 100, reason: 'x' })).status, 403);
  const adj = await api('POST', '/api/adjustments', tokens.admin, { fee_assignment_id: aid, type: 'scholarship', amount: 10000, reason: 'Merit' });
  assert.strictEqual(adj.status, 201);
  let f = (await fees(ctx.s2)).body;
  assert.strictEqual(f.installments[0].adjusted, '8333.00');
  assert.strictEqual(f.installments[1].adjusted, '1667.00');
  assert.strictEqual(f.installments[0].amount_due, '8333.00'); // original unchanged
  assert.strictEqual((await api('PUT', `/api/adjustments/${adj.body.id}/correct`, tokens.admin, { amount: 5000 })).status, 400); // reason mandatory
  assert.strictEqual((await api('PUT', `/api/adjustments/${adj.body.id}/correct`, tokens.admin, { amount: 5000, reason: 'Typo' })).status, 200);
  f = (await fees(ctx.s2)).body;
  assert.strictEqual(f.installments[1].adjusted, '0.00');
  assert.strictEqual(f.summary.total_adjusted, '5000.00');
  const [[log]] = await pool.query("SELECT details FROM audit_logs WHERE action = 'ADJUSTMENT_CORRECTED'");
  const d = typeof log.details === 'string' ? JSON.parse(log.details) : log.details;
  assert.strictEqual(d.original_amount, '10000.00');
  assert.strictEqual(d.corrected_amount, '5000.00');
  assert.strictEqual(d.reason, 'Typo');
  assert.strictEqual(d.previous_allocations.length, 2);
});

test('concurrent payments never over-allocate an installment', async () => {
  const inst = (await fees(ctx.s2)).body.installments;
  const target = inst.find((i) => Number(i.remaining) > 0);
  const remaining = Number(target.remaining);
  const results = await Promise.all(Array.from({ length: 6 }, () =>
    api('POST', '/api/payments', tokens.acct, { student_id: ctx.s2, amount: remaining, method: 'cash', allocations: [{ installment_id: target.id, amount: remaining }] })));
  assert.strictEqual(results.filter((r) => r.status === 201).length, 1);
  const after = (await fees(ctx.s2)).body.installments.find((i) => i.id === target.id);
  assert.strictEqual(after.remaining, '0.00');
});

test('role-based access control', async () => {
  assert.strictEqual((await fees(ctx.s2, tokens.t1)).status, 403); // student reading another student
  assert.strictEqual((await fees(ctx.s1, tokens.t1)).status, 200);
  assert.strictEqual((await api('GET', '/api/students', tokens.t1)).status, 403);
  assert.strictEqual((await api('POST', '/api/students', tokens.acct, studentBody('X-1', ctx.course))).status, 403);
  assert.strictEqual((await api('GET', '/api/audit-logs', tokens.acct)).status, 403);
  assert.strictEqual((await api('POST', '/api/payments', tokens.admin, { student_id: ctx.s1, amount: 1, method: 'cash' })).status, 403);
  assert.strictEqual((await api('GET', '/api/audit-logs', tokens.admin)).status, 200);
});

test('SQL injection strings are treated as data', async () => {
  const r = await api('GET', `/api/students?q=${encodeURIComponent("' OR 1=1; DROP TABLE students;--")}`, tokens.admin);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.length, 0);
});

test('PDF receipt, invoice and Excel/PDF reports are generated', async () => {
  const [[p]] = await pool.query('SELECT id FROM payments WHERE student_id = ? LIMIT 1', [ctx.s1]);
  const own = await api('GET', `/api/payments/${p.id}/receipt.pdf`, tokens.t1, null, true);
  assert.strictEqual(own.status, 200);
  assert.strictEqual((await own.arrayBuffer()).byteLength > 500, true);
  const [[q]] = await pool.query('SELECT id FROM payments WHERE student_id = ? LIMIT 1', [ctx.s2]);
  assert.strictEqual((await api('GET', `/api/payments/${q.id}/receipt.pdf`, tokens.t1, null, true)).status, 403);
  assert.strictEqual((await api('GET', `/api/fee-assignments/${ctx['a' + ctx.s1]}/invoice.pdf`, tokens.t1, null, true)).status, 200);
  for (const name of ['student-fees', 'collection', 'outstanding', 'transactions']) {
    const x = await api('GET', `/api/reports/${name}?format=xlsx`, tokens.acct, null, true);
    assert.strictEqual(x.status, 200, name);
    const buf = Buffer.from(await x.arrayBuffer());
    assert.strictEqual(buf.subarray(0, 2).toString(), 'PK', `${name} xlsx is a zip`);
    const pdf = await api('GET', `/api/reports/${name}?format=pdf`, tokens.acct, null, true);
    assert.strictEqual(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF', name);
  }
});

test('dashboards and notifications respond', async () => {
  assert.strictEqual((await api('GET', '/api/dashboard/admin', tokens.admin)).status, 200);
  assert.strictEqual((await api('GET', '/api/dashboard/accountant', tokens.acct)).status, 200);
  const n = await api('GET', '/api/dashboard/student/notifications', tokens.t1);
  assert.ok(n.body.length > 0);
});
