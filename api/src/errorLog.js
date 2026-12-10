// errorLog.js
// writes full untruncated AI grading error context into project root .logs/
import fs from 'fs/promises';
import path from 'path';

import CONFIG from '../config.js';

// build filename-safe YYYYMMDD-hhmmss-mls timestamp
function formatFileTimestamp(now = new Date()) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const pad3 = (n) => String(n).padStart(3, '0');
  return (
    `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
    + `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
    + `-${pad3(now.getMilliseconds())}`
  );
}

// stringify raw AI response w/o cutting anything off
function formatRawBlock(value) {
  if (value === undefined || value === null) return '(empty)';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Write a complete, untruncated AI grading error log file into <repo>/.logs/
 * @param {Object} entry
 * @param {string} [entry.source]
 * @param {string} [entry.errorType]
 * @param {string} [entry.model]
 * @param {string|null} [entry.examUuid]
 * @param {string|null} [entry.questionUuid]
 * @param {string|null} [entry.userUuid]
 * @param {Error|any} [entry.error]
 * @param {string} [entry.message]
 * @param {string} [entry.studentCode]
 * @param {any} [entry.aiRawResponse]
 * @returns {Promise<string|null>} saved file path, or null if writing failed
 */
export async function writeGradingErrorLog(entry = {}) {
  try {
    const now = new Date();
    const errObj = entry.error instanceof Error ? entry.error : null;
    const message = entry.message || errObj?.message || String(entry.error ?? 'Unknown error');
    const stack = errObj?.stack || (new Error(message)).stack || '';

    const logBody = [
      '=== GRADING ERROR LOG ===',
      `Timestamp: ${now.toISOString()}`,
      `Source: ${entry.source || 'grading'}`,
      `Error Type: ${entry.errorType || errObj?.name || 'GRADING_RUNTIME_ERROR'}`,
      `Model: ${entry.model || 'Unknown'}`,
      `Exam UUID: ${entry.examUuid || 'N/A'}`,
      `Question UUID: ${entry.questionUuid || 'N/A'}`,
      `User UUID: ${entry.userUuid || 'N/A'}`,
      `Message: ${message}`,
      '',
      '# Error Stack>',
      stack,
      '<Error Stack END#',
      '',
      '# Student Original Code>',
      entry.studentCode !== undefined && entry.studentCode !== null ? String(entry.studentCode) : '(empty)',
      '<Student Original Code END#',
      '',
      '# AI Raw Response>',
      formatRawBlock(entry.aiRawResponse),
      '<AI Raw Response END#',
      '',
    ].join('\n');

    await fs.mkdir(CONFIG.PATH_ROOT_LOGS, { recursive: true });
    const baseName = `grading-error-${formatFileTimestamp(now)}`;

    // write atomically so parallel failing requests never clobber each other's log file
    let seq = 0;
    while (true) {
      const targetPath = path.join(CONFIG.PATH_ROOT_LOGS, `${baseName}-${++seq}.log`);
      try {
        await fs.writeFile(targetPath, logBody, { flag: 'wx', encoding: 'utf-8' });
        return targetPath;
      } catch (writeErr) {
        if (writeErr.code === 'EEXIST') continue;
        throw writeErr;
      }
    }
  } catch (logErr) {
    console.error('[LOG] failed to write grading error log:', logErr);
    return null;
  }
}

export default {
  writeGradingErrorLog,
};
