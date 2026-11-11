// /grade_codes

import path from 'path';
import fs from 'fs/promises';
import { callAI_grade } from './callAI.js'

import CONFIG from '../config.js';

const SBM_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/submissions');
const GRD_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/grades');
const QUS_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/questions');


/**
 * Grade Codes
 * @param {string} uuid UUID
 * @param {Object} fk_db obj
 * @param {Number} question_id n
 * @returns {void}
 */
export async function grade_codes(uuid, fk_db, question_id) {//, error_callback
  try {
    if (!fk_db[uuid]) return;
    // MUST change to DB
    await fs.mkdir(SBM_PATH, { recursive: true });
    const files = await fs.readdir(SBM_PATH, { withFileTypes: true });

    const question = JSON.parse(await fs.readFile(path.join(
      QUS_PATH,
      `${question_id}.json`
    ), 'utf-8'));

    // all id obj
    const code_tests = [];
    const judgement_rules = [];
    let t_id = 1;  // test ID
    let cdr_id = 1; // condition rule ID
    function _assign_id(node) {
      node.id = cdr_id++;
      switch (node.type) {
        case 'not': {
          // node.value accept a <T>
          _assign_id(node.value);
        } break;

        case 'and': case 'or':
        case 'sum': {
          // node.value accept an Array<T>
          node.value.forEach(n_node => _assign_id(n_node));
        } break;

        case 'ai_judge': {
          // node.value accept a string
          judgement_rules.push({ rule_id: node.id, prompt: node.value });
        } break;
        // case 'regex': {} break;
        case 'test_passed': {
          // node.value accept an Array{input, output}
          node.value.forEach(test => {
            test.test_id = t_id;
            code_tests.push({
              test_id: t_id,
              node_id: node.id,
              input: test.input,
              output: test.output
            });
            ++t_id;
          });
        } break;
        default: break;
      }
    };// recursive id set


    // assign ID for every node of the grade rules
    _assign_id(question?.grades);

    await fs.mkdir(GRD_PATH, { recursive: true });
    const grade_path = path.join(GRD_PATH, `${uuid}.json`);
    await fs.writeFile(grade_path, '{}', { encoding: 'utf-8', flag: 'wx' })
      .catch((e) => { if (e.code !== 'EEXIST') throw e; });

    const raw = await fs.readFile(grade_path, 'utf-8');
    const grade = JSON.parse(raw);

    fk_db[uuid].status = "processing";
    console.log(`[GDCs]Processing \`${uuid}\``);

    const submissions = [];

    for (const file of files) {
      if (!file.isFile()) continue;
      const file_path = path.join(SBM_PATH, file.name);
      const raw = await fs.readFile(file_path, 'utf-8');
      const data = JSON.parse(raw);
      if (data?.question_id != question_id) continue;
      // data.user_id ?

      submissions.push({
        submission_id: Number.parseInt(file.name),
        code: data.code
      });



      // const [sb_res, ai_res] = await new Promise.all([]);
      // send to AI
      // fake call AI
      // const score = await (async () => {
      //   return Math.round(Math.random() * 100);
      // })();

      // grade.scores ??= {};
      // grade.scores[data.user_id] = score;
    }

    console.log(`[Debug]grade_codes.res:\n${JSON.stringify({
      question_id,
      judgement_rules,
      submissions
    }, null, 2)}\n`);

    const res = await callAI_grade(question_id, judgement_rules, submissions);
    const ai_result = JSON.parse(res);
    //#TODO @HERE


    /**
     * 
     * @param {*} node Node
     * @returns {Number} score
     */
    function _calculate_score(node) {
      switch (node.type) {
        case 'not': {
          // node.value accept a <T>
          _calculate_score(node.value);
        } break;

        case 'and': case 'or':
        case 'sum': {
          // node.value accept an Array<T>
          node.value.forEach(n_node => _assign_id(n_node));
        } break;

        case 'ai_judge': {
          // node.value accept a string
          judgement_rules.push({ rule_id: node.id, prompt: node.value });
        } break;
        // case 'regex': {} break;
        case 'test_passed': {
          // node.value accept an Array{input, output}
          node.value.forEach(test => {
            test.test_id = t_id;
            code_tests.push({
              test_id: t_id,
              node_id: node.id,
              input: test.input,
              output: test.output
            });
            ++t_id;
          });
        } break;
        default: break;
      }
    }
    // #TODO @TODO @HERE


    // fk_db[uuid].grade = grade;

    //w back
    // await fs.writeFile(grade_path, JSON.stringify(grade), 'utf-8');

    // await
    fk_db[uuid].status = "completed";
  } catch (e) {
    console.error(`[APP]❌/grade_codes/:>`, e);
    fk_db[uuid].status = "failed";
    // error_callback();
    throw e;
  };
};

export default {
  grade_codes,
};