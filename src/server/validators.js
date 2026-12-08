const { z } = require('zod');

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');
const money = z.coerce.number().positive('Amount must be greater than zero').max(99999999.99)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'At most 2 decimal places');
const id = z.coerce.number().int().positive();
const text = (max = 150) => z.string().trim().min(1).max(max);
const password = z.string().min(8, 'Password must be at least 8 characters').max(72);
const phone = z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Invalid phone number');

const studentFields = {
  registration_no: text(30),
  first_name: text(80),
  last_name: text(80),
  date_of_birth: date,
  gender: z.enum(['male', 'female', 'other']),
  phone,
  email: z.string().trim().email().max(150).nullish().or(z.literal('')),
  address: text(1000),
  guardian_name: text(150),
  guardian_phone: phone,
  course_id: id,
  enrollment_date: date,
};

module.exports = {
  password,
  login: z.object({ username: text(50), password: z.string().min(1).max(72) }),
  student: z.object({ ...studentFields, password: password.optional().or(z.literal('')) }),
  studentUpdate: z.object(studentFields),
  status: z.object({ is_active: z.boolean() }),
  course: z.object({ name: text(150), duration_months: z.coerce.number().int().positive().max(120) }),
  courseUpdate: z.object({ name: text(150), duration_months: z.coerce.number().int().positive().max(120), is_active: z.boolean() }),
  structure: z.object({ course_id: id, academic_year: z.string().regex(/^\d{4}\/\d{4}$/, 'Use format 2025/2026'), total_fee: money }),
  assignment: z.object({ student_id: id, structure_id: id, first_due_date: date }),
  user: z.object({
    username: text(50), full_name: text(150), password,
    role: z.enum(['admin', 'accountant']),
  }),
  userUpdate: z.object({ is_active: z.boolean().optional(), password: password.optional() }),
  payment: z.object({
    student_id: id, amount: money, payment_date: date.optional(),
    method: z.enum(['cash', 'bank_transfer']),
    reference_no: z.string().trim().max(80).optional().or(z.literal('')),
    allocations: z.array(z.object({ installment_id: id, amount: money })).optional(),
  }),
  reversal: z.object({ reason: text(500) }),
  adjustment: z.object({ fee_assignment_id: id, type: z.enum(['scholarship', 'deduction']), amount: money, reason: text(500) }),
  correction: z.object({ amount: money, reason: text(500) }),
};
