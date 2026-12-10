// /grade_codes

import path from "path";
import fs from "fs/promises";
import { callAI_grade } from "./callAI.js";

import DB from "./db.js";
import CONFIG from "../config.js";
import { writeAICallLog } from "./errorLog.js";

/**
 * Grade Codes
 * @param {string} uuid UUID
 * @param {Number} question_id n
 * @returns {void}
 */
export async function grade_codes(uuid, question_id) {
  try {
    // get question (internal id lookup, then strip internal id before sending to AI)
    const [q_rows] = await DB.query(DB.STMT.questions.get, [question_id]);
    if (!q_rows.length) throw "Question Not Found.";
    const rawQuestion = q_rows[0];
    const question = {
      uuid: rawQuestion.uuid,
      title: rawQuestion.title,
      description: rawQuestion.description,
      grades: typeof rawQuestion.grades === "string"
        ? JSON.parse(rawQuestion.grades)
        : rawQuestion.grades,
    };

    // all id obj
    /*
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
    */

    // fk_db[uuid].status = "processing";
    console.log(`[GDCs]Processing \`${uuid}\``);

    const [s_rows] = await DB.query(DB.STMT.submissions.get_by_qid, [
      question_id,
    ]);
    if (!s_rows.length) {
      // submissions.length == 0
      await DB.query(DB.STMT.jobs.update_status, ["completed", uuid]);
      return;
    }
    const submissions = [];

    for (const row of s_rows) {
      const file_path = path.join(CONFIG.PATH_SBM, `${row.file_path}.cpp`);
      const code = await fs.readFile(file_path, "utf-8");

      console.log(
        `[Debug]grade_codes.res:\n${JSON.stringify(
          {
            question_uuid: question.uuid,
            question, // judgement_rules,
            code, // submissions
          },
          null,
          2,
        )}\n`,
      );
      let rawResponseText = null;
      const aiStart = Date.now();
      try {
        const res = await callAI_grade(question.uuid, question, code, { skipCallLog: true });
        rawResponseText = res?.text ?? null;
        const ai_result = JSON.parse(rawResponseText);
        await writeAICallLog({
          status: "SUCCESS",
          durationMs: Date.now() - aiStart,
          source: "grade_codes",
          model: "Gemini",
          questionUuid: question.uuid,
          requestPayload: { question, code },
          studentCode: code,
          aiRawResponse: rawResponseText,
        });
      } catch (aiErr) {
        await writeAICallLog({
          status: "FAILED",
          durationMs: Date.now() - aiStart,
          source: "grade_codes",
          errorType: rawResponseText !== null ? "AI_PARSE_ERROR" : (aiErr?.errorType || "GEMINI_API_ERROR"),
          model: "Gemini",
          questionUuid: question.uuid,
          requestPayload: { question, code },
          error: aiErr,
          studentCode: code,
          aiRawResponse: rawResponseText,
        });
        throw aiErr;
      }
      // submissions.push({
      //   submission_id: row.id,
      //   code
      // });
    }

    // const res = await callAI_grade(question_id, judgement_rules, submissions);
    //#TODO @HERE

    /**
     *
     * @param {*} node Node
     * @returns {Number} score
    function _calculate_score(node) {
      switch (node.type) {
        case "not":
          {
            // node.value accept a <T>
            _calculate_score(node.value);
          }
          break;

        case "and":
        case "or":
        case "sum":
          {
            // node.value accept an Array<T>
            node.value.forEach((n_node) => _assign_id(n_node));
          }
          break;

        case "ai_judge":
          {
            // node.value accept a string
            judgement_rules.push({ rule_id: node.id, prompt: node.value });
          }
          break;
        // case 'regex': {} break;
        case "test_passed":
          {
            // node.value accept an Array{input, output}
            node.value.forEach((test) => {
              test.test_id = t_id;
              code_tests.push({
                test_id: t_id,
                node_id: node.id,
                input: test.input,
                output: test.output,
              });
              ++t_id;
            });
          }
          break;
        default:
          break;
      }
    }

    */
    // #TODO @TODO @HERE

    // fk_db[uuid].grade = grade;

    //w back
    // await fs.writeFile(grade_path, JSON.stringify(grade), 'utf-8');

    // await
    // fk_db[uuid].status = "completed";
    await DB.query(DB.STMT.jobs.update_status, ["completed", uuid]);
  } catch (e) {
    console.error(`[APP]❌/grade_codes/:>`, e);
    await DB.query(DB.STMT.jobs.update_status, ["failed", uuid]);
    // fk_db[uuid].status = "failed";
    // error_callback();
    throw e;
  }
}

export default {
  grade_codes,
};
