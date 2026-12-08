const router = require('express').Router();
const asyncHandler = require('../middleware/asyncHandler');
const { authorize } = require('../middleware/auth');
const { AppError } = require('../errors');
const reports = require('../services/reports');
const { reportPdf } = require('../services/pdf');
const { reportXlsx } = require('../services/excel');

router.use(authorize('admin', 'accountant'));

router.get('/:name', asyncHandler(async (req, res) => {
  const fn = Object.hasOwn(reports, req.params.name) ? reports[req.params.name] : null;
  if (!fn) throw new AppError(404, 'Unknown report');
  const data = await fn(req.query);
  const format = req.query.format || 'json';
  if (format === 'pdf') return res.type('pdf').send(await reportPdf(data));
  if (format === 'xlsx') {
    return res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await reportXlsx(data));
  }
  res.json(data);
}));

module.exports = router;
