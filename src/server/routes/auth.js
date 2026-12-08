const router = require('express').Router();
const bcrypt = require('bcrypt');
const { pool } = require('../db');
const { AppError } = require('../errors');
const asyncHandler = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { signToken, authenticate } = require('../middleware/auth');
const { logAudit } = require('../services/audit');
const v = require('../validators');
const { z } = require('zod');

// Simple in-memory brute-force protection: 5 failures => 15 minute lock per username.
const failures = new Map();
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

router.post('/login', validate(v.login), asyncHandler(async (req, res) => {
  const { username, password } = req.body;
  const f = failures.get(username);
  if (f && f.count >= MAX_FAILS && Date.now() - f.last < LOCK_MS) {
    throw new AppError(429, 'Too many failed attempts. Try again in 15 minutes.');
  }
  const [[user]] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH); // same cost whether or not the user exists
  if (!user || !user.is_active || !ok) {
    failures.set(username, { count: (f && Date.now() - f.last < LOCK_MS ? f.count : 0) + 1, last: Date.now() });
    throw new AppError(401, 'Invalid username or password');
  }
  failures.delete(username);
  await logAudit(null, user.id, 'LOGIN', 'user', user.id);
  res.json({
    token: signToken(user),
    user: { id: user.id, username: user.username, full_name: user.full_name, role: user.role, student_id: user.student_id },
  });
}));

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

router.post('/change-password', authenticate,
  validate(z.object({ current_password: z.string().min(1), new_password: v.password })),
  asyncHandler(async (req, res) => {
    const [[u]] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await bcrypt.compare(req.body.current_password, u.password_hash))) throw new AppError(400, 'Current password is incorrect');
    await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(req.body.new_password, 12), req.user.id]);
    await logAudit(null, req.user.id, 'PASSWORD_CHANGED', 'user', req.user.id);
    res.json({ ok: true });
  }));

module.exports = router;
