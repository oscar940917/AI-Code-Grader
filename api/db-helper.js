// MySQL Database Helper
import 'dotenv/config';
import path from 'path';
import fs from 'fs/promises';
import MySQL from 'mysql2/promise';

const config = {
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  ssl: {
    rejectUnauthorized: false // ca.pem
    // ca: fs.readFileSync(__dirname + '/ca.pem')
  },
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

(async() => {
  let connection;
  try {
    console.log('[DB]login ing...');
    connection = await MySQL.createConnection(config);
    console.log('[DB]login ed');

    const [rows] = await connection.execute(`SHOW DATABASES`);
    console.log(rows);
  } catch(e) { console.error(e); } finally {
    await connection.end();
    console.log('[DB]END');
  }
})();