const mysql = require('mysql2/promise');
const config = require('./config');

// One pool shared by the whole backend. dateStrings keeps DATE columns as 'YYYY-MM-DD'.
const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
  timezone: 'Z',
});

// Runs fn(conn) inside a transaction: COMMIT on success, ROLLBACK on any error.
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    // READ COMMITTED: after a row lock is granted, later reads see what the previous transaction committed.
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, withTransaction };
