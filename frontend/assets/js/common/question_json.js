// Shared question JSON export / import & validation utility (browser + Node testable)
(function (root) {
    'use strict';

    const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

    function isPlainObject(v) {
        return v !== null && typeof v === 'object' && !Array.isArray(v);
    }

    function parseGrades(raw) {
        if (!raw) return {};
        if (typeof raw === 'string') {
            try {
                const parsed = JSON.parse(raw);
                return isPlainObject(parsed) ? parsed : {};
            } catch {
                return {};
            }
        }
        return isPlainObject(raw) ? raw : {};
    }

    function extractRubrics(grades) {
        const g = parseGrades(grades);
        if (Array.isArray(g.rubrics) && g.rubrics.length) {
            return g.rubrics
                .map(r => ({
                    name: String(r?.name ?? '').trim(),
                    score: Math.max(0, Math.round(Number(r?.score) || 0)),
                    visible_to_student: r?.visible_to_student !== false,
                }))
                .filter(r => r.name !== '');
        }
        if (Array.isArray(g.rules) && g.rules.length) {
            return g.rules
                .map(txt => {
                    const str = String(txt ?? '').trim();
                    if (!str) return null;
                    const m = str.match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
                    return m
                        ? { name: m[1].trim(), score: Math.max(0, Math.round(Number(m[2]) || 0)), visible_to_student: true }
                        : { name: str, score: 0, visible_to_student: true };
                })
                .filter(Boolean);
        }
        return [];
    }

    function normalizeTests(rawTests) {
        if (!Array.isArray(rawTests)) return [];
        return rawTests
            .map(t => ({
                input: String(t?.input ?? ''),
                output: String(t?.output ?? ''),
                hidden: Boolean(t?.hidden),
            }))
            .filter(t => t.input.trim() !== '' || t.output.trim() !== '');
    }

    // Build portable question JSON payload strictly without DB internal id / uuid / created_at
    function buildExportPayload(question) {
        const q = isPlainObject(question) ? question : {};
        const g = parseGrades(q.grades);

        const tests = normalizeTests(g.tests);
        const rubrics = extractRubrics(g);
        const rules = rubrics.length
            ? rubrics.map(r => `${r.name}：${r.score} 分`)
            : (Array.isArray(g.rules)
                ? g.rules.map(r => String(r ?? '').trim()).filter(Boolean)
                : []);
        const total = rubrics.length
            ? rubrics.reduce((sum, r) => sum + r.score, 0)
            : Math.max(0, Math.round(Number(g.total) || 0));

        const normalizedRef = typeof g.reference_answer === 'string'
            ? g.reference_answer.replace(/\r\n?/g, '\n')
            : '';

        return {
            title: String(q.title ?? '').trim(),
            description: String(q.description ?? ''),
            is_public: q.is_public === undefined ? true : Boolean(q.is_public),
            grades: {
                total,
                chapter: String(g.chapter ?? '').trim(),
                difficulty: String(g.difficulty ?? '').trim(),
                keywords: String(g.keywords ?? '').trim(),
                input: String(g.input ?? ''),
                output: String(g.output ?? ''),
                ...(normalizedRef.trim() ? { reference_answer: normalizedRef } : {}),
                rubrics,
                rules,
                tests,
            },
        };
    }

    // Sanitize question title into a safe cross-platform filename: question-<safeTitle>.json
    function buildFilename(title) {
        let safe = String(title ?? '')
            .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
            .replace(/\s+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^[._]+|[._]+$/g, '');

        if (!safe || WINDOWS_RESERVED_NAMES.test(safe)) {
            safe = safe ? `${safe}_item` : 'untitled';
        }
        if (safe.length > 80) {
            safe = safe.slice(0, 80).replace(/[._]+$/g, '') || 'untitled';
        }
        return `question-${safe}.json`;
    }

    // Serialize pretty-printed JSON and trigger browser file download
    function download(question) {
        const payload = buildExportPayload(question);
        const filename = buildFilename(payload.title);
        const jsonText = JSON.stringify(payload, null, 2) + '\n';
        const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);

        return { filename, payload };
    }

    // Parse and validate uploaded question JSON text; always ignores any existing id / uuid
    function parseAndValidateImport(rawText) {
        if (typeof rawText !== 'string' || !rawText.trim()) {
            return { ok: false, error: '檔案內容為空，請選擇有效的題目 JSON 檔案。' };
        }

        let parsed;
        try {
            parsed = JSON.parse(rawText);
        } catch (err) {
            return { ok: false, error: `JSON 格式無效，無法解析：${err.message}` };
        }

        if (!isPlainObject(parsed)) {
            return { ok: false, error: 'JSON 根節點必須為物件（{ ... }）。' };
        }

        if (typeof parsed.title !== 'string' || !parsed.title.trim()) {
            return { ok: false, error: '缺少必要欄位或格式錯誤：「title」必須為非空字串。' };
        }

        if (typeof parsed.description !== 'string') {
            return { ok: false, error: '缺少必要欄位或格式錯誤：「description」必須為字串。' };
        }

        if (parsed.grades !== undefined && !isPlainObject(parsed.grades)) {
            return { ok: false, error: '欄位格式錯誤：「grades」必須為物件。' };
        }

        const g = parsed.grades || {};

        const stringFieldLimits = [
            ['chapter', 100],
            ['difficulty', 30],
            ['keywords', 500],
            ['input', 10000],
            ['output', 10000],
            ['reference_answer', 50000],
        ];
        for (const [key, maxLen] of stringFieldLimits) {
            if (g[key] !== undefined && g[key] !== null) {
                if (typeof g[key] !== 'string') {
                    return { ok: false, error: `欄位格式錯誤：「grades.${key}」必須為字串。` };
                }
                if (g[key].length > maxLen) {
                    return { ok: false, error: `欄位長度超限：「grades.${key}」最多 ${maxLen} 字元。` };
                }
            }
        }

        if (g.total !== undefined && g.total !== null) {
            const totalNum = Number(g.total);
            if (typeof g.total === 'boolean' || !Number.isFinite(totalNum) || totalNum < 0) {
                return { ok: false, error: '欄位格式錯誤：「grades.total」必須為非負數字。' };
            }
        }

        if (g.rules !== undefined) {
            if (!Array.isArray(g.rules) || !g.rules.every(item => typeof item === 'string')) {
                return { ok: false, error: '欄位格式錯誤：「grades.rules」必須為字串陣列。' };
            }
        }

        if (g.rubrics !== undefined) {
            if (!Array.isArray(g.rubrics)) {
                return { ok: false, error: '欄位格式錯誤：「grades.rubrics」必須為陣列。' };
            }
            for (let i = 0; i < g.rubrics.length; i++) {
                const r = g.rubrics[i];
                if (!isPlainObject(r)) {
                    return { ok: false, error: `欄位格式錯誤：「grades.rubrics[${i}]」必須為物件。` };
                }
                if (typeof r.name !== 'string') {
                    return { ok: false, error: `欄位格式錯誤：「grades.rubrics[${i}].name」必須為字串。` };
                }
                const scoreNum = Number(r.score);
                if (typeof r.score === 'boolean' || !Number.isFinite(scoreNum) || scoreNum < 0) {
                    return { ok: false, error: `欄位格式錯誤：「grades.rubrics[${i}].score」必須為非負數字。` };
                }
                if (r.visible_to_student !== undefined && typeof r.visible_to_student !== 'boolean') {
                    return { ok: false, error: `欄位格式錯誤：「grades.rubrics[${i}].visible_to_student」必須為布林值。` };
                }
            }
        }

        if (g.tests !== undefined) {
            if (!Array.isArray(g.tests)) {
                return { ok: false, error: '欄位格式錯誤：「grades.tests」必須為陣列。' };
            }
            for (let i = 0; i < g.tests.length; i++) {
                const tc = g.tests[i];
                if (!isPlainObject(tc)) {
                    return { ok: false, error: `欄位格式錯誤：「grades.tests[${i}]」必須為物件。` };
                }
                if (tc.input !== undefined && tc.input !== null && typeof tc.input !== 'string') {
                    return { ok: false, error: `欄位格式錯誤：「grades.tests[${i}].input」必須為字串。` };
                }
                if (tc.output !== undefined && tc.output !== null && typeof tc.output !== 'string') {
                    return { ok: false, error: `欄位格式錯誤：「grades.tests[${i}].output」必須為字串。` };
                }
                if (tc.hidden !== undefined && typeof tc.hidden !== 'boolean') {
                    return { ok: false, error: `欄位格式錯誤：「grades.tests[${i}].hidden」必須為布林值。` };
                }
            }
        }

        if (parsed.is_public !== undefined && typeof parsed.is_public !== 'boolean') {
            return { ok: false, error: '欄位格式錯誤：「is_public」必須為布林值。' };
        }

        const ignoredIdentifiers = Object.hasOwn(parsed, 'id') || Object.hasOwn(parsed, 'uuid');
        // Reconstruct via buildExportPayload so any id / uuid / created_at is completely stripped
        const data = buildExportPayload({
            title: parsed.title,
            description: parsed.description,
            is_public: parsed.is_public,
            grades: g,
        });

        return { ok: true, data, ignoredIdentifiers };
    }

    // Parse and validate a single parsed object (shared by single & batch import)
    function validateParsedObject(parsed) {
        if (!isPlainObject(parsed)) {
            return { ok: false, error: '題目項目必須為 JSON 物件（{ ... }）。' };
        }
        return parseAndValidateImport(JSON.stringify(parsed));
    }

    // Parse and validate a batch JSON file (accepts Array, { questions: [...] }, or single question Object)
    function parseBatchImport(rawText) {
        if (typeof rawText !== 'string' || !rawText.trim()) {
            return { ok: false, error: '檔案內容為空，請選擇有效的題目 JSON 檔案。', items: [] };
        }
        let parsed;
        try {
            parsed = JSON.parse(rawText);
        } catch (err) {
            return { ok: false, error: `JSON 格式無效，無法解析：${err.message}`, items: [] };
        }

        let rawList = null;
        if (Array.isArray(parsed)) {
            rawList = parsed;
        } else if (isPlainObject(parsed) && Array.isArray(parsed.questions)) {
            rawList = parsed.questions;
        } else if (isPlainObject(parsed)) {
            rawList = [parsed];
        } else {
            return { ok: false, error: 'JSON 根節點必須為題目陣列 [...] 或 { "questions": [...] }。', items: [] };
        }

        if (!rawList.length) {
            return { ok: false, error: 'JSON 檔案內沒有任何題目資料。', items: [] };
        }
        if (rawList.length > 100) {
            return { ok: false, error: `單次批量匯入最多支援 100 題，目前檔案包含 ${rawList.length} 題。`, items: [] };
        }

        const items = rawList.map((raw, idx) => {
            const res = validateParsedObject(raw);
            if (res.ok) {
                return {
                    index: idx + 1,
                    ok: true,
                    title: res.data.title,
                    data: res.data,
                    ignoredIdentifiers: res.ignoredIdentifiers,
                };
            }
            const fallbackTitle = isPlainObject(raw) && typeof raw.title === 'string' && raw.title.trim()
                ? raw.title.trim()
                : `第 ${idx + 1} 筆`;
            return {
                index: idx + 1,
                ok: false,
                title: fallbackTitle,
                raw,
                error: res.error,
            };
        });

        return { ok: true, items };
    }

    // Parse and validate multiple uploaded JSON files (each file may be a single question object,
    // an array of questions, or { questions: [...] }). A syntax error in one file never blocks others.
    function parseBatchFiles(fileEntries) {
        if (!Array.isArray(fileEntries) || !fileEntries.length) {
            return { ok: false, error: '請選擇至少一個題目 JSON 檔案。', items: [], fileCount: 0, errorFileCount: 0 };
        }

        const mergedItems = [];
        let errorFileCount = 0;
        let runningIndex = 1;

        for (const entry of fileEntries) {
            const sourceFile = String(entry?.name || '未命名檔案.json');
            const rawText = typeof entry?.text === 'string' ? entry.text : '';
            const res = parseBatchImport(rawText);

            if (!res.ok) {
                errorFileCount += 1;
                mergedItems.push({
                    index: runningIndex++,
                    ok: false,
                    fileError: true,
                    sourceFile,
                    title: sourceFile,
                    error: res.error,
                });
                continue;
            }

            for (const item of res.items) {
                mergedItems.push({
                    ...item,
                    index: runningIndex++,
                    sourceFile,
                });
            }
        }

        if (mergedItems.length > 100) {
            return {
                ok: false,
                error: `所有選取檔案合計共 ${mergedItems.length} 筆，超過單次批量匯入上限 100 筆，請分批上傳。`,
                items: [],
                fileCount: fileEntries.length,
                errorFileCount,
            };
        }

        return {
            ok: true,
            items: mergedItems,
            fileCount: fileEntries.length,
            errorFileCount,
        };
    }

    const api = {
        parseGrades,
        extractRubrics,
        normalizeTests,
        buildExportPayload,
        buildFilename,
        download,
        parseAndValidateImport,
        parseBatchImport,
        parseBatchFiles,
    };

    root.QuestionJson = api;
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
