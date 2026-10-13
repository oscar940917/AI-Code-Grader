// /routes/api/questions.js
import path from 'path';
import fs from 'fs/promises';
// import FS from 'fs';
import express from 'express';
// import SQLite3b from 'better-sqlite3';
import SQLite from 'node:sqlite';
import { randomUUID } from 'crypto';

import CONFIG from '../../../config.js';
import { auth, checkRole } from '../../auth.js';
import { Roles } from '../../users.js';
import { getFilename } from '../../utils.js';

const router = express.Router();

// TMP used, id:name getter
const PATH_topic = path.resolve(CONFIG.PATH_ROOT, '../data/topic');
const PATH_topic_index = path.resolve(PATH_topic, 'topic_index.db');
const DB = (() => {
  const db = new SQLite.DatabaseSync(PATH_topic_index);
  db.exec(`
  CREATE TABLE IF NOT EXISTS topic_index (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT
  )`);

  const db_insert = db.prepare('INSERT INTO topic_index (filename) VALUES (?)');
  const db_select = db.prepare('SELECT filename FROM topic_index WHERE id = ?');
  const db_remove = db.prepare('DELETE FROM topic_index WHERE id = ?');

  return {
    // return id
    insert: (filename) => {
      const res = db_insert.run(filename);
      return res.lastInsertRowid;
    },
    // get filename
    findBy_id: (id) => {
      const row = db_select.get(id);
      return row ? row.filename : null;
    },
    // return changes
    remove: (id) => {
      const res = db_remove.run(id);
      return res.changes;
    },

    // close db
    close: () => {
      db.close();
    },
  };
})();

/**
 * @typedef {Object} Question
 * @property {string} id    - ID
 * @property {string} tittle
 * @property {string} description
 */


/**
 * /api/q/:id | get Question by ID
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
async function getQuestion_by_id(req, res) {  //auth,
  try {
    const id = req.params.id;
    const filename = DB.findBy_id(id);
    if (!filename) return res.status(404).json({
      message: 'Question Not found',
    });

    const raw = await fs.readFile(path.resolve(PATH_topic, `${filename}.json`));
    const data = JSON.parse(raw);
    const question = {
      id,
      title: data.title ?? "",
      description: data.description ?? "",
    };

    // 200 OK
    return res.status(200).json({
      message: 'data sent',
      question,
    });
  } catch (e) { console.error(e); }
};

/**
 * /api/q/create | create new Question
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
async function createQuestion(req, res) {
  try {
    const {
      filename: raw_filename,
      tittle,
      description,
      cases,
    } = req.body;
    // database
    const data = {
      tittle,
      description,
      cases
    };
    const filename = getFilename(raw_filename) || randomUUID();
    const filepath = path.resolve(PATH_topic, `${filename}.json`);

    await fs.writeFile(filepath, JSON.stringify(data), { flag: 'wx', encoding: 'utf-8' });

    const id = DB.insert(filename);

    // 201 created
    return res.status(201).json({
      message: 'Question created',
      changes: 1,
      id,
    });
  } catch (e) {
    if (e.code === 'EEXIST') {
      // 409 conflict
      return res.status(409).json({
        message: 'filename already exists, please try others',
        changes: 0
      });
    }
    return res.status(500).end();
  }
};

/**
 * /api/q/edit | edit the Question
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
async function editQuestion(req, res) {};

/**
 * /api/q/delete | delete the Question
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<any>}
 */
async function deleteQuestion(req, res) {};





// get questions' data
router.get('/:id', getQuestion_by_id);

router.post('/admin/create', checkRole(Roles.Admin), createQuestion);

router.patch('/admin/edit', checkRole(Roles.Admin), editQuestion);

router.delete('/admin/delete', checkRole(Roles.Admin), deleteQuestion);



export default router;