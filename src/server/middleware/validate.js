const { AppError } = require('../errors');

const validate = (schema) => (req, _res, next) => {
  const r = schema.safeParse(req.body);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    return next(new AppError(400, msg));
  }
  req.body = r.data;
  next();
};
module.exports = { validate };
