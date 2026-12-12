import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import { randomUUID } from 'node:crypto';

import CONFIG from '../config.js';

const DEFAULT_MAX_BUFFER = 1024 * 1024;
const COMPILE_TIMEOUT_MS = 20000;
const DOCKER_RUN_TIMEOUT_MS = 15000;
const CASE_EXEC_TIMEOUT_SEC = 3;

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
export function normalizeOutput(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').trimEnd();
}

// build docker run args for executing one compiled test case with -i attached stdin & in-container timeout
export function buildDockerRunArgs(runDir) {
  return [
    'run',
    '--rm',
    '-i',
    '--network', 'none',
    '--memory=256m',
    '-v', `${runDir}:/app:ro`,
    'gcc:latest',
    'timeout', '-k', '1', String(CASE_EXEC_TIMEOUT_SEC), '/app/solution',
  ];
}

// direct spawn helper (no intermediate cmd.exe/sh shell) waiting strictly for stdio stream 'close'
export function spawnProcess(bin, args, options = {}) {
  const {
    stdinText = undefined,
    timeoutMs = DOCKER_RUN_TIMEOUT_MS,
    maxBuffer = DEFAULT_MAX_BUFFER,
  } = options;

  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let settled = false;

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore kill race
          }
        }, timeoutMs)
      : null;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(payload);
    };

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (stdoutBytes < maxBuffer) {
          const remain = maxBuffer - stdoutBytes;
          stdoutChunks.push(buf.length <= remain ? buf : buf.subarray(0, remain));
          stdoutBytes += Math.min(buf.length, remain);
        }
      });
    }

    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (stderrBytes < maxBuffer) {
          const remain = maxBuffer - stderrBytes;
          stderrChunks.push(buf.length <= remain ? buf : buf.subarray(0, remain));
          stderrBytes += Math.min(buf.length, remain);
        }
      });
    }

    child.on('error', (spawnError) => {
      finish({
        code: null,
        signal: null,
        timedOut,
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: Buffer.concat(stderrChunks).toString('utf-8'),
        spawnError,
      });
    });

    // wait for 'close' (not 'exit') so stdout/stderr pipes are guaranteed fully drained
    child.on('close', (code, signal) => {
      finish({
        code,
        signal,
        timedOut,
        stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
        stderr: Buffer.concat(stderrChunks).toString('utf-8'),
        spawnError: null,
      });
    });

    if (child.stdin) {
      child.stdin.on('error', () => {});
      if (stdinText !== undefined && stdinText !== null) {
        const text = String(stdinText);
        if (text.length > 0) {
          child.stdin.write(text, 'utf-8');
        }
      }
      child.stdin.end();
    }
  });
}

/**
 *  SB(Docker) compile and test
 * @name exeSB_cpp
 * @param {Array<{input: string, output: string}>} topic_cases topic cases
 * @param {string} inputCode raw code
 * @returns {Promise<{status: string, results: Array, message?: string}>}
 */
export async function exeSB_cpp(topic_cases, inputCode) {
  // use an isolated per-run folder so concurrent exam grading calls don't overwrite each other
  const runDir = path.join(CONFIG.PATH_SANDBOX, randomUUID());
  await fs.mkdir(runDir, { recursive: true });

  try {
    const codePath = path.join(runDir, 'solution.cpp');
    await fs.writeFile(codePath, String(inputCode ?? ''), 'utf-8');

    // compile inside isolated container without network access
    const compileArgs = [
      'run',
      '--rm',
      '--network', 'none',
      '--memory=256m',
      '-v', `${runDir}:/app`,
      'gcc:latest',
      'g++', '/app/solution.cpp', '-o', '/app/solution',
    ];

    const compileRes = await spawnProcess('docker', compileArgs, {
      timeoutMs: COMPILE_TIMEOUT_MS,
    });

    if (compileRes.spawnError || compileRes.timedOut || compileRes.code !== 0) {
      const errStderr = compileRes.stderr || '';
      if (isDockerUnavailableError(compileRes.spawnError, errStderr)) {
        return {
          status: 'UNAVAILABLE',
          results: [],
          message: errStderr || compileRes.spawnError?.message || 'Docker sandbox unavailable',
        };
      }
      const msg = compileRes.timedOut
        ? '編譯逾時（超過 20 秒）'
        : (errStderr || compileRes.spawnError?.message || 'Compile failed');
      return {
        status: 'COMPILATION_ERROR',
        results: [],
        message: msg,
      };
    }

    async function runCase_cpp(input) {
      const runArgs = buildDockerRunArgs(runDir);
      const res = await spawnProcess('docker', runArgs, {
        stdinText: String(input ?? ''),
        timeoutMs: DOCKER_RUN_TIMEOUT_MS,
      });

      if (res.spawnError) {
        return {
          stdout: res.stdout || '',
          error: res.stderr || res.spawnError.message,
        };
      }
      if (res.timedOut || res.code === 124 || res.code === 137) {
        return {
          stdout: res.stdout || '',
          error: `執行逾時或記憶體超限（上限 ${CASE_EXEC_TIMEOUT_SEC} 秒）`,
        };
      }
      if (res.code !== 0) {
        return {
          stdout: res.stdout || '',
          error: res.stderr.trim() || `程式異常結束（exit code ${res.code}）`,
        };
      }
      return {
        stdout: res.stdout || '',
        error: null,
      };
    }

    const results = [];
    const cases = Array.isArray(topic_cases) ? topic_cases : [];
    for (let i = 0; i < cases.length; ++i) {
      const caseInput = String(cases[i]?.input ?? '');
      const expected = String(cases[i]?.output ?? '');
      const run_res = await runCase_cpp(caseInput);
      const passed = !run_res.error && (normalizeOutput(run_res.stdout) === normalizeOutput(expected));
      results.push({
        id: i,
        input: caseInput,
        passed,
        userOutput: run_res.stdout,
        standardOutput: expected,
        error: run_res.error,
      });
    }

    return {
      status: 'SUCCESS',
      results,
    };
  } finally {
    // always clean up the isolated temp folder so disk usage doesn't pile up over time
    await fs.rm(runDir, { recursive: true, force: true }).catch((cleanErr) => {
      console.error('[SB] failed to clean up temp sandbox dir:', cleanErr?.message || cleanErr);
    });
  }
}

export default {
  exeSB_cpp,
  normalizeOutput,
  buildDockerRunArgs,
  spawnProcess,
};
