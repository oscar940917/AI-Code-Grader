// /teacher/expert/review - Structured dual-AI review with syntax-highlighted code & side-by-side comparison
const $ = id => document.getElementById(id);
let exams = [];
let currentExam = null;
let attemptRecords = [];
let seq = 0;
let focusedUserUuid = new URLSearchParams(location.search).get('user') || '';
const retryingUsers = new Set();
const publishingUsers = new Set();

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

async function adoptSingleModelAndPublish(examUuid, record, modelKey, customScore) {
    const label = modelKey === 'gpt' ? 'GPT' : 'Gemini';
    publishingUsers.add(record.user_uuid);
    drawCurrentExam();
    $('status').textContent = `正在採計 ${record.username} 的 ${label} 結果並發布...`;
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
        $('status').textContent = `已採計 ${record.username} 的 ${label} 結果並發布（${res.score} 分）`;
    } catch (err) {
        alert(err.message);
        $('status').textContent = `發布失敗：${err.message}`;
    } finally {
        publishingUsers.delete(record.user_uuid);
        drawCurrentExam();
    }
}

const reviewOnly = location.pathname.replace(/\/+$/, '') === '/teacher/expert/review';

const STATUS_META = {
    draft: { label: '作答中', cls: 'is-grading' },
    queued: { label: '等待評分', cls: 'is-grading' },
    grading: { label: '評分中', cls: 'is-grading' },
    failed: { label: '評分失敗', cls: 'is-failed' },
    review: { label: '待專家複核', cls: 'is-review' },
    confirmed: { label: '已確認', cls: 'is-confirmed' },
};

const SANDBOX_META = {
    PASSED: { label: '編譯與測資通過', cls: 'is-ok' },
    COMPILED_NO_TESTS: { label: '編譯通過（無自動測資）', cls: 'is-ok' },
    COMPILATION_ERROR: { label: '編譯失敗', cls: 'is-err' },
    TEST_FAILED: { label: '測資未全過', cls: 'is-warn' },
    UNAVAILABLE: { label: '沙盒未啟用（直接由 AI 評分）', cls: '' },
    EMPTY: { label: '未作答', cls: '' },
};

const fmtNum = n => Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '—';

function getModelTotal(modelData) {
    if (!modelData || typeof modelData !== 'object') return null;
    const raw = modelData.total ?? modelData.total_score;
    const n = Number(raw);
    return raw !== null && raw !== undefined && Number.isFinite(n) ? n : null;
}

function buildMetricCard(label, value, extraCls = '') {
    const div = document.createElement('div');
    div.className = 'metric' + (extraCls ? ` ${extraCls}` : '');
    const small = document.createElement('small');
    small.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = String(value);
    div.append(small, strong);
    return div;
}

function findPeerRule(peerModel, ruleItem, fallbackIndex) {
    if (!Array.isArray(peerModel?.breakdown)) return null;
    if (ruleItem?.rule_index !== undefined && ruleItem?.rule_index !== null) {
        const byIdx = peerModel.breakdown.find(b => b.rule_index === ruleItem.rule_index);
        if (byIdx) return byIdx;
    }
    return peerModel.breakdown[fallbackIndex] || null;
}

function buildModelComparisonCard(
    modelName,
    modelData,
    peerModelData,
    errorMessage,
    questionPoints,
    questionHasDiff,
    lineBinder = null,
    fallbackCompileLines = []
) {
    const card = document.createElement('div');
    card.className = 'expert-model-card'
        + (errorMessage ? ' has-error' : '')
        + (!errorMessage && questionHasDiff ? ' has-diff' : '');

    const head = document.createElement('div');
    head.className = 'expert-model-head';

    const nameEl = document.createElement('span');
    nameEl.className = 'expert-model-name';
    nameEl.textContent = modelName;

    const scoreEl = document.createElement('span');
    scoreEl.className = 'expert-model-score' + (questionHasDiff ? ' is-diff' : '');
    const myTotal = getModelTotal(modelData);
    if (myTotal !== null) {
        const capInfo = modelData.capped && modelData.raw_total !== undefined
            ? `（原 ${modelData.raw_total}）`
            : '';
        scoreEl.textContent = `${fmtNum(myTotal)} / ${questionPoints} 分${capInfo}`;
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
        err.textContent = `${modelName} 異常：${errorMessage}`;
        card.append(err);
    }

    if (!modelData) return card;

    if (Array.isArray(modelData.breakdown) && modelData.breakdown.length) {
        const table = document.createElement('table');
        table.className = 'expert-breakdown-table';

        const thead = document.createElement('thead');
        thead.innerHTML = '<tr><th>評分規則</th><th>得分</th><th>扣分原因 / 評語</th></tr>';
        table.append(thead);

        const tbody = document.createElement('tbody');
        modelData.breakdown.forEach((rowItem, idx) => {
            const tr = document.createElement('tr');
            const peerRow = findPeerRule(peerModelData, rowItem, idx);
            const myScore = Number(rowItem.earned_score ?? 0);
            const peerScore = peerRow ? Number(peerRow.earned_score ?? 0) : null;
            const isRowDiff = peerScore !== null && Number.isFinite(myScore) && Number.isFinite(peerScore) && myScore !== peerScore;
            if (isRowDiff) {
                tr.className = 'is-score-diff';
            }

            const tdRule = document.createElement('td');
            const isAuto = rowItem.type === 'auto_test';
            const pill = document.createElement('span');
            pill.className = `expert-rule-pill ${isAuto ? 'is-auto' : 'is-ai'}`;
            pill.textContent = isAuto ? '自動測資' : 'AI 評斷';

            const ruleText = document.createElement('span');
            ruleText.textContent = rowItem.rule || `規則 ${(rowItem.rule_index ?? idx) + 1}`;
            tdRule.append(pill, ruleText);

            if (isRowDiff) {
                const delta = Math.abs(myScore - peerScore);
                const diffTag = document.createElement('span');
                diffTag.className = 'expert-diff-tag';
                diffTag.textContent = `差 ${fmtNum(delta)} 分`;
                tdRule.append(diffTag);
            }

            const { lines: resolvedLines, mode: resolvedMode } = ACGCode.resolveRuleHighlight(rowItem, fallbackCompileLines);
            if (lineBinder && resolvedLines.length) {
                lineBinder.bind(tr, resolvedLines, { mode: resolvedMode, badgeTarget: tdRule });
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

function buildQuestionsDetail(exam, record) {
    const wrapper = document.createElement('div');
    wrapper.className = 'expert-questions';

    const questions = Array.isArray(exam?.questions) ? exam.questions : [];
    const items = Array.isArray(record.result?.items) ? record.result.items : [];
    const answerKeys = Object.keys(record.answers || {}).map(Number).filter(Number.isFinite);
    const maxAnswerIdx = answerKeys.length ? Math.max(...answerKeys) + 1 : 0;
    const qCount = Math.max(questions.length, items.length, maxAnswerIdx);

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

        const badges = document.createElement('div');
        badges.className = 'expert-q-badges';

        if (item?.sandbox?.status) {
            const sbMeta = SANDBOX_META[item.sandbox.status] || { label: item.sandbox.status, cls: '' };
            const sbBadge = document.createElement('span');
            sbBadge.className = `expert-sandbox-badge ${sbMeta.cls}`;
            sbBadge.textContent = item.sandbox.status === 'TEST_FAILED'
                ? `${sbMeta.label}（${item.sandbox.passed}/${item.sandbox.total}）`
                : sbMeta.label;
            badges.append(sbBadge);
        }

        const gptTotal = getModelTotal(item?.gpt);
        const gemTotal = getModelTotal(item?.gemini);
        const hasTotalDiff = gptTotal !== null && gemTotal !== null && Math.abs(gptTotal - gemTotal) > 0;
        if (gptTotal !== null && gemTotal !== null) {
            const diffVal = Math.abs(gptTotal - gemTotal);
            const diffBadge = document.createElement('span');
            diffBadge.className = 'expert-diff-badge' + (diffVal === 0 ? ' is-aligned' : '');
            diffBadge.textContent = diffVal === 0
                ? '兩模型分數一致'
                : `模型落差：±${fmtNum(diffVal)} 分`;
            badges.append(diffBadge);
        }

        qHead.append(titleEl, badges);
        block.append(qHead);

        // Syntax-highlighted read-only code viewer aligned with /student/exam Monaco theme
        const codeText = record.answers?.[i] ?? '';
        const viewer = ACGCode.createViewer(codeText, {
            language: 'C/C++',
            emptyText: '（學生本題未作答）',
            maxHeight: '320px',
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
                lineBinder.bind(stderrBox, compileLines, { badgeTarget: stderrHead });
            }
            block.append(stderrBox);
        }

        if (item?.partial_cap_applied && item.score_cap !== null && item.score_cap !== undefined) {
            const cap = document.createElement('div');
            cap.className = 'expert-cap-notice';
            cap.textContent = `已套用部分給分上限：最高 ${item.score_cap} 分`;
            block.append(cap);
        }

        if (item && (item.gpt || item.gemini || item.errors?.gpt || item.errors?.gemini)) {
            const modelsGrid = document.createElement('div');
            modelsGrid.className = 'expert-models-grid';
            modelsGrid.append(
                buildModelComparisonCard('GPT 評斷', item.gpt, item.gemini, item.errors?.gpt, qPoints, hasTotalDiff, lineBinder, compileLines),
                buildModelComparisonCard('Gemini 評斷', item.gemini, item.gpt, item.errors?.gemini, qPoints, hasTotalDiff, lineBinder, compileLines)
            );
            block.append(modelsGrid);
        }

        // Automatically highlight the first error item's lines when the code block renders
        lineBinder.selectFirst({ scroll: false });

        wrapper.append(block);
    }

    return wrapper;
}

function upsertAttemptRecord(userUuid, nextRecord) {
    const idx = attemptRecords.findIndex(r => r.user_uuid === userUuid);
    if (idx >= 0) {
        attemptRecords[idx] = nextRecord;
    } else {
        attemptRecords.push(nextRecord);
    }
}

// isolated single-student retry using /regrade/:userUuid so partial results & errors stay visible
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

        const errMsg = payload?.message || payload?.error || ('重試失敗 (HTTP ' + res.status + ')');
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
            upsertAttemptRecord(userUuid, { ...latest, status: 'failed', _error: err.message || '重試失敗' });
            drawCurrentExam();
        }
        throw err;
    } finally {
        retryingUsers.delete(userUuid);
        drawCurrentExam();
    }
}

function drawCurrentExam() {
    $('stats').replaceChildren();
    $('rows').replaceChildren();

    const e = currentExam;
    if (!e) {
        $('status').textContent = '尚無已發布考試';
        return;
    }

    const max = (e.questions || []).reduce((s, q) => s + Number(q.points || 0), 0);
    const statusMode = $('statusFilter')?.value || (reviewOnly ? 'pending' : 'all');
    const studentQuery = ($('studentSearch')?.value || '').trim().toLowerCase();

    const list = attemptRecords.filter((r) => {
        if (focusedUserUuid && String(r.user_uuid) !== String(focusedUserUuid)) {
            return false;
        }
        if (statusMode === 'pending') {
            if (!(r.status === 'review' || r.status === 'failed' || r.status === 'grading')) return false;
        } else if (statusMode !== 'all') {
            if (r.status !== statusMode) return false;
        }
        if (studentQuery) {
            const haystack = [r.username, r.name, r.user_uuid].filter(Boolean).join(' ').toLowerCase();
            if (!haystack.includes(studentQuery)) return false;
        }
        return true;
    });

    if (focusedUserUuid) {
        const matched = attemptRecords.find(r => String(r.user_uuid) === String(focusedUserUuid));
        const banner = document.createElement('div');
        banner.className = 'expert-focus-banner';
        const info = document.createElement('span');
        info.textContent = matched
            ? `目前鎖定檢視學生：${matched.username || matched.user_uuid}`
            : `目前鎖定檢視學生 UUID：${focusedUserUuid}`;
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'analytics-page-btn';
        clearBtn.textContent = '顯示本場全部學生';
        clearBtn.onclick = () => {
            focusedUserUuid = '';
            const url = new URL(location.href);
            url.searchParams.delete('user');
            history.replaceState(null, '', url.pathname + url.search);
            drawCurrentExam();
        };
        banner.append(info, clearBtn);
        $('stats').append(banner);
    }

    if ($('filterCount')) {
        $('filterCount').textContent = `顯示 ${list.length} / 共 ${attemptRecords.length} 筆`;
    }

    if (!list.length) {
        const empty = document.createElement('div');
        empty.className = 'expert-empty';
        empty.textContent = attemptRecords.length
            ? '沒有符合目前篩選條件的作答紀錄。'
            : '目前沒有待複核或評分失敗的作答';
        $('rows').append(empty);
        return;
    }

    for (const r of list) {
        const stMeta = STATUS_META[r.status] || { label: r.status || '未知', cls: 'is-grading' };
        const section = document.createElement('section');
        section.className = 'expert-card' + (r.status === 'failed' ? ' is-failed' : '');

        // Header
        const head = document.createElement('div');
        head.className = 'expert-card-head';

        const idRow = document.createElement('div');
        idRow.className = 'expert-student-row';
        const h2 = document.createElement('h2');
        h2.className = 'expert-student-name';
        h2.textContent = r.username || r.user_uuid?.slice(0, 8) || '學生';

        const statusPill = document.createElement('span');
        statusPill.className = `expert-status-pill ${stMeta.cls}`;
        statusPill.textContent = stMeta.label;
        idRow.append(h2, statusPill);

        const finalScore = document.createElement('div');
        finalScore.className = 'expert-final-score';
        finalScore.textContent = `最終成績：${r.score == null ? '待確認' : r.score} / ${max}`;

        head.append(idRow, finalScore);
        section.append(head);

        const result = r.result || {};

        if (r.status === 'review') {
            const gptVal = Number(result.gpt);
            const gemVal = Number(result.gemini);
            const diffVal = Number.isFinite(Number(result.diff))
                ? Number(result.diff)
                : (Number.isFinite(gptVal) && Number.isFinite(gemVal) ? Math.abs(gptVal - gemVal) : NaN);

            const metricsDiv = document.createElement('div');
            metricsDiv.className = 'metrics';
            metricsDiv.append(
                buildMetricCard('GPT 總分', `${fmtNum(gptVal)} / ${max}`),
                buildMetricCard('Gemini 總分', `${fmtNum(gemVal)} / ${max}`),
                buildMetricCard('模型總分落差', Number.isFinite(diffVal) ? `±${fmtNum(diffVal)} 分` : '—', diffVal > 0 ? 'expert-metric-diff' : '')
            );
            section.append(metricsDiv);

            section.append(buildQuestionsDetail(e, r));

            // Decision bar
            const bar = document.createElement('div');
            bar.className = 'expert-decision-bar';

            const field = document.createElement('div');
            field.className = 'expert-decision-field';
            const inputId = `review-score-${r.user_uuid}`;
            const lbl = document.createElement('label');
            lbl.htmlFor = inputId;
            lbl.textContent = `教師複核最終分數（0 ～ ${max} 分）`;

            const input = document.createElement('input');
            input.id = inputId;
            input.type = 'number';
            input.min = 0;
            input.max = max;
            input.step = 'any';
            if (Number.isFinite(gptVal) && Number.isFinite(gemVal)) {
                input.value = String(Math.round(((gptVal + gemVal) / 2) * 10) / 10);
            }

            field.append(lbl, input);

            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = '確認複核分數';
            b.onclick = async () => {
                if (input.value === '' || !input.checkValidity()) return alert('請輸入有效分數');
                b.disabled = true;
                try {
                    await Portal.request(
                        '/exams/' + encodeURIComponent(e.uuid) + '/review/' + encodeURIComponent(r.user_uuid),
                        'POST',
                        { score: Number(input.value) }
                    );
                    render();
                } catch (err) {
                    alert(err.message);
                    b.disabled = false;
                }
            };

            bar.append(field, b);
            section.append(bar);
        }

        if (r.status === 'failed') {
            const gptTotal = getAttemptModelTotal(result, 'gpt');
            const gemTotal = getAttemptModelTotal(result, 'gemini');

            const diag = document.createElement('div');
            diag.className = 'expert-diag-card';
            const diagHead = document.createElement('div');
            diagHead.className = 'expert-diag-head';
            const diagTitle = document.createElement('span');
            diagTitle.className = 'expert-diag-title';
            diagTitle.textContent = '模型執行診斷';
            const gptPill = document.createElement('span');
            gptPill.className = gptTotal !== null ? 'expert-ok-pill' : 'expert-failed-pill';
            gptPill.textContent = gptTotal !== null ? `GPT 成功（${fmtNum(gptTotal)} 分）` : 'GPT 失敗';
            const gemPill = document.createElement('span');
            gemPill.className = gemTotal !== null ? 'expert-ok-pill' : 'expert-failed-pill';
            gemPill.textContent = gemTotal !== null ? `Gemini 成功（${fmtNum(gemTotal)} 分）` : 'Gemini 失敗';
            diagHead.append(diagTitle, gptPill, gemPill);
            diag.append(diagHead);

            const diagSum = document.createElement('p');
            diagSum.className = 'expert-diag-summary';
            diagSum.textContent = r._error || result.error || '雙 AI 評分失敗，可採計已成功之單一模型結果直接發布或單筆重試。';
            diag.append(diagSum);

            const techLines = [];
            if (Array.isArray(result.errors) && result.errors.length) techLines.push(...result.errors);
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
            section.append(diag);

            if (gptTotal !== null || gemTotal !== null) {
                const metricsDiv = document.createElement('div');
                metricsDiv.className = 'metrics';
                metricsDiv.style.marginTop = '12px';
                metricsDiv.append(
                    buildMetricCard('GPT 總分', gptTotal !== null ? `${fmtNum(gptTotal)} / ${max}` : '失敗'),
                    buildMetricCard('Gemini 總分', gemTotal !== null ? `${fmtNum(gemTotal)} / ${max}` : '失敗')
                );
                section.append(metricsDiv);
            }

            section.append(buildQuestionsDetail(e, r));

            const bar = document.createElement('div');
            bar.className = 'expert-decision-bar';
            const isBusy = retryingUsers.has(r.user_uuid) || publishingUsers.has(r.user_uuid);

            const survivingModels = [];
            if (gptTotal !== null) survivingModels.push({ key: 'gpt', label: 'GPT', score: gptTotal });
            if (gemTotal !== null) survivingModels.push({ key: 'gemini', label: 'Gemini', score: gemTotal });

            if (survivingModels.length > 0) {
                const firstModel = survivingModels[0];
                const field = document.createElement('div');
                field.className = 'expert-decision-field';
                const inputId = `expert-adopt-score-${r.user_uuid}`;
                const lbl = document.createElement('label');
                lbl.htmlFor = inputId;
                lbl.textContent = `單模型定案分數（預設 ${firstModel.label}：${fmtNum(firstModel.score)} 分，可微調）`;
                const input = document.createElement('input');
                input.id = inputId;
                input.type = 'number';
                input.min = 0;
                input.max = max;
                input.step = 'any';
                input.value = String(Math.min(max, Math.max(0, firstModel.score)));
                field.append(lbl, input);
                bar.append(field);

                for (const m of survivingModels) {
                    const adoptBtn = document.createElement('button');
                    adoptBtn.type = 'button';
                    adoptBtn.className = 'expert-adopt-btn';
                    adoptBtn.disabled = isBusy;
                    adoptBtn.textContent = publishingUsers.has(r.user_uuid)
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
                        if (!confirm(`確定要採計 ${m.label} 結果並以 ${targetScore} 分發布給 ${r.username} 查看嗎？`)) {
                            return;
                        }
                        adoptSingleModelAndPublish(e.uuid, r, m.key, targetScore);
                    };
                    bar.append(adoptBtn);
                }
            }

            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'expert-retry-btn';
            b.textContent = retryingUsers.has(r.user_uuid) ? '重試中...' : '單筆重試';
            b.disabled = isBusy;
            b.onclick = async () => {
                $('status').textContent = `正在重試 ${r.username} 的評分...`;
                try {
                    await regradeSingleStudent(e.uuid, r.user_uuid);
                    $('status').textContent = `${r.username} 單筆重試成功`;
                } catch (err) {
                    $('status').textContent = `${r.username} 重試失敗：${err.message}`;
                }
            };
            bar.append(b);
            section.append(bar);
        }

        if (r.status === 'confirmed') {
            const details = document.createElement('details');
            details.className = 'expert-visual-details';
            if ((focusedUserUuid && String(r.user_uuid) === String(focusedUserUuid)) || list.length === 1) {
                details.open = true;
            }
            const sum = document.createElement('summary');
            sum.textContent = result.adopted_model
                ? `檢視已確認評分明細（單模型定案：${result.adopted_model === 'gpt' ? 'GPT' : 'Gemini'}）`
                : '檢視已確認評分明細與程式碼';
            details.append(sum, buildQuestionsDetail(e, r));
            section.append(details);
        }

        if (r.status === 'grading') {
            const note = document.createElement('p');
            note.className = 'muted';
            note.textContent = '系統正在執行雙 AI 評分中，請稍候重新整理...';
            section.append(note);
        }

        $('rows').append(section);
    }
}

async function render() {
    const token = ++seq;
    currentExam = exams.find(x => String(x.uuid) === $('exams').value) || null;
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

$('refresh').onclick = render;
$('exams').onchange = () => {
    focusedUserUuid = '';
    const url = new URL(location.href);
    if ($('exams').value) url.searchParams.set('exam', $('exams').value);
    url.searchParams.delete('user');
    history.replaceState(null, '', url.pathname + url.search);
    render();
};
$('statusFilter')?.addEventListener('change', drawCurrentExam);
$('studentSearch')?.addEventListener('input', () => {
    if (focusedUserUuid) {
        focusedUserUuid = '';
        const url = new URL(location.href);
        url.searchParams.delete('user');
        history.replaceState(null, '', url.pathname + url.search);
    }
    drawCurrentExam();
});

if (!['teacher', 'admin'].includes(ACG.user()?.role)) {
    location.replace('/login');
} else {
    const initParams = new URLSearchParams(location.search);
    const statusParam = initParams.get('status');
    const validStatuses = ['pending', 'review', 'failed', 'confirmed', 'all'];
    if ($('statusFilter')) {
        if (statusParam && validStatuses.includes(statusParam)) {
            $('statusFilter').value = statusParam;
        } else if (focusedUserUuid) {
            $('statusFilter').value = 'all';
        }
    }

    Portal.request('/exams')
        .then(r => {
            exams = (r.data || []).filter(e => e.status === 'published');
            for (const e of exams) {
                $('exams').add(new Option(e.title, e.uuid));
            }
            const examUuid = initParams.get('exam');
            if (exams.some(e => String(e.uuid) === examUuid)) {
                $('exams').value = examUuid;
            }
            render();
        })
        .catch(e => {
            $('status').textContent = e.message;
        });
}
