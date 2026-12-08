// Usage: npm run db:setup   (optionally ADMIN_PASSWORD=... npm run db:setup)
// 1) creates .env secrets if missing  2) creates tables  3) creates the first admin if none exists
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  fs.copyFileSync(path.join(__dirname, '..', '.env.example'), envPath);
  console.log('Created .env from .env.example - edit DB_PASSWORD, then re-run this command.');
}
let env = fs.readFileSync(envPath, 'utf8');
const fill = (name, value) => {
  const re = new RegExp(`^${name}=.*$`, 'm');
  if (!re.test(env) || /^[^=]+=\s*$/m.test(env.match(re)[0])) {
    env = re.test(env) ? env.replace(re, `${name}=${value}`) : `${env}\n${name}=${value}\n`;
    console.log(`Generated ${name}. Back up .env: losing ENCRYPTION_KEY makes encrypted student data unreadable.`);
  }
};
fill('ENCRYPTION_KEY', crypto.randomBytes(32).toString('hex'));
fill('JWT_SECRET', crypto.randomBytes(48).toString('hex'));
fs.writeFileSync(envPath, env, { mode: 0o600 });
require('dotenv').config({ path: envPath, override: true, quiet: true });

(async () => {
  const mysql = require('mysql2/promise');
  const bcrypt = require('bcrypt');
  const config = require('../src/server/config');
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true });
  await conn.query(fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8'));
  console.log('Tables are ready.');
  const [[{ n }]] = await conn.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
  if (!n) {
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    await conn.execute('INSERT INTO users (username, password_hash, full_name, role) VALUES (?,?,?,?)',
      ['admin', await bcrypt.hash(password, 12), 'System Administrator', 'admin']);
    console.log(`Created admin user. username: admin   password: ${password}`);
    console.log('Log in and change this password.');
  }
  await conn.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
