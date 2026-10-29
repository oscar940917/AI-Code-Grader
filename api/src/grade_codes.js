// /grade_codes

import path from 'path';
import fs from 'fs/promises';

import CONFIG from '../config.js';

const SBM_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/submissions');
const GRD_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/grades');

export async function grade_codes(id, fk_db, question_id) {
  try {
    if (!fk_db[id]) return;
    // MUST change to DB
    const files = await fs.readdir(SBM_PATH, { withFileTypes: true });

    const grade_path = path.join(GRD_PATH, `${id}.json`);
    await fs.writeFile(grade_path, '{}', { encoding: 'utf-8', flag: 'wx' })
      .catch((e) => { if (e !== 'EEXIST') throw e; });

    const grade = await fs.readFile(grade_path, 'utf-8');

    for (const file of files) {
      if (!file.isFile()) continue;
      const file_path = path.join(SBM_PATH, file.name);
      const raw = await fs.readFile(file_path, 'utf-8');
      const data = JSON.parse(raw);
      if (data?.question_id != question_id) continue;
      // data.user_id ?

      // fake call AI
      const result = await (async () => {
        return Math.random();
      })();
    }

    // send to AI

    // await
    fk_db[id].status = "complete";
  } catch (e) {
    console.error(`[APP]❌/grade_codes/:>${e}`);
    error_callback();
  };
};

export default {
  grade_codes,
};