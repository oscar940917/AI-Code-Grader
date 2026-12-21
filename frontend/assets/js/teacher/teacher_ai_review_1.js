// /teacher/ai/review - Standalone AI grading review & manual/batch regrade page (admin only)
if (!['teacher', 'admin'].includes(ACG.user()?.role)) {
    location.replace('/login');
}

const $ = id => document.getElementById(id);

let examsList = [];
let selectedExamUuid = new URLSearchParams(location.search).get('exam') || '';
let currentExam = null;
let attempts = [];
let batchRunning = false;
const expandedUsers = new Set();
const gradingUsers = new Set();

const STATUS_META = {
    confirmed: { label: '已確認', cls: 'status-confirmed' },
    review: { label: '待專家複核', cls: 'status-review' },
    failed: { label: '評分失敗', cls: 'status-failed' },
    grading: { label: '評分中', cls: 'status-grading' },
    queued: { label: '排隊中', cls: 'status-queued' },
    draft: { label: '作答中', cls: 'status-draft' },
};

const SANDBOX_META = {
    PASSED: { label: '編譯與測資通過', cls: 'is-ok' },
    COMPILED_NO_TESTS: { label: '編譯通過（無自動測資）', cls: 'is-ok' },
    COMPILATION_ERROR: { label: '編譯失敗', cls: 'is-err' },
    TEST_FAILED: { label: '測資未全過', cls: 'is-warn' },
    UNAVAILABLE: { label: '沙盒未啟用（直接由 AI 評分）', cls: '' },
    EMPTY: { label: '未作答', cls: '' },
};

function setStatus(msg) {
    $('statusMsg').textContent = msg || '';
}

function formatDateTime(isoStr) {
    return ACG.formatLocalDateTime(isoStr);
}

function getExamMaxScore() {
    return (currentExam?.questions || []).reduce((sum, q) => sum + Number(q.points || 0), 0);
}

function getFilteredAttempts() {
    const statusVal = $('statusFilter').value;
    const keyword = $('studentFilter').value.trim().toLowerCase();

    return attempts.filter(a => {
        if (statusVal === 'grading') {
            if (a.status !== 'grading' && a.status !== 'queued') return false;
        } else if (statusVal && a.status !== statusVal) {
            return false;
        }
        if (keyword) {
            const name = String(a.username || a.user_uuid || '').toLowerCase();
            if (!name.includes(keyword)) return false;
        }
        return true;
    });
}

function renderExamMeta() {
    const bar = $('examMetaBar');
    bar.replaceChildren();
    if (!currentExam) return;

    const cfg = currentExam.ai_grading_config || {};
    const parts = [
        `狀態：${currentExam.status === 'published' ? '已發布' : '草稿'}`,
        `題數：${(currentExam.questions || []).length} 題（總分 ${getExamMaxScore()} 分）`,
        `時間：${formatDateTime(currentExam.start)} ～ ${formatDateTime(currentExam.end)}`,
        `編譯失敗部分給分：${cfg.allow_partial_on_compile_error !== false ? '開啟' : '關閉'}`,
        `測資未過部分給分：${cfg.allow_partial_on_test_fail !== false ? '開啟' : '關閉'}`,
        `部分給分上限：${cfg.partial_score_cap_percent ?? 50}%`,
    ];
    for (const text of parts) {
        const span = document.createElement('span');
        span.textContent = text;
        bar.append(span);
    }
}

function renderKpis() {
    $('kpiTotal').textContent = String(attempts.length);
    $('kpiConfirmed').textContent = String(attempts.filter(a => a.status === 'confirmed').length);
    $('kpiReview').textContent = String(attempts.filter(a => a.status === 'review').length);
    $('kpiFailed').textContent = String(attempts.filter(a => a.status === 'failed').length);

    const hasFailed = attempts.some(a => a.status === 'failed');
    $('retryFailedBtn').disabled = batchRunning || !hasFailed;
    $('batchGradeBtn').disabled = batchRunning || !getFilteredAttempts().length;
    $('refreshBtn').disabled = batchRunning || !selectedExamUuid;
}

function buildModelCard(modelName, modelData, errorMessage, questionPoints, lineBinder = null, fallbackCompileLines = []) {
    const card = document.createElement('div');
    card.className = 'model-card' + (errorMessage ? ' has-error' : '');

    const head = document.createElement('div');
    head.className = 'model-head';

    const nameEl = document.createElement('span');
    nameEl.className = 'model-name';
    nameEl.textContent = modelName;

    const scoreEl = document.createElement('span');
    scoreEl.className = 'model-score';
    if (modelData) {
        const shownTotal = modelData.total ?? modelData.total_score ?? 0;
        const capInfo = modelData.capped && modelData.raw_total !== undefined
            ? `（原 ${modelData.raw_total}）`
            : '';
        scoreEl.textContent = `${shownTotal} / ${questionPoints} 分${capInfo}`;
    } else {
        scoreEl.textContent = '評分失敗';
        scoreEl.style.color = '#fca5a5';
    }

    head.append(nameEl, scoreEl);
    card.append(head);

    if (errorMessage) {
        const err = document.createElement('div');
        err.className = 'error-alert';
        err.textContent = `${modelName} 異常：${errorMessage}`;
        card.append(err);
    }

    if (!modelData) return card;

    // per-rule breakdown table (aligned with callAI_grade output schema)
    if (Array.isArray(modelData.breakdown) && modelData.breakdown.length) {
        const table = document.createElement('table');
        table.className = 'breakdown-table';

        const thead = document.createElement('thead');
        thead.innerHTML = '<tr><th>評分規則</th><th>得分</th><th>評語</th></tr>';
        table.append(thead);

        const tbody = document.createElement('tbody');
        for (const item of modelData.breakdown) {
            const tr = document.createElement('tr');

            const tdRule = document.createElement('td');
            const pill = document.createElement('span');
            const isAuto = item.type === 'auto_test';
            pill.className = `rule-type-pill ${isAuto ? 'is-auto' : 'is-ai'}`;
            pill.textContent = isAuto ? '自動測資' : 'AI 評斷';
            const ruleTxt = document.createElement('span');
            ruleTxt.textContent = item.rule || `規則 ${(item.rule_index ?? 0) + 1}`;
            tdRule.append(pill, ruleTxt);

            const tdScore = document.createElement('td');
            tdScore.className = 'breakdown-score-cell';
            tdScore.textContent = `${item.earned_score ?? 0} / ${item.max_score ?? 0}`;

            const tdReason = document.createElement('td');
            tdReason.textContent = item.reason || '—';

            const { lines: resolvedLines, mode: resolvedMode } = ACGCode.resolveRuleHighlight(item, fallbackCompileLines);
            if (lineBinder && resolvedLines.length) {
                lineBinder.bind(tr, resolvedLines, { mode: resolvedMode, badgeTarget: tdRule });
            }

            tr.append(tdRule, tdScore, tdReason);
            tbody.append(tr);
        }
        table.append(tbody);
        card.append(table);
    }

    const sugText = String(modelData.improvement_suggestions || '').trim();
    const fbText = sugText || String(modelData.feedback || '').trim();
    if (fbText) {
        const fb = document.createElement('div');
        fb.className = 'model-feedback';
        fb.textContent = sugText ? `AI 修改建議：\n${sugText}` : fbText;
        card.append(fb);
    }

    return card;
}

function buildAttemptDetail(attempt) {
    const detail = document.createElement('div');
    detail.className = 'attempt-detail';

    if (attempt.result?.error) {
        const alert = document.createElement('div');
        alert.className = 'error-alert';
        const lines = [attempt.result.error];
        if (Array.isArray(attempt.result.errors) && attempt.result.errors.length) {
            lines.push(...attempt.result.errors);
        }
        alert.textContent = lines.join('\n');
        detail.append(alert);
    }

    const questions = currentExam?.questions || [];
    const qCount = Math.max(
        questions.length,
        Array.isArray(attempt.result?.items) ? attempt.result.items.length : 0,
        Object.keys(attempt.answers || {}).length
    );

    if (!qCount) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = '此測驗尚無題目作答紀錄。';
        detail.append(p);
        return detail;
    }

    for (let i = 0; i < qCount; i++) {
        const q = questions[i];
        const qTitleText = q?.title || `第 ${i + 1} 題`;
        const qPoints = Number(q?.points) || 0;
        const item = attempt.result?.items?.[i] || null;

        const block = document.createElement('div');
        block.className = 'question-block';

        const qHead = document.createElement('div');
        qHead.className = 'question-head';

        const titleEl = document.createElement('div');
        titleEl.className = 'question-title';
        titleEl.textContent = `Q${i + 1}. ${qTitleText}（配分 ${qPoints} 分）`;
        qHead.append(titleEl);

        if (item?.sandbox?.status) {
            const sbMeta = SANDBOX_META[item.sandbox.status] || { label: item.sandbox.status, cls: '' };
            const badge = document.createElement('span');
            badge.className = `sandbox-badge ${sbMeta.cls}`;
            badge.textContent = item.sandbox.status === 'TEST_FAILED'
                ? `${sbMeta.label}（${item.sandbox.passed}/${item.sandbox.total}）`
                : sbMeta.label;
            qHead.append(badge);
        }
        block.append(qHead);

        // full student submitted code with shared ACGCode syntax highlighting & error-line binding
        const codeText = attempt.answers?.[i] ?? '';
        const viewer = ACGCode.createViewer(codeText, {
            language: 'C/C++',
            emptyText: '（學生未作答）',
            maxHeight: '320px',
        });
        viewer.style.marginBottom = '12px';
        block.append(viewer);

        const lineBinder = ACGCode.createLineBinder(viewer);
        const compileLines = item?.sandbox?.status === 'COMPILATION_ERROR'
            ? ACGCode.sanitizeLineNumbers(
                Array.isArray(item.sandbox.error_lines) && item.sandbox.error_lines.length
                    ? item.sandbox.error_lines
                    : ACGCode.extractCompileErrorLines(item.sandbox.stderr)
            )
            : [];

        // compiler stderr if compilation failed
        if (item?.sandbox?.status === 'COMPILATION_ERROR' && item.sandbox.stderr) {
            const stderrBox = document.createElement('div');
            stderrBox.className = 'error-alert';
            stderrBox.style.marginBottom = '12px';
            const stderrHead = document.createElement('div');
            stderrHead.style.marginBottom = '4px';
            const stderrTitle = document.createElement('strong');
            stderrTitle.textContent = '編譯器錯誤輸出 (stderr)：';
            stderrHead.append(stderrTitle);
            const stderrBody = document.createElement('div');
            stderrBody.textContent = item.sandbox.stderr;
            stderrBox.append(stderrHead, stderrBody);
            if (compileLines.length) {
                lineBinder.bind(stderrBox, compileLines, { badgeTarget: stderrHead });
            }
            block.append(stderrBox);
        }

        // partial credit cap indicator
        if (item?.partial_cap_applied && item.score_cap !== null && item.score_cap !== undefined) {
            const cap = document.createElement('div');
            cap.className = 'cap-notice';
            cap.textContent = `已套用部分給分上限：最高 ${item.score_cap} 分`;
            block.append(cap);
        }

        if (item) {
            const modelsGrid = document.createElement('div');
            modelsGrid.className = 'models-grid';
            modelsGrid.append(
                buildModelCard('GPT 評斷', item.gpt, item.errors?.gpt, qPoints, lineBinder, compileLines),
                buildModelCard('Gemini 評斷', item.gemini, item.errors?.gemini, qPoints, lineBinder, compileLines)
            );
            block.append(modelsGrid);
            // Automatically highlight the first error item when expanded
            lineBinder.selectFirst({ scroll: false });
        } else {
            const pending = document.createElement('p');
            pending.className = 'text-xs text-slate-400';
            pending.textContent = '尚未執行 AI 評斷，可點擊上方「手動評斷」按鈕立即執行。';
            block.append(pending);
        }

        detail.append(block);
    }

    return detail;
}

function renderAttempts() {
    renderKpis();
    const container = $('attemptsList');
    container.replaceChildren();

    if (!selectedExamUuid) {
        const empty = document.createElement('div');
        empty.className = 'empty-card';
        empty.textContent = '請先從上方選單選擇要檢視與評斷的測驗。';
        container.append(empty);
        return;
    }

    const filtered = getFilteredAttempts();
    if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-card';
        empty.textContent = attempts.length
            ? '沒有符合目前篩選條件的學生繳交紀錄。'
            : '此測驗目前尚無學生繳交紀錄。';
        container.append(empty);
        return;
    }

    const maxScore = getExamMaxScore();
    const qTotal = (currentExam?.questions || []).length;

    for (const attempt of filtered) {
        const isBusy = gradingUsers.has(attempt.user_uuid) || attempt.status === 'grading';
        const isExpanded = expandedUsers.has(attempt.user_uuid);
        const stMeta = isBusy
            ? { label: 'AI 評斷中...', cls: 'status-grading' }
            : (STATUS_META[attempt.status] || { label: attempt.status || '未知', cls: 'status-draft' });

        const card = document.createElement('article');
        card.className = 'attempt-card' + (attempt.status === 'failed' ? ' is-failed' : '');

        const header = document.createElement('div');
        header.className = 'attempt-header';

        const left = document.createElement('div');
        const idRow = document.createElement('div');
        idRow.className = 'attempt-identity';

        const nameEl = document.createElement('span');
        nameEl.className = 'attempt-username';
        nameEl.textContent = attempt.username || attempt.user_uuid.slice(0, 8);

        const pill = document.createElement('span');
        pill.className = `status-pill ${stMeta.cls}`;
        pill.textContent = stMeta.label;
        idRow.append(nameEl, pill);

        const answered = Object.values(attempt.answers || {}).filter(v => String(v || '').trim()).length;
        const scoresRow = document.createElement('div');
        scoresRow.className = 'attempt-scores';

        const chips = [
            `作答：${answered}/${qTotal} 題`,
            `GPT：${attempt.result?.gpt ?? '—'}`,
            `Gemini：${attempt.result?.gemini ?? '—'}`,
            `最終分數：${attempt.score !== null && attempt.score !== undefined ? `${attempt.score} / ${maxScore}` : '待定'}`,
        ];
        for (const text of chips) {
            const chip = document.createElement('span');
            chip.className = 'score-chip';
            chip.textContent = text;
            scoresRow.append(chip);
        }

        left.append(idRow, scoresRow);

        const actions = document.createElement('div');
        actions.className = 'attempt-actions';

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'secondary';
        toggleBtn.textContent = isExpanded ? '收合詳情' : '展開程式碼與逐條評分';
        toggleBtn.onclick = () => {
            if (expandedUsers.has(attempt.user_uuid)) {
                expandedUsers.delete(attempt.user_uuid);
            } else {
                expandedUsers.add(attempt.user_uuid);
            }
            renderAttempts();
        };

        const regradeBtn = document.createElement('button');
        regradeBtn.type = 'button';
        regradeBtn.disabled = isBusy;
        regradeBtn.textContent = isBusy
            ? '評斷中...'
            : (attempt.status === 'failed' ? '重新評斷未評部分' : (attempt.result ? '檢查／局部重評' : '手動評斷'));
        regradeBtn.onclick = () => runSingleRegrade(attempt.user_uuid, { forceAll: false });

        actions.append(toggleBtn, regradeBtn);

        // provide explicit opt-in force-regrade button for already finished attempts
        if (attempt.result && attempt.status !== 'failed') {
            const forceBtn = document.createElement('button');
            forceBtn.type = 'button';
            forceBtn.className = 'secondary';
            forceBtn.disabled = isBusy;
            forceBtn.textContent = '強制全部重評';
            forceBtn.onclick = () => {
                if (confirm(`確定要清除既有分數並強制重評 ${attempt.username || '此學生'} 的所有題目與模型嗎？`)) {
                    runSingleRegrade(attempt.user_uuid, { forceAll: true });
                }
            };
            actions.append(forceBtn);
        }
        header.append(left, actions);
        card.append(header);

        if (isExpanded) {
            card.append(buildAttemptDetail(attempt));
        }

        container.append(card);
    }
}

// run isolated single-student precision partial regrade (reuses succeeded models/questions unless forceAll=true)
async function runSingleRegrade(userUuid, { silentStatus = false, forceAll = false } = {}) {
    if (!selectedExamUuid || !userUuid || gradingUsers.has(userUuid)) {
        return { ok: false, skipped: true };
    }
    gradingUsers.add(userUuid);
    expandedUsers.add(userUuid);
    renderAttempts();

    try {
        const res = await fetch(
            `/api/v1/exams/${encodeURIComponent(selectedExamUuid)}/regrade/${encodeURIComponent(userUuid)}`,
            {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ force_all: Boolean(forceAll) }),
            }
        );

        let payload = null;
        try {
            payload = await res.json();
        } catch {
            payload = null;
        }

        if (payload?.data) {
            const idx = attempts.findIndex(a => a.user_uuid === userUuid);
            if (idx >= 0) {
                attempts[idx] = payload.data;
            } else {
                attempts.unshift(payload.data);
            }
        }

        const ok = res.ok && payload?.success !== false;
        const rerunInfo = payload?.rerun_message ? `（${payload.rerun_message}）` : '';
        if (!silentStatus) {
            setStatus(ok
                ? `已完成 ${payload?.data?.username || ''} 評斷${rerunInfo}`
                : `評斷異常${rerunInfo}：${payload?.message || 'HTTP ' + res.status}`);
        }
        return { ok, message: payload?.message || '', rerunMessage: payload?.rerun_message || '' };
    } catch (err) {
        if (!silentStatus) {
            setStatus(`單筆評斷請求失敗：${err.message}`);
        }
        return { ok: false, message: err.message };
    } finally {
        gradingUsers.delete(userUuid);
        renderAttempts();
    }
}

// run batch AI grading using Promise.allSettled so one student failure never breaks other students
async function runBatchRegrade(targets) {
    if (batchRunning || !targets.length) return;
    batchRunning = true;
    renderKpis();
    setStatus(`正在批次執行 ${targets.length} 位學生的 AI 評斷（各筆獨立隔離）...`);

    try {
        const settled = await Promise.allSettled(
            targets.map(a => runSingleRegrade(a.user_uuid, { silentStatus: true }))
        );
        let okCount = 0;
        let failCount = 0;
        for (const item of settled) {
            if (item.status === 'fulfilled' && item.value?.ok) okCount++;
            else failCount++;
        }
        setStatus(`批次 AI 評斷完成：成功 ${okCount} 筆、失敗 ${failCount} 筆（失敗項目可單筆重試）。`);
    } finally {
        batchRunning = false;
        renderAttempts();
    }
}

async function loadSelectedExam() {
    if (!selectedExamUuid) {
        currentExam = null;
        attempts = [];
        renderExamMeta();
        renderAttempts();
        return;
    }

    // sync URL query param without reload so bookmarking/refreshing keeps the same exam
    const url = new URL(location.href);
    url.searchParams.set('exam', selectedExamUuid);
    history.replaceState(null, '', url.pathname + url.search);

    setStatus('載入測驗與學生繳交紀錄中...');
    try {
        const [examRes, resultsRes] = await Promise.all([
            Portal.request('/exams/' + encodeURIComponent(selectedExamUuid)),
            Portal.request('/exams/' + encodeURIComponent(selectedExamUuid) + '/results'),
        ]);
        currentExam = examRes.data;
        attempts = Array.isArray(resultsRes.data) ? resultsRes.data : [];
        setStatus('');
        renderExamMeta();
        renderAttempts();
    } catch (e) {
        setStatus(`載入失敗：${e.message}`);
        attempts = [];
        renderAttempts();
    }
}

$('examSelect').addEventListener('change', () => {
    selectedExamUuid = $('examSelect').value;
    expandedUsers.clear();
    loadSelectedExam();
});
$('statusFilter').addEventListener('change', renderAttempts);
$('studentFilter').addEventListener('input', renderAttempts);
$('refreshBtn').addEventListener('click', loadSelectedExam);
$('batchGradeBtn').addEventListener('click', () => runBatchRegrade(getFilteredAttempts()));
$('retryFailedBtn').addEventListener('click', () => runBatchRegrade(attempts.filter(a => a.status === 'failed')));

// bootstrap exam dropdown
(async () => {
    try {
        const res = await Portal.request('/exams');
        examsList = Array.isArray(res.data) ? res.data : [];

        const select = $('examSelect');
        select.replaceChildren();
        if (!examsList.length) {
            select.add(new Option('尚無任何測驗', ''));
            renderAttempts();
            return;
        }

        for (const ex of examsList) {
            const label = `${ex.title}（${ex.status === 'published' ? '已發布' : '草稿'} · ${(ex.questions || []).length} 題）`;
            select.add(new Option(label, ex.uuid));
        }

        // prefer URL ?exam=..., otherwise prefer first published exam, else first exam
        if (!selectedExamUuid || !examsList.some(e => e.uuid === selectedExamUuid)) {
            const firstPublished = examsList.find(e => e.status === 'published');
            selectedExamUuid = (firstPublished || examsList[0]).uuid;
        }
        select.value = selectedExamUuid;
        await loadSelectedExam();
    } catch (e) {
        setStatus(`無法載入測驗清單：${e.message}`);
    }
})();
