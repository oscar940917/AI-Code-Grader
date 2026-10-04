import fs from 'fs';
import path from 'path';
import { exec, execSync } from 'child_process';

import CONFIG from '../config.js';

/**
 *  SB(Docker) compile and test
 * @name exeSB_cpp
 * @param {obj} topic_cases{ input, output } topic cases
 * @param {string} inputCode raw code
 * @returns {obj} { status, results[], message }
 */
export async function exeSB_cpp(
  topic_cases,  // []{ input, output } // standard
  inputCode   // cpp in raw
  // abandon // topicPath,  // .json    // topicPath: case[]{input,output}
) {
  fs.mkdirSync(CONFIG.PATH_SANDBOX, { recursive: true });

  // prepare file in SB folder
  const codePath = path.join(CONFIG.PATH_SANDBOX, 'solution.cpp');
  fs.writeFileSync(codePath, inputCode);

  // Docker CMD prepare
  const docker_CMD_compile =  // compile to /app/solution
    `docker run --rm --network none --memory="256m" \
  -v "${codePath}:/app/solution.cpp:ro" \
  -v "${CONFIG.PATH_SANDBOX}:/app" \
  gcc:latest \
  g++ /app/solution.cpp -o /app/solution`;

  // compile
  // at /app/solution
  try {
    execSync(docker_CMD_compile);
  } catch (cpl_err) {  // error
    return {
      status: "COMPILATION_ERROR",
      message: cpl_err.stderr ? cpl_err.stderr.toString() : "Compile failed",
    };
  }


  /**
   * run case for test data
   * @name runCase_cpp
   * @param {string} input test data
   * @returns Promise<obj{stdout, error}> // never reject w/o error
   */
  function runCase_cpp(input) {
    return new Promise((resolve, reject) => {
      const docker_CMD_run =  // run /app/solution
        `docker run --rm --network none --memory="256m" \
    -v "${CONFIG.PATH_SANDBOX}:/app" \
    gcc:latest \
    /app/solution`;

      const child = exec(docker_CMD_run, { timeout: 3000 },
        (error, stdout, stderr) => {
          resolve({
            stdout: stdout || "",
            error: error ? (stderr || error.message) : null
          });
        });
      child.stdin.write(input);
      child.stdin.end();
    });
  };

  // start testing cases
  const results = [];
  for (let i = 0; i < topic_cases?.length || 0; ++i) {
    // cases[].input;
    const run_res = await runCase_cpp(topic_cases[i]?.input || "");
    results.push({
      id: i,
      passed: (run_res.stdout == topic_cases[i].output),
      userOutput: run_res.stdout,
      standardOutput: topic_cases[i].output,
      error: run_res.error
    });
  }
  return {
    status: "SUCCESS",
    results,
  };
};


export default {
  exeSB_cpp,
};