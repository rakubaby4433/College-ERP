const path = require('path');
const express = require('express');
const { AppError } = require('./errors');
const { authenticate } = require('./middleware/auth');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; frame-src 'self' blob:; object-src 'self' blob:; img-src 'self' data:; connect-src 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
    });
    next();
  });

  app.use('/api/auth', require('./routes/auth'));
  const api = express.Router();
  api.use(authenticate);
  api.use('/students', require('./routes/students'));
  api.use('/', require('./routes/courses'));
  api.use('/', require('./routes/fees'));
  api.use('/payments', require('./routes/payments'));
  api.use('/users', require('./routes/users'));
  api.use('/reports', require('./routes/reports'));
  api.use('/audit-logs', require('./routes/audit'));
  api.use('/dashboard', require('./routes/dashboard'));
  app.use('/api', api);
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'Not found')));

  app.use(express.static(path.join(__dirname, '..', '..', 'public')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A record with this value already exists' });
    if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'Referenced record does not exist' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
module.exports = { createApp };
