// errorLog.js
// writes full untruncated AI call logs (both SUCCESS and FAILED) into project root .logs/
// never leaks API keys or Authorization headers into log files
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

// redact API keys and Authorization/Bearer tokens from any string before persisting to .logs/
export function sanitizeLogText(text) {
  let out = String(text ?? '');

  // redact active env secrets directly if they ever appear inside error objects or stack traces
  for (const envName of ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'JWT_SECRET', 'PASSWORD_PEPPER']) {
    const secret = process.env[envName];
    if (secret && secret.length >= 6) {
      out = out.split(secret).join(`[REDACTED:${envName}]`);
    }
  }

  // redact common header / JSON secret patterns
  out = out
    .replace(/(Authorization\s*[:=]\s*["']?)(Bearer\s+)?[^\s"',}\]]+/gi, '$1[REDACTED]')
    .replace(/((?:x-api-key|x-goog-api-key|api[_-]?key|openai_api_key|gemini_api_key)\s*["']?\s*[:=]\s*["']?)[^\s"',}\]]+/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,})\b/g, '[REDACTED_KEY]');

  return out;
}

// stringify raw payload/response w/o cutting anything off, while redacting secrets
function formatRawBlock(value) {
  if (value === undefined || value === null) return '(empty)';
  if (typeof value === 'string') return sanitizeLogText(value);
  try {
    return sanitizeLogText(JSON.stringify(value, null, 2));
  } catch {
    return sanitizeLogText(String(value));
  }
}

// atomic non-clobbering write into <repo>/.logs/
async function writeAtomicLog(prefix, body) {
  await fs.mkdir(CONFIG.PATH_ROOT_LOGS, { recursive: true });
  const baseName = `${prefix}-${formatFileTimestamp(new Date())}`;

  let seq = 0;
  while (true) {
    const targetPath = path.join(CONFIG.PATH_ROOT_LOGS, `${baseName}-${++seq}.log`);
    try {
      await fs.writeFile(targetPath, body, { flag: 'wx', encoding: 'utf-8' });
      return targetPath;
    } catch (writeErr) {
      if (writeErr.code === 'EEXIST') continue;
      throw writeErr;
    }
  }
}

/**
 * Write a complete, untruncated AI call log file (SUCCESS or FAILED) into <repo>/.logs/
 * Filenames are separated by outcome: ai-success-...log vs ai-error-...log
 * @param {Object} entry
 * @returns {Promise<string|null>} saved file path, or null if writing failed
 */
export async function writeAICallLog(entry = {}) {
  try {
    const now = new Date();
    const isSuccess = String(entry.status || '').toUpperCase() === 'SUCCESS';
    const status = isSuccess ? 'SUCCESS' : 'FAILED';
    const prefix = isSuccess ? 'ai-success' : 'ai-error';

    const errObj = entry.error instanceof Error ? entry.error : null;
    const message = isSuccess
      ? (entry.message || 'OK')
      : (entry.message || errObj?.message || String(entry.error ?? 'Unknown error'));
    const stack = isSuccess
      ? '(none)'
      : sanitizeLogText(errObj?.stack || (new Error(message)).stack || '');
    const durationText = Number.isFinite(Number(entry.durationMs))
      ? `${Math.max(0, Math.round(Number(entry.durationMs)))} ms`
      : 'N/A';

    const lines = [
      `=== AI CALL LOG (${status}) ===`,
      `Timestamp: ${now.toISOString()}`,
      `Status: ${status}`,
      `Duration: ${durationText}`,
      `Source: ${entry.source || 'ai'}`,
      `Model: ${entry.model || 'Unknown'}`,
      ...(isSuccess ? [] : [`Error Type: ${entry.errorType || errObj?.name || 'AI_RUNTIME_ERROR'}`]),
      `Exam UUID: ${entry.examUuid || 'N/A'}`,
      `Question UUID: ${entry.questionUuid || 'N/A'}`,
      `User UUID: ${entry.userUuid || 'N/A'}`,
      `Message: ${sanitizeLogText(message)}`,
      '',
      '# Prompt / System Instruction>',
      formatRawBlock(entry.prompt),
      '<Prompt / System Instruction END#',
      '',
      '# Request Payload>',
      formatRawBlock(entry.requestPayload),
      '<Request Payload END#',
      '',
      '# Student Original Code>',
      entry.studentCode !== undefined && entry.studentCode !== null
        ? sanitizeLogText(String(entry.studentCode))
        : '(empty)',
      '<Student Original Code END#',
      '',
      '# AI Raw Response>',
      formatRawBlock(entry.aiRawResponse),
      '<AI Raw Response END#',
    ];

    if (!isSuccess) {
      lines.push(
        '',
        '# Error Stack>',
        stack,
        '<Error Stack END#'
      );
    }

    lines.push('');
    return await writeAtomicLog(prefix, lines.join('\n'));
  } catch (logErr) {
    console.error('[LOG] failed to write AI call log:', logErr);
    return null;
  }
}

/**
 * Backward-compatible wrapper for error-only logging into <repo>/.logs/ (ai-error-...log)
 * @param {Object} entry
 * @returns {Promise<string|null>}
 */
export async function writeGradingErrorLog(entry = {}) {
  return writeAICallLog({
    ...entry,
    status: 'FAILED',
  });
}

export default {
  sanitizeLogText,
  writeAICallLog,
  writeGradingErrorLog,
};
