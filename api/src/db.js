// /db.js
import fs from 'fs';
import path from 'path';
import MySQL from 'mysql2/promise';

import CONFIG from '../config.js';



class Database {
  constructor() {
    this.pool = null;
    this.isInitialized = false;
    this.STMT = {};
  };

  async begin(config) {
    if (this.isInitialized) return;
    try {
      this.pool = MySQL.createPool({
        host: config.HOST,
        port: config.PORT,
        user: config.USER,
        password: config.PASSWORD,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
      });
    } catch(e) { console.error(`[DB]❌/begin():>\n${e}`); }
  };
};

export default {
  db,
  STMT,
  begin,
};