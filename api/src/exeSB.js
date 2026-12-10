import fs from 'fs/promises';
import path from 'path';
import { exec } from 'child_process';
import { randomUUID } from 'node:crypto';

import CONFIG from '../config.js';

// detect when docker binary/daemon isn't available so we don't confuse it with student syntax errors
function isDockerUnavailableError(err, stderr = '') {
  const combined = `${err?.code || ''} ${err?.message || ''} ${stderr || ''}`.toLowerCase();
  return (
    err?.code === 'ENOENT'
    || combined.includes('cannot connect to the docker daemon')
    || combined.includes('docker_engine')
    || combined.includes('error during connect')
    || combined.includes('is not recognized as an internal or external command')
    || combined.includes('docker: not found')
    || combined.includes('failed to connect to the docker api')
  );
}

// normalize CRLF vs LF and trailing blank lines for fair output comparison
function normalizeOutput(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').trimEnd();
}

// promise wrapper for exec so compiling never blocks the Node event loop
function execAsync(cmd, options = {}) {
  return new Promise((resolve, reject) => {
    exec(cmd, options, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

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
  // use an isolated per-run folder so concurrent exam grading calls don't overwrite each other
  const runDir = path.join(CONFIG.PATH_SANDBOX, randomUUID());
  await fs.mkdir(runDir, { recursive: true });

  try {
    // prepare file in SB folder
    const codePath = path.join(runDir, 'solution.cpp');
    await fs.writeFile(codePath, String(inputCode ?? ''), 'utf-8');

    // Docker CMD prepare
    const docker_CMD_compile =  // compile to /app/solution
      `docker run --rm --network none --memory="256m" `
      + `-v "${codePath}:/app/solution.cpp:ro" `
      + `-v "${runDir}:/app" `
      + `gcc:latest `
      + `g++ /app/solution.cpp -o /app/solution`;

    // compile
    // at /app/solution
    try {
      await execAsync(docker_CMD_compile, { timeout: 15000, maxBuffer: 1024 * 1024 });
    } catch (cpl_err) {  // error
      const errStderr = cpl_err?.stderr ? cpl_err.stderr.toString() : '';
      if (isDockerUnavailableError(cpl_err, errStderr)) {
        return {
          status: "UNAVAILABLE",
          results: [],
          message: errStderr || cpl_err?.message || "Docker sandbox unavailable",
        };
      }
      return {
        status: "COMPILATION_ERROR",
        results: [],
        message: errStderr || cpl_err?.message || "Compile failed",
      };
    }


    /**
     * run case for test data
     * @name runCase_cpp
     * @param {string} input test data
     * @returns Promise<obj{stdout, error}> // never reject w/o error
     */
    function runCase_cpp(input) {
      return new Promise((resolve) => {
        const docker_CMD_run =  // run /app/solution
          `docker run --rm --network none --memory="256m" `
          + `-v "${runDir}:/app" `
          + `gcc:latest `
          + `/app/solution`;

        const child = exec(docker_CMD_run, { timeout: 3000, maxBuffer: 1024 * 1024 },
          (error, stdout, stderr) => {
            resolve({
              stdout: stdout || "",
              error: error ? (stderr || error.message) : null
            });
          });
        if (child.stdin) {
          child.stdin.on('error', () => {});
          child.stdin.write(String(input ?? ""));
          child.stdin.end();
        }
      });
    };

    // start testing cases
    const results = [];
    const cases = Array.isArray(topic_cases) ? topic_cases : [];
    for (let i = 0; i < cases.length; ++i) {
      // cases[].input;
      const run_res = await runCase_cpp(cases[i]?.input || "");
      const expected = cases[i]?.output ?? "";
      const passed = !run_res.error && (normalizeOutput(run_res.stdout) === normalizeOutput(expected));
      results.push({
        id: i,
        passed,
        userOutput: run_res.stdout,
        standardOutput: expected,
        error: run_res.error
      });
    }
    return {
      status: "SUCCESS",
      results,
    };
  } finally {
    // always clean up the isolated temp folder so disk usage doesn't pile up over time
    await fs.rm(runDir, { recursive: true, force: true }).catch((cleanErr) => {
      console.error('[SB] failed to clean up temp sandbox dir:', cleanErr?.message || cleanErr);
    });
  }
};


export default {
  exeSB_cpp,
};