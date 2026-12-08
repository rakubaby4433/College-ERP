const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const config = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'erp_dev',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'college_erp',
  },

  encryptionKey: process.env.ENCRYPTION_KEY || '',
  jwtSecret: process.env.JWT_SECRET || '',
};

// Password-only key exchange is only acceptable on the loopback interface.
config.db.allowPublicKeyRetrieval = ['127.0.0.1', 'localhost'].includes(config.db.host);

if (!/^[0-9a-f]{64}$/i.test(config.encryptionKey)) {
  throw new Error('ENCRYPTION_KEY must be 64 hex characters. Run "npm run db:setup" or see .env.example');
}
if (config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters. Run "npm run db:setup" or see .env.example');
}
module.exports = config;
