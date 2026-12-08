const jwt = require('jsonwebtoken');
const config = require('../config');
const { pool } = require('../db');
const { AppError } = require('../errors');

function signToken(user) {
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: '8h', algorithm: 'HS256' });
}

// Verifies the Bearer token, then re-reads the user so deactivated accounts lose access immediately.
async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new AppError(401, 'Authentication required');
    let payload;
    try { payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }); }
    catch { throw new AppError(401, 'Invalid or expired session'); }
    const [[user]] = await pool.query(
      'SELECT id, username, full_name, role, student_id, is_active FROM users WHERE id = ?', [payload.sub]);
    if (!user || !user.is_active) throw new AppError(401, 'Account not available');
    req.user = user;
    next();
  } catch (e) { next(e); }
}

const authorize = (...roles) => (req, _res, next) =>
  roles.includes(req.user.role) ? next() : next(new AppError(403, 'You do not have permission for this action'));

module.exports = { signToken, authenticate, authorize };
