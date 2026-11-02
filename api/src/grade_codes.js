// /grade_codes

import path from 'path';
import fs from 'fs/promises';

import CONFIG from '../config.js';

const SBM_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/submissions');
const GRD_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/grades');

export async function grade_codes(uuid, fk_db, question_id) {
  try {
    if (!fk_db[uuid]) return;
    // MUST change to DB
    await fs.mkdir(SBM_PATH, { recursive: true });
    const files = await fs.readdir(SBM_PATH, { withFileTypes: true });

    await fs.mkdir(GRD_PATH, { recursive: true });
    const grade_path = path.join(GRD_PATH, `${uuid}.json`);
    await fs.writeFile(grade_path, '{}', { encoding: 'utf-8', flag: 'wx' })
      .catch((e) => { if (e.code !== 'EEXIST') throw e; });

    const raw = await fs.readFile(grade_path, 'utf-8');
    const grade = JSON.parse(raw);

    fk_db[uuid].status = "processing";
    console.log(`[GDCs]Processing \`${uuid}\``);

    for (const file of files) {
      if (!file.isFile()) continue;
      const file_path = path.join(SBM_PATH, file.name);
      const raw = await fs.readFile(file_path, 'utf-8');
      const data = JSON.parse(raw);
      if (data?.question_id != question_id) continue;
      // data.user_id ?

      // send to AI
      // fake call AI
      const score = await (async () => {
        return Math.round(Math.random() * 100);
      })();

      grade.scores ??= {};
      grade.scores[data.user_id] = score;
    }

    fk_db[uuid].grade = grade;

    //w back
    await fs.writeFile(grade_path, JSON.stringify(grade), 'utf-8');

    // await
    fk_db[uuid].status = "complete";
  } catch (e) {
    console.error(`[APP]❌/grade_codes/:>${e}`);
    error_callback();
  };
};

export default {
  grade_codes,
};