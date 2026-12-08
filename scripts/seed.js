// Usage: npm run db:seed  - loads DEMO data (never run on a real database). All demo passwords: Passw0rd!123
const bcrypt = require('bcrypt');
const { pool } = require('../src/server/db');
const { encrypt } = require('../src/server/services/crypto');
const acc = require('../src/server/services/accounting');
const { addMonths, today } = require('../src/server/services/money');

(async () => {
  const hash = await bcrypt.hash('Passw0rd!123', 12);
  const [[admin]] = await pool.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  if (!admin) throw new Error('Run "npm run db:setup" first');
  await pool.execute("INSERT IGNORE INTO users (username, password_hash, full_name, role) VALUES ('accountant', ?, 'Anita Accountant', 'accountant')", [hash]);
  const [[acct]] = await pool.query("SELECT id FROM users WHERE username = 'accountant'");

  await pool.execute("INSERT IGNORE INTO courses (name, duration_months) VALUES ('BSc Computer Science', 48), ('BBA', 48)");
  const [[cs]] = await pool.query("SELECT id FROM courses WHERE name = 'BSc Computer Science'");
  const [[bba]] = await pool.query("SELECT id FROM courses WHERE name = 'BBA'");
  await pool.execute('INSERT IGNORE INTO course_fee_structures (course_id, academic_year, total_fee) VALUES (?,?,?), (?,?,?)',
    [cs.id, '2025/2026', '100000.00', bba.id, '2025/2026', '84000.00']);

  const people = [['CS-001', 'Ram', 'Sharma', cs.id], ['CS-002', 'Sita', 'Karki', cs.id], ['BBA-001', 'Hari', 'Thapa', bba.id]];
  for (const [reg, first, last, course] of people) {
    const [r] = await pool.execute(
      `INSERT IGNORE INTO students (registration_no, first_name, last_name, date_of_birth, gender, phone_enc, email, address_enc,
        guardian_name, guardian_phone_enc, course_id, enrollment_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [reg, first, last, '2005-04-12', first === 'Sita' ? 'female' : 'male', encrypt('9800000000'), null, encrypt('Kathmandu'), 'Guardian ' + last, encrypt('9811111111'), course, '2025-07-01']);
    if (r.insertId) await pool.execute('INSERT INTO users (username, password_hash, full_name, role, student_id) VALUES (?,?,?,?,?)', [reg, hash, `${first} ${last}`, 'student', r.insertId]);
  }
  const [students] = await pool.query('SELECT s.id, s.registration_no, cfs.id AS sid FROM students s JOIN course_fee_structures cfs ON cfs.course_id = s.course_id');
  const first = addMonths(today(), -3).slice(0, 8) + '01'; // first installment 3 months ago => some overdue
  for (const s of students) {
    try { await acc.createFeeAssignment(admin.id, { student_id: s.id, structure_id: s.sid, first_due_date: first }); }
    catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
  }
  const [[ram]] = await pool.query("SELECT id FROM students WHERE registration_no = 'CS-001'");
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM payments WHERE student_id = ?', [ram.id]);
  if (!n) await acc.recordPayment(acct.id, { student_id: ram.id, amount: 12000, method: 'cash' });
  console.log('Seeded. Logins: admin (see setup), accountant / Passw0rd!123, CS-001 / Passw0rd!123');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
