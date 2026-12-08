const { encrypt, decrypt } = require('./crypto');

const SELECT = `SELECT s.*, c.name AS course_name, u.id AS user_id, u.username
  FROM students s JOIN courses c ON c.id = s.course_id LEFT JOIN users u ON u.student_id = s.id`;

function present(row) {
  const { phone_enc, address_enc, guardian_phone_enc, ...rest } = row;
  return { ...rest, phone: decrypt(phone_enc), address: decrypt(address_enc), guardian_phone: decrypt(guardian_phone_enc) };
}

function toColumns(d) {
  return [d.registration_no, d.first_name, d.last_name, d.date_of_birth, d.gender, encrypt(d.phone),
    d.email || null, encrypt(d.address), d.guardian_name, encrypt(d.guardian_phone), d.course_id, d.enrollment_date];
}

module.exports = { SELECT, present, toColumns };
