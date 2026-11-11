// /db.js
import fs from 'fs/promises';
import path from 'path';
import MySQL from 'mysql2/promise';

import CONFIG from '../config.js';
import { cleanSQL } from './utils.js';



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
        database: config.DATABASE,
        waitForConnections: true,
        multipleStatements: true, // multi-command
        connectionLimit: 10,
        queueLimit: 0,
      });

      // init SQL
      const rawSQL_init = await fs.readFile(
        path.join(CONFIG.PATH_SQL, 'init.sql'), 'utf-8'
      ).catch((e) => {
        if (e.code === 'ENOENT') return '';
        else throw e;
      });
      const SQL_init = cleanSQL(rawSQL_init);
      if (SQL_init) await this.pool.query(SQL_init);

      // once SQL
      const rawSQL_once = await fs.readFile(
        path.join(CONFIG.PATH_SQL, 'once.sql'), 'utf-8'
      ).catch((e) => {
        if (e.code === 'ENOENT') return '';
        else throw e;
      });
      const SQL_once = cleanSQL(rawSQL_once);
      if (SQL_once) await this.pool.query(SQL_once);
      fs.rename(path.join(CONFIG.PATH_SQL, 'once.sql'), path.join(CONFIG.PATH_SQL, 'once.sql.d'));

      const _f_recursive = async (cPath, node) => {
        try {
          const files = await fs.readdir(cPath, { withFileTypes: true });
          for (const file of files) {
            if (file.isDirectory()) {
              if (file.name.startsWith('.')) continue;
              node[file.name] ??= {};
              await _f_recursive(path.join(cPath, file.name), node[file.name]);
            } else {
              if (!file.name.endsWith('.sql')) continue;
              const str = await fs.readFile(path.join(cPath, file.name), 'utf-8');
              const stmt_name = path.basename(file.name, '.sql');
              node[stmt_name] = await this.pool.prepare(str);
            }
          }
        } catch (e) { console.error(`[DB]❌/begin()/_f_recursive():>\n`, e); }
      };

      await _f_recursive(CONFIG.PATH_SQL, this.STMT);
      this.isInitialized = true;
    } catch (e) { console.error(`[DB]❌/begin():>\n`, e); }
  };
};

export const database = new Database();
export default database;