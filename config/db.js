const mysql = require('mysql2/promise');
require('dotenv').config();

const useSsl = process.env.DB_SSL === 'true';

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'Jadhav@123',
  database: process.env.DB_NAME || 'smart_roster_db',
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10
});

module.exports = pool;