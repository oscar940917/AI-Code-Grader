// /teacher/grades - Exam analytics with paginated exam table, horizontal KPI strip, compact distribution & single-AI publish
const $ = id => document.getElementById(id);
const esc = ACG.esc;
const EXAMS_PER_PAGE = 5;
let exams = [];
let selectedExamUuid = '';
let examPage = 1;
let studentPage = 1;
let studentPageSize = 20;
let currentExam = null;
let attemptRecords = [];
let seq = 0;
let batchBusy = false;
const retryingUsers = new Set();
const publishingUsers = new Set();

const reviewOnly = location.pathname.replace(/\/+$/, '') === '/teacher/expert/review';
const labels = {
    draft: '作答中',
    queued: '等待評分',
    grading: '評分中',
    failed: '評分失敗',
    review: '待專家複核',
    confirmed: '已確認'
};

const STATUS_CLS = {
    draft: 'is-grading',
    queued: 'is-grading',
    grading: 'is-grading',
    failed: 'is-failed',
    review: 'is-review',
    confirmed: 'is-confirmed',
};

const SANDBOX_META = {
    PASSED: { label: '編譯與測資通過', cls: 'is-ok' },
    COMPILED_NO_TESTS: { label: '編譯通過（無自動測資）', cls: 'is-ok' },
    COMPILATION_ERROR: { label: '編譯失敗', cls: 'is-err' },
    TEST_FAILED: { label: '測資未全過', cls: 'is-warn' },
    UNAVAILABLE: { label: '沙盒未啟用（直接由 AI 評分）', cls: '' },
    EMPTY: { label: '未作答', cls: '' },
};

const f = n => Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '—';

function pr(a, p) {
    if (!a.length) return NaN;
    const i = (a.length - 1) * p;
    const j = Math.floor(i);
    return a[j] + (a[Math.min(j + 1, a.length - 1)] - a[j]) * (i - j);
}

function metric(n, v) {
    return `<div class="metric analytics-kpi-item"><small>${n}</small><strong>${v}</strong></div>`;
}

function getExamTimestamp(exam) {
    const raw = exam?.created_at || exam?.start || exam?.end || 0;
    const t = new Date(raw).getTime();
    return Number.isFinite(t) ? t : 0;
}

function getFilteredSortedExams() {
    const q = ($('examSearch')?.value || '').trim().toLowerCase();
    const sortBy = $('examSort')?.value || 'newest';
    const filtered = exams.filter((e) => {
        if (!q) return true;
        return String(e.title || '').toLowerCase().includes(q);
    });
    return filtered.sort((a, b) => {
        if (sortBy === 'oldest') return getExamTimestamp(a) - getExamTimestamp(b);
        if (sortBy === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hant');
        return getExamTimestamp(b) - getExamTimestamp(a);
    });
}

function renderExamTable() {
    const tbody = $('examTableBody');
    if (!tbody) return;
    const list = getFilteredSortedExams();
    const totalPages = Math.max(1, Math.ceil(list.length / EXAMS_PER_PAGE));
    if (examPage > totalPages) examPage = totalPages;
    if (examPage < 1) examPage = 1;

    if ($('examListMeta')) {
        $('examListMeta').textContent = `共 ${list.length} 場測驗`;
    }

    const startIdx = (examPage - 1) * EXAMS_PER_PAGE;
    const pageItems = list.slice(startIdx, startIdx + EXAMS_PER_PAGE);

    tbody.replaceChildren();
    if (!pageItems.length) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 4;
        td.className = 'analytics-table-empty';
        td.textContent = exams.length ? '沒有符合搜尋條件的測驗。' : '尚無已發布測驗。';
        tr.append(td);
        tbody.append(tr);
    } else {
        for (const e of pageItems) {
            const isSelected = String(e.uuid) === String(selectedExamUuid);
            const tr = document.createElement('tr');
            tr.className = 'analytics-exam-row' + (isSelected ? ' is-selected' : '');
            tr.onclick = () => selectExam(e.uuid);

            const tdTitle = document.createElement('td');
            tdTitle.className = 'analytics-exam-name';
            tdTitle.textContent = e.title || '未命名測驗';

            const qCount = Array.isArray(e.questions) ? e.questions.length : 0;
            const maxPts = (e.questions || []).reduce((s, q) => s + Number(q?.points || 0), 0);
            const tdInfo = document.createElement('td');
            tdInfo.className = 'analytics-exam-info';
            tdInfo.textContent = `${qCount} 題 / ${maxPts} 分`;

            const tdTime = document.createElement('td');
            tdTime.className = 'analytics-exam-time';
            const lineStart = document.createElement('div');
            lineStart.textContent = `開始：${ACG.formatLocalDateTime(e.start)}`;
            const lineEnd = document.createElement('div');
            lineEnd.textContent = `結束：${ACG.formatLocalDateTime(e.end)}`;
            tdTime.append(lineStart, lineEnd);

            const tdAction = document.createElement('td');
            tdAction.className = 'analytics-exam-action';
            const badge = document.createElement('span');
            badge.className = isSelected ? 'analytics-selected-pill' : 'analytics-select-pill';
            badge.textContent = isSelected ? '目前檢視中' : '查看分析';
            tdAction.append(badge);

            tr.append(tdTitle, tdInfo, tdTime, tdAction);
            tbody.append(tr);
        }
    }

    if ($('examPageInfo')) {
        $('examPageInfo').textContent = `第 ${examPage} / ${totalPages} 頁（每頁 ${EXAMS_PER_PAGE} 筆）`;
    }
    if ($('examPrevPage')) $('examPrevPage').disabled = examPage <= 1;
    if ($('examNextPage')) $('examNextPage').disabled = examPage >= totalPages;
}

function selectExam(examUuid) {
    selectedExamUuid = String(examUuid || '');
    studentPage = 1;
    const url = new URL(location.href);
    if (selectedExamUuid) url.searchParams.set('exam', selectedExamUuid);
    else url.searchParams.delete('exam');
    history.replaceState(null, '', url.pathname + url.search);
    renderExamTable();
    render();
}

function hasAiGradingDetail(record) {
    if (!record) return false;
    if (record.status === 'confirmed' || record.status === 'review' || record.status === 'failed') {
        return true;
    }
    const res = record.result;
    if (res && typeof res === 'object') {
        if (Array.isArray(res.items) && res.items.length > 0) return true;
        if (res.gpt != null || res.gemini != null) return true;
    }
    return false;
}

function buildAiReviewUrl(examUuid, userUuid) {
    return `/teacher/expert/review?exam=${encodeURIComponent(examUuid)}&user=${encodeURIComponent(userUuid)}&status=all`;
}

function getFilteredSortedStudents(records) {
    const base = reviewOnly
        ? records.filter(r => r.status === 'review' || r.status === 'failed')
        : records.slice();

    const q = ($('studentSearch')?.value || '').trim().toLowerCase();
    const statusFilter = $('studentStatusFilter')?.value || 'all';
    const sortBy = $('studentSort')?.value || 'default';

    const filtered = base.filter((r) => {
        if (statusFilter === 'grading') {
            if (r.status !== 'queued' && r.status !== 'grading') return false;
        } else if (statusFilter !== 'all') {
            if (r.status !== statusFilter) return false;
        }
        if (q) {
            const haystack = [r.username, r.name, r.student_id, r.user_uuid]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            if (!haystack.includes(q)) return false;
        }
        return true;
    });

    if (sortBy === 'score_desc' || sortBy === 'score_asc') {
        const dir = sortBy === 'score_desc' ? -1 : 1;
        filtered.sort((a, b) => {
            const sa = a.score == null ? null : Number(a.score);
            const sb = b.score == null ? null : Number(b.score);
            if (sa === null && sb === null) return 0;
            if (sa === null) return 1;
            if (sb === null) return -1;
            return (sa - sb) * dir;
        });
    } else if (sortBy === 'name_asc') {
        filtered.sort((a, b) =>
            String(a.username || a.user_uuid || '').localeCompare(String(b.username || b.user_uuid || ''), 'zh-Hant')
        );
    }

    return filtered;
}

function getModelTotal(modelData) {
    if (!modelData || typeof modelData !== 'object') return null;
    const raw = modelData.total ?? modelData.total_score;
    const n = Number(raw);
    return raw !== null && raw !== undefined && Number.isFinite(n) ? n : null;
}

function getAttemptModelTotal(resultObj, modelKey) {
    if (!resultObj || typeof resultObj !== 'object') return null;
    if (resultObj[modelKey] !== null && resultObj[modelKey] !== undefined && Number.isFinite(Number(resultObj[modelKey]))) {
        return Math.round(Number(resultObj[modelKey]) * 100) / 100;
    }
    const items = Array.isArray(resultObj.items) ? resultObj.items : [];
    let sum = 0;
    let valid = 0;
    for (const item of items) {
        const t = getModelTotal(item?.[modelKey]);
        if (t !== null) {
            sum += t;
            valid += 1;
        }
    }
    return valid > 0 ? Math.round(sum * 100) / 100 : null;
}

// update one student's attempt record in place without wiping other students' data
function upsertAttemptRecord(userUuid, nextRecord) {
    const idx = attemptRecords.findIndex(r => r.user_uuid === userUuid);
    if (idx >= 0) {
        attemptRecords[idx] = nextRecord;
    } else {
        attemptRecords.push(nextRecord);
    }
}

// publish single surviving AI model result (with optional manual score override)
async function adoptSingleModelAndPublish(examUuid, record, modelKey, customScore) {
    const label = modelKey === 'gpt' ? 'GPT' : 'Gemini';
    publishingUsers.add(record.user_uuid);
    drawCurrentExam();
    $('status').textContent = `正在採計 ${record.username} 的 ${label} 成績並發布...`;

    try {
        const body = { adopt_model: modelKey };
        if (customScore !== undefined && customScore !== null && customScore !== '') {
            body.score = Number(customScore);
        }
        const res = await Portal.request(
            '/exams/' + encodeURIComponent(examUuid) + '/review/' + encodeURIComponent(record.user_uuid),
            'POST',
            body
        );
        if (res.data) {
            upsertAttemptRecord(record.user_uuid, { ...res.data, _error: null });
        } else {
            await render();
            return;
        }
        $('status').textContent = `已採計 ${record.username} 的 ${label} 結果並發布（最終成績：${res.score} 分）`;
    } catch (err) {
        alert(err.message);
        $('status').textContent = `發布失敗：${err.message}`;
    } finally {
        publishingUsers.delete(record.user_uuid);
        drawCurrentExam();
    }
}

// isolated single-student regrade request (keeps partial model scores even on HTTP 502)
async function regradeSingleStudent(examUuid, userUuid) {
    const existing = attemptRecords.find(r => r.user_uuid === userUuid);
    if (existing) {
        upsertAttemptRecord(userUuid, { ...existing, status: 'grading', _error: null });
        drawCurrentExam();
    }

    retryingUsers.add(userUuid);
    try {
        const res = await fetch(
            '/api/v1/exams/' + encodeURIComponent(examUuid) + '/regrade/' + encodeURIComponent(userUuid),
            { method: 'POST', credentials: 'include' }
        );
        let payload = null;
        try {
            payload = await res.json();
        } catch {
            payload = null;
        }

        if (res.ok && payload?.success && payload.data) {
            upsertAttemptRecord(userUuid, { ...payload.data, _error: null });
            drawCurrentExam();
            return { ok: true, userUuid };
        }

        const errMsg = payload?.message || payload?.error || ('重新評分失敗 (HTTP ' + res.status + ')');
        if (payload?.data) {
            upsertAttemptRecord(userUuid, { ...payload.data, _error: errMsg });
        } else if (existing) {
            upsertAttemptRecord(userUuid, { ...existing, status: 'failed', _error: errMsg });
        }
        drawCurrentExam();
        throw new Error(errMsg);
    } catch (err) {
        const latest = attemptRecords.find(r => r.user_uuid === userUuid);
        if (latest && latest.status === 'grading') {
            upsertAttemptRecord(userUuid, {
                ...latest,
                status: 'failed',
                _error: err.message || '重新評分失敗'
            });
            drawCurrentExam();
        }
        throw err;
    } finally {
        retryingUsers.delete(userUuid);
        drawCurrentExam();
    }
}

function buildDiagnosisCard(record, result, gptTotal, gemTotal) {
    const diag = document.createElement('div');
    diag.className = 'expert-diag-card';

    const head = document.createElement('div');
    head.className = 'expert-diag-head';
    const title = document.createElement('span');
    title.className = 'expert-diag-title';
    title.textContent = '模型執行診斷';
    head.append(title);

    const failedModels = new Set(Array.isArray(result.failed_models) ? result.failed_models : []);
    if (gptTotal === null) failedModels.add('GPT');
    if (gemTotal === null) failedModels.add('Gemini');

    const gptPill = document.createElement('span');
    gptPill.className = gptTotal !== null && !failedModels.has('GPT') ? 'expert-ok-pill' : 'expert-failed-pill';
    gptPill.textContent = gptTotal !== null && !failedModels.has('GPT') ? `GPT 成功（${f(gptTotal)} 分）` : 'GPT 失敗';

    const gemPill = document.createElement('span');
    gemPill.className = gemTotal !== null && !failedModels.has('Gemini') ? 'expert-ok-pill' : 'expert-failed-pill';
    gemPill.textContent = gemTotal !== null && !failedModels.has('Gemini') ? `Gemini 成功（${f(gemTotal)} 分）` : 'Gemini 失敗';

    head.append(gptPill, gemPill);
    diag.append(head);

    const summary = document.createElement('p');
    summary.className = 'expert-diag-summary';
    summary.textContent = record._error || result.error || '部分或全部 AI 模型呼叫異常，請檢視下方已保留結果或單筆重試。';
    diag.append(summary);

    const techLines = [];
    if (Array.isArray(result.errors) && result.errors.length) {
        techLines.push(...result.errors);
    }
    if (Array.isArray(result.items)) {
        result.items.forEach((it, idx) => {
            if (it?.errors?.gpt) techLines.push(`第 ${idx + 1} 題 GPT：${it.errors.gpt}`);
            if (it?.errors?.gemini) techLines.push(`第 ${idx + 1} 題 Gemini：${it.errors.gemini}`);
        });
    }
    if (techLines.length) {
        const techDetails = document.createElement('details');
        techDetails.className = 'expert-tech-details';
        const techSum = document.createElement('summary');
        techSum.textContent = `檢視技術錯誤細節（${techLines.length} 筆）`;
        const techBody = document.createElement('div');
        techBody.className = 'expert-tech-body';
        techBody.textContent = [...new Set(techLines)].join('\n');
        techDetails.append(techSum, techBody);
        diag.append(techDetails);
    }

    return diag;
}

function buildPreservedModelCard(modelName, modelData, errorMessage, questionPoints, lineBinder, compileLines) {
    const card = document.createElement('div');
    card.className = 'expert-model-card' + (errorMessage || !modelData ? ' has-error' : '');

    const head = document.createElement('div');
    head.className = 'expert-model-head';
    const nameEl = document.createElement('span');
    nameEl.className = 'expert-model-name';
    nameEl.textContent = modelName;

    const scoreEl = document.createElement('span');
    scoreEl.className = 'expert-model-score';
    const total = getModelTotal(modelData);
    if (total !== null) {
        scoreEl.textContent = `${f(total)} / ${questionPoints} 分`;
    } else {
        scoreEl.textContent = '評分失敗';
        scoreEl.style.color = '#fca5a5';
    }
    head.append(nameEl, scoreEl);
    card.append(head);

    if (errorMessage) {
        const err = document.createElement('div');
        err.className = 'expert-error-alert';
        err.style.marginTop = '0';
        err.textContent = `${modelName} 錯誤：${errorMessage}`;
        card.append(err);
    }

    if (!modelData) return card;

    if (Array.isArray(modelData.breakdown) && modelData.breakdown.length) {
        const table = document.createElement('table');
        table.className = 'expert-breakdown-table';
        const thead = document.createElement('thead');
        thead.innerHTML = '<tr><th>評分規則</th><th>得分</th><th>評語</th></tr>';
        table.append(thead);

        const tbody = document.createElement('tbody');
        modelData.breakdown.forEach((rowItem, idx) => {
            const tr = document.createElement('tr');
            const tdRule = document.createElement('td');
            const isAuto = rowItem.type === 'auto_test';
            const pill = document.createElement('span');
            pill.className = `expert-rule-pill ${isAuto ? 'is-auto' : 'is-ai'}`;
            pill.textContent = isAuto ? '自動測資' : 'AI 評斷';
            const ruleTxt = document.createElement('span');
            ruleTxt.textContent = rowItem.rule || `規則 ${(rowItem.rule_index ?? idx) + 1}`;
            tdRule.append(pill, ruleTxt);

            const { lines, mode } = ACGCode.resolveRuleHighlight(rowItem, compileLines);
            if (lineBinder && lines.length) {
                lineBinder.bind(tr, lines, { mode, badgeTarget: tdRule });
            }

            const tdScore = document.createElement('td');
            tdScore.className = 'expert-score-cell';
            tdScore.textContent = `${rowItem.earned_score ?? 0} / ${rowItem.max_score ?? 0}`;

            const tdReason = document.createElement('td');
            tdReason.textContent = rowItem.reason || '—';

            tr.append(tdRule, tdScore, tdReason);
            tbody.append(tr);
        });
        table.append(tbody);
        card.append(table);
    }

    const sugText = String(modelData.improvement_suggestions || '').trim();
    const fbText = sugText || String(modelData.feedback || '').trim();
    if (fbText) {
        const fb = document.createElement('div');
        fb.className = 'expert-model-feedback';
        const lbl = document.createElement('span');
        lbl.className = 'expert-model-feedback-label';
        lbl.textContent = sugText ? 'AI 修改建議' : '整體評語';
        const body = document.createElement('span');
        body.textContent = fbText;
        fb.append(lbl, body);
        card.append(fb);
    }

    return card;
}

function buildPreservedQuestionsPanel(exam, record) {
    const wrapper = document.createElement('div');
    wrapper.className = 'expert-questions';

    const questions = Array.isArray(exam?.questions) ? exam.questions : [];
    const items = Array.isArray(record.result?.items) ? record.result.items : [];
    const answerKeys = Object.keys(record.answers || {}).map(Number).filter(Number.isFinite);
    const maxAnsIdx = answerKeys.length ? Math.max(...answerKeys) + 1 : 0;
    const qCount = Math.max(questions.length, items.length, maxAnsIdx);

    for (let i = 0; i < qCount; i++) {
        const q = questions[i] || null;
        const item = items[i] || null;
        const qTitleText = item?.title || q?.title || `第 ${i + 1} 題`;
        const qPoints = Number(item?.max_points ?? q?.points ?? 0);

        const block = document.createElement('div');
        block.className = 'expert-q-block';

        const qHead = document.createElement('div');
        qHead.className = 'expert-q-head';
        const titleEl = document.createElement('div');
        titleEl.className = 'expert-q-title';
        titleEl.textContent = `Q${i + 1}. ${qTitleText}（配分 ${qPoints} 分）`;
        qHead.append(titleEl);

        if (item?.sandbox?.status) {
            const sbMeta = SANDBOX_META[item.sandbox.status] || { label: item.sandbox.status, cls: '' };
            const badge = document.createElement('span');
            badge.className = `expert-sandbox-badge ${sbMeta.cls}`;
            badge.textContent = item.sandbox.status === 'TEST_FAILED'
                ? `${sbMeta.label}（${item.sandbox.passed}/${item.sandbox.total}）`
                : sbMeta.label;
            qHead.append(badge);
        }
        block.append(qHead);

        const codeText = record.answers?.[i] ?? '';
        const viewer = ACGCode.createViewer(codeText, {
            language: 'C/C++',
            emptyText: '（學生本題未作答）',
            maxHeight: '300px',
        });
        block.append(viewer);

        const lineBinder = ACGCode.createLineBinder(viewer);
        const compileLines = item?.sandbox?.status === 'COMPILATION_ERROR'
            ? ACGCode.sanitizeLineNumbers(
                Array.isArray(item.sandbox.error_lines) && item.sandbox.error_lines.length
                    ? item.sandbox.error_lines
                    : ACGCode.extractCompileErrorLines(item.sandbox.stderr)
            )
            : [];

        if (item?.sandbox?.status === 'COMPILATION_ERROR' && item.sandbox.stderr) {
            const stderrBox = document.createElement('div');
            stderrBox.className = 'expert-error-alert';
            const stderrHead = document.createElement('div');
            stderrHead.style.marginBottom = '4px';
            const stderrTitle = document.createElement('strong');
            stderrTitle.textContent = '編譯器錯誤輸出 (stderr)：';
            stderrHead.append(stderrTitle);
            const stderrBody = document.createElement('div');
            stderrBody.textContent = item.sandbox.stderr;
            stderrBox.append(stderrHead, stderrBody);
            if (compileLines.length) {
                lineBinder.bind(stderrBox, compileLines, { mode: 'error', badgeTarget: stderrHead });
            }
            block.append(stderrBox);
        }

        if (item && (item.gpt || item.gemini || item.errors?.gpt || item.errors?.gemini)) {
            const grid = document.createElement('div');
            grid.className = 'expert-models-grid';
            grid.append(
                buildPreservedModelCard('GPT 評斷', item.gpt, item.errors?.gpt, qPoints, lineBinder, compileLines),
                buildPreservedModelCard('Gemini 評斷', item.gemini, item.errors?.gemini, qPoints, lineBinder, compileLines)
            );
            block.append(grid);
        }

        lineBinder.selectFirst({ scroll: false });
        wrapper.append(block);
    }

    return wrapper;
}

function buildSingleModelActionBar(exam, record, max, gptTotal, gemTotal) {
    const bar = document.createElement('div');
    bar.className = 'expert-decision-bar';

    const survivingModels = [];
    if (gptTotal !== null) survivingModels.push({ key: 'gpt', label: 'GPT', score: gptTotal });
    if (gemTotal !== null) survivingModels.push({ key: 'gemini', label: 'Gemini', score: gemTotal });

    const isBusy = batchBusy || retryingUsers.has(record.user_uuid) || publishingUsers.has(record.user_uuid);

    if (survivingModels.length > 0) {
        const defaultModel = survivingModels[0];
        const field = document.createElement('div');
        field.className = 'expert-decision-field';
        const inputId = `adopt-score-${record.user_uuid}`;
        const lbl = document.createElement('label');
        lbl.htmlFor = inputId;
        lbl.textContent = `發布分數（預設採計 ${defaultModel.label}：${f(defaultModel.score)} 分，可微調）`;

        const input = document.createElement('input');
        input.id = inputId;
        input.type = 'number';
        input.min = 0;
        input.max = max;
        input.step = 'any';
        input.value = String(Math.min(max, Math.max(0, defaultModel.score)));
        field.append(lbl, input);
        bar.append(field);

        for (const m of survivingModels) {
            const adoptBtn = document.createElement('button');
            adoptBtn.type = 'button';
            adoptBtn.className = 'expert-adopt-btn';
            adoptBtn.disabled = isBusy;
            adoptBtn.textContent = publishingUsers.has(record.user_uuid)
                ? '發布中...'
                : `採計 ${m.label} 結果並發布`;
            adoptBtn.onclick = () => {
                if (input.value === '' || !input.checkValidity()) {
                    return alert(`請輸入 0 ～ ${max} 之間的有效分數`);
                }
                const targetScore = Number(input.value);
                if (!Number.isFinite(targetScore)) {
                    return alert(`請輸入 0 ～ ${max} 之間的有效分數`);
                }
                if (!confirm(`確定要採計 ${m.label} 的評分結果並以 ${targetScore} 分正式發布給 ${record.username} 查看嗎？`)) {
                    return;
                }
                adoptSingleModelAndPublish(exam.uuid, record, m.key, targetScore);
            };
            bar.append(adoptBtn);
        }
    }

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'expert-retry-btn';
    retryBtn.textContent = retryingUsers.has(record.user_uuid) ? '重試中...' : '單筆重試';
    retryBtn.disabled = isBusy;
    retryBtn.onclick = async () => {
        $('status').textContent = `正在重試 ${record.username} 的評分...`;
        try {
            await regradeSingleStudent(exam.uuid, record.user_uuid);
            $('status').textContent = `${record.username} 單筆重試成功（${new Date().toLocaleTimeString()}）`;
        } catch (err) {
            $('status').textContent = `${record.username} 重試失敗：${err.message}`;
        }
    };
    bar.append(retryBtn);

    return bar;
}

// render currentExam + attemptRecords from local state
function drawCurrentExam() {
    $('stats').replaceChildren();
    $('rows').replaceChildren();

    const e = currentExam;
    if (!e) {
        $('status').textContent = '尚無已發布考試';
        if ($('regradeAll')) $('regradeAll').disabled = true;
        if ($('studentListMeta')) $('studentListMeta').textContent = '共 0 筆';
        if ($('studentPageInfo')) $('studentPageInfo').textContent = '顯示第 0–0 筆，共 0 筆';
        if ($('studentPrevPage')) $('studentPrevPage').disabled = true;
        if ($('studentNextPage')) $('studentNextPage').disabled = true;
        return;
    }

    const data = attemptRecords;
    const max = (e.questions || []).reduce((s, q) => s + Number(q.points || 0), 0);
    const a = data
        .filter(x => x.status === 'confirmed' && x.score != null)
        .map(x => Number(x.score))
        .filter(Number.isFinite)
        .sort((x, y) => x - y);
    const mean = a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
    const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length);
    const pending = data.filter(x => x.status === 'review').length;
    const failed = data.filter(x => x.status === 'failed').length;
    const bar = (n, total) => `<div class="track"><span style="width:${total ? 100 * n / total : 0}%"></span></div>`;

    if ($('regradeAll')) {
        const regradableCount = data.filter(r => r.status !== 'draft').length;
        $('regradeAll').disabled = batchBusy || !regradableCount;
    }

    if (!reviewOnly) {
        const minScore = a.length ? a[0] : NaN;
        const maxScoreVal = a.length ? a.at(-1) : NaN;
        const passRateText = (a.length > 0 && max > 0)
            ? `${((a.filter(v => (v / max) * 100 >= 60).length / a.length) * 100).toFixed(1)}%`
            : '—';

        const buckets = Array.from({ length: 5 }, (_, i) => {
            const l = (i * max) / 5;
            const h = ((i + 1) * max) / 5;
            const n = a.filter(v => v >= l && (i === 4 ? v <= h : v < h)).length;
            return { l, h, n };
        });
        const maxBucket = Math.max(1, ...buckets.map(b => b.n));

        const distColsHtml = buckets.map((b) => {
            const pctH = b.n > 0 ? Math.max(8, Math.round((b.n / maxBucket) * 100)) : 0;
            return `<div class="analytics-dist-col"><span class="analytics-dist-count">${b.n} 人</span><div class="analytics-dist-bar-wrap"><div class="analytics-dist-bar" style="height:${pctH}%"></div></div><span class="analytics-dist-range">${f(b.l)}–${f(b.h)}</span></div>`;
        }).join('');

        $('stats').innerHTML = `<section class="analytics-summary-head"><div><h2>${esc(e.title)}</h2><p>滿分 ${max} 分 · 自動雙 AI 評分 · 已確認 ${a.length}/${data.length} 筆作答</p></div><a class="btn" href="/teacher/expert/review?exam=${encodeURIComponent(e.uuid)}">查看待複核 (${pending})</a></section><div class="metrics analytics-kpi-strip">${metric('平均分數', f(mean))}${metric('標準差', f(sd))}${metric('最高分', f(maxScoreVal))}${metric('最低分', f(minScore))}${metric('及格率', passRateText)}${[['頂標 PR88', .88], ['前標 PR75', .75], ['均標 PR50', .5], ['後標 PR25', .25], ['底標 PR12', .12]].map(([n, p]) => metric(n, f(pr(a, p)))).join('')}</div><div class="analytics-charts-row"><section class="analytics-dist-card"><div class="analytics-card-head"><h2>班級成績分布</h2><small>區間不重複計數，最後一組含滿分（僅統計已確認成績）</small></div><div class="analytics-dist-chart">${distColsHtml}</div></section><section class="analytics-progress-card"><h2>評分處理進度</h2>${bar(a.length, data.length)}<p>已確認 ${a.length} · 待複核 ${pending} · 評分失敗 ${failed} · 其他 ${data.length - a.length - pending - failed}</p></section></div>`;
    }

    const filtered = getFilteredSortedStudents(data);
    const totalFiltered = filtered.length;
    const pageSize = Math.max(1, Number(studentPageSize) || 20);
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
    if (studentPage > totalPages) studentPage = totalPages;
    if (studentPage < 1) studentPage = 1;

    const startIdx = (studentPage - 1) * pageSize;
    const pageItems = filtered.slice(startIdx, startIdx + pageSize);
    const fromIdx = totalFiltered ? startIdx + 1 : 0;
    const toIdx = startIdx + pageItems.length;

    if ($('studentListMeta')) {
        $('studentListMeta').textContent = totalFiltered === data.length
            ? `共 ${data.length} 筆`
            : `篩選 ${totalFiltered} / 共 ${data.length} 筆`;
    }
    if ($('studentPageInfo')) {
        $('studentPageInfo').textContent = totalFiltered
            ? `顯示第 ${fromIdx}–${toIdx} 筆，共 ${totalFiltered} 筆（第 ${studentPage} / ${totalPages} 頁）`
            : `顯示第 0–0 筆，共 0 筆`;
    }
    if ($('studentPrevPage')) $('studentPrevPage').disabled = studentPage <= 1;
    if ($('studentNextPage')) $('studentNextPage').disabled = studentPage >= totalPages;

    for (const r of pageItems) {
        const canOpenAi = hasAiGradingDetail(r);
        const targetUrl = canOpenAi ? buildAiReviewUrl(e.uuid, r.user_uuid) : '';

        const section = document.createElement('section');
        section.className = 'expert-card'
            + (r.status === 'failed' ? ' is-failed' : '')
            + (canOpenAi ? ' is-clickable' : ' is-ungraded');
        section.dataset.userUuid = String(r.user_uuid || '');

        if (canOpenAi) {
            section.setAttribute('role', 'link');
            section.setAttribute('tabindex', '0');
            section.title = `點擊檢視 ${r.username || '該學生'} 的 AI 評斷結果明細`;
            section.addEventListener('click', (ev) => {
                if (ev.target?.closest?.('button, a, input, select, textarea, summary, details, label')) return;
                location.href = targetUrl;
            });
            section.addEventListener('keydown', (ev) => {
                if (ev.target !== section) return;
                if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    location.href = targetUrl;
                }
            });
        } else {
            section.title = '此學生尚無可供檢視的 AI 評斷結果';
            section.addEventListener('click', () => {
                const who = r.username || r.user_uuid?.slice(0, 8) || '該學生';
                const stText = labels[r.status] || r.status || '未評分';
                $('status').textContent = `${who}目前狀態為「${stText}」，尚無可供檢視的 AI 評斷結果。`;
            });
        }

        const head = document.createElement('div');
        head.className = 'expert-card-head';

        const idRow = document.createElement('div');
        idRow.className = 'expert-student-row';
        const h2 = document.createElement('h2');
        h2.className = 'expert-student-name';
        h2.textContent = r.username || r.user_uuid?.slice(0, 8) || '學生';

        const statusPill = document.createElement('span');
        statusPill.className = `expert-status-pill ${STATUS_CLS[r.status] || 'is-grading'}`;
        statusPill.textContent = labels[r.status] || r.status;
        idRow.append(h2, statusPill);

        const result = r.result || {};
        if (r.status === 'confirmed' && result.adopted_model) {
            const adoptedPill = document.createElement('span');
            adoptedPill.className = 'expert-ok-pill';
            adoptedPill.textContent = `單模型定案（${result.adopted_model === 'gpt' ? 'GPT' : 'Gemini'}）`;
            idRow.append(adoptedPill);
        }

        const scoreRight = document.createElement('div');
        scoreRight.className = 'analytics-student-right';

        const finalScore = document.createElement('div');
        finalScore.className = 'expert-final-score';
        finalScore.textContent = `最終成績：${r.score == null ? '待確認' : r.score} / ${max}`;

        const navHint = document.createElement('span');
        navHint.className = canOpenAi ? 'analytics-view-ai-hint' : 'analytics-no-ai-hint';
        navHint.textContent = canOpenAi ? '檢視 AI 評斷結果 →' : '尚無評斷紀錄';

        scoreRight.append(finalScore, navHint);
        head.append(idRow, scoreRight);
        section.append(head);

        // Structured failure diagnosis + preserved model visualization + single-AI publish shortcut
        if (r.status === 'failed') {
            const gptTotal = getAttemptModelTotal(result, 'gpt');
            const gemTotal = getAttemptModelTotal(result, 'gemini');

            section.append(buildDiagnosisCard(r, result, gptTotal, gemTotal));

            const metricsDiv = document.createElement('div');
            metricsDiv.className = 'metrics';
            metricsDiv.style.marginTop = '12px';
            metricsDiv.innerHTML =
                metric('GPT 總分', gptTotal !== null ? `${f(gptTotal)} / ${max}` : '失敗')
                + metric('Gemini 總分', gemTotal !== null ? `${f(gemTotal)} / ${max}` : '失敗');
            section.append(metricsDiv);

            const details = document.createElement('details');
            details.className = 'expert-visual-details';
            const summary = document.createElement('summary');
            summary.textContent = '檢視已保留的模型評分明細與學生程式碼';
            details.append(summary, buildPreservedQuestionsPanel(e, r));
            section.append(details);

            section.append(buildSingleModelActionBar(e, r, max, gptTotal, gemTotal));
        }

        $('rows').append(section);
    }

    if (!pageItems.length) {
        const empty = document.createElement('div');
        empty.className = 'expert-empty';
        empty.textContent = data.length
            ? '沒有符合目前篩選條件的學生作答紀錄。'
            : (reviewOnly ? '目前沒有待複核或評分失敗的作答' : '尚無作答紀錄');
        $('rows').append(empty);
    }
}

async function render() {
    const token = ++seq;
    currentExam = exams.find(x => String(x.uuid) === String(selectedExamUuid)) || null;
    attemptRecords = [];
    if (!currentExam) {
        drawCurrentExam();
        return;
    }
    try {
        const { data } = await Portal.request('/exams/' + encodeURIComponent(currentExam.uuid) + '/results');
        if (token !== seq) return;
        attemptRecords = data || [];
        drawCurrentExam();
        $('status').textContent = '更新時間：' + new Date().toLocaleTimeString();
    } catch (err) {
        if (token === seq) $('status').textContent = err.message;
    }
}

// batch regrade all submitted attempts using Promise.allSettled for strict error isolation
async function regradeAllStudents() {
    if (batchBusy || !currentExam) return;
    const targets = attemptRecords.filter(r => r.status !== 'draft');
    if (!targets.length) return alert('沒有可重新評分的已繳交作答');
    if (!confirm(`確定要對 ${targets.length} 位學生執行全部重新評分？`)) return;

    batchBusy = true;
    drawCurrentExam();
    $('status').textContent = `正在對 ${targets.length} 筆作答執行重新評分...`;

    try {
        const settled = await Promise.allSettled(
            targets.map(r => regradeSingleStudent(currentExam.uuid, r.user_uuid))
        );
        const okCount = settled.filter(s => s.status === 'fulfilled').length;
        const failCount = settled.length - okCount;
        $('status').textContent = failCount
            ? `批次重評完成：成功 ${okCount} 筆，失敗 ${failCount} 筆（失敗項目可單筆重試或採計單一模型結果發布）`
            : `批次重評完成：全部 ${okCount} 筆皆成功（${new Date().toLocaleTimeString()}）`;
    } finally {
        batchBusy = false;
        drawCurrentExam();
    }
}

$('refresh').onclick = render;
if ($('regradeAll')) {
    $('regradeAll').onclick = regradeAllStudents;
}
$('examSearch')?.addEventListener('input', () => {
    examPage = 1;
    renderExamTable();
});
$('examSort')?.addEventListener('change', () => {
    examPage = 1;
    renderExamTable();
});
$('examPrevPage')?.addEventListener('click', () => {
    if (examPage > 1) {
        examPage -= 1;
        renderExamTable();
    }
});
$('examNextPage')?.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil(getFilteredSortedExams().length / EXAMS_PER_PAGE));
    if (examPage < totalPages) {
        examPage += 1;
        renderExamTable();
    }
});
$('studentSearch')?.addEventListener('input', () => {
    studentPage = 1;
    drawCurrentExam();
});
$('studentStatusFilter')?.addEventListener('change', () => {
    studentPage = 1;
    drawCurrentExam();
});
$('studentSort')?.addEventListener('change', () => {
    studentPage = 1;
    drawCurrentExam();
});
$('studentPageSize')?.addEventListener('change', () => {
    const nextSize = Number($('studentPageSize')?.value);
    studentPageSize = Number.isFinite(nextSize) && nextSize > 0 ? nextSize : 20;
    studentPage = 1;
    drawCurrentExam();
});
$('studentPrevPage')?.addEventListener('click', () => {
    if (studentPage > 1) {
        studentPage -= 1;
        drawCurrentExam();
    }
});
$('studentNextPage')?.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil(getFilteredSortedStudents(attemptRecords).length / (Number(studentPageSize) || 20)));
    if (studentPage < totalPages) {
        studentPage += 1;
        drawCurrentExam();
    }
});

if (!['teacher', 'admin'].includes(ACG.user()?.role)) {
    location.replace('/login');
} else {
    Portal.request('/exams')
        .then(r => {
            exams = (r.data || []).filter(e => e.status === 'published');
            const sorted = getFilteredSortedExams();
            const examUuidParam = new URLSearchParams(location.search).get('exam');
            if (examUuidParam && sorted.some(e => String(e.uuid) === examUuidParam)) {
                selectedExamUuid = examUuidParam;
                const idx = sorted.findIndex(e => String(e.uuid) === examUuidParam);
                examPage = Math.floor(idx / EXAMS_PER_PAGE) + 1;
            } else if (sorted.length) {
                selectedExamUuid = sorted[0].uuid;
            }
            renderExamTable();
            render();
        })
        .catch(e => {
            $('status').textContent = e.message;
        });
}
