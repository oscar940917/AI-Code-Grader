const sel = document.getElementById('questionSelect');
const MAX_EXAM_CUSTOM_TESTS = 5;
const examTestStateByQ = new Map();
let isExamSandboxRunning = false;
let lastExamClosedState = false;
let examDescPanelOpen = true;

function renderExamIoPre(pre, val, emptyFallback) {
    if (window.ACGInvisible?.renderIntoPre) {
        return window.ACGInvisible.renderIntoPre(pre, val, {
            emptyText: emptyFallback,
            emptyClass: 'is-muted',
        });
    }
    if (val === null || val === undefined || val === '') {
        pre.className = 'is-muted';
        pre.textContent = emptyFallback;
    } else {
        pre.classList.remove('is-muted');
        pre.textContent = String(val);
    }
    return null;
}

if (window.ACGInvisible) {
    const outWrap = document.querySelector('.output-container');
    if (outWrap) {
        window.ACGInvisible.bindContainer(outWrap, 'io');
    }
    const actionsWrap = document.querySelector('.exam-test-actions');
    if (actionsWrap && !actionsWrap.querySelector('[data-acg-invis-toggle="io"]')) {
        actionsWrap.prepend(window.ACGInvisible.createToggleButton({
            scope: 'io',
            label: '顯示不可見字元',
            compact: true,
        }));
    }
}

function getQuestionPublicTests(q) {
    if (!q || !Array.isArray(q.public_tests)) return [];
    return q.public_tests
        .filter((t) => t && !t.hidden)
        .map((t) => ({ input: String(t.input ?? ''), output: String(t.output ?? '') }));
}

function getExamQuestionTestState(qIdx) {
    if (!examTestStateByQ.has(qIdx)) {
        const q = exam?.questions?.[qIdx];
        const pubTests = getQuestionPublicTests(q);
        examTestStateByQ.set(qIdx, {
            activeTab: 'result',
            preferredMode: pubTests.length > 0 ? 'default' : 'custom',
            customTests: [{ stdin: '', expected_output: '' }],
            lastResult: null,
            statusText: '準備就緒，點擊上方「▶ 執行測試」可針對目前程式碼跑公開或自訂測資。',
            statusIsError: false,
        });
    }
    return examTestStateByQ.get(qIdx);
}

function isExamWorkspaceClosed() {
    if (!exam) return true;
    const nowMs = Date.now();
    const startMs = ACG.parseUtcMs(exam.start);
    const endMs = ACG.parseUtcMs(exam.end);
    const remaining = Number.isFinite(endMs) ? Math.max(0, Math.ceil((endMs - nowMs) / 1000)) : 0;
    const notStarted = Number.isFinite(startMs) && nowMs < startMs;
    const finished = typeof finishKey === 'function' ? ACG.read(finishKey(), false) : false;
    return Boolean(finished || exam.status !== 'published' || notStarted || !remaining || ACG.user()?.role !== 'student');
}

function syncExamRunButtons(closedOverride = null) {
    if (closedOverride !== null) {
        lastExamClosedState = Boolean(closedOverride);
    } else {
        lastExamClosedState = isExamWorkspaceClosed();
    }
    const closed = lastExamClosedState;
    const q = exam?.questions?.[qi];
    const hasPublicTests = getQuestionPublicTests(q).length > 0;

    const runBtn = document.getElementById('run-btn');
    if (runBtn && exam) {
        runBtn.hidden = false;
        runBtn.disabled = closed || isExamSandboxRunning;
        runBtn.textContent = isExamSandboxRunning ? '⏳ 測試執行中...' : '▶ 執行測試';
    }

    const defBtn = document.getElementById('examRunDefaultBtn');
    if (defBtn) {
        defBtn.disabled = !exam || closed || isExamSandboxRunning || !hasPublicTests;
        defBtn.textContent = isExamSandboxRunning ? '⏳ 執行中...' : '▶ 跑預設測資';
    }

    const cusBtn = document.getElementById('examRunCustomBtn');
    if (cusBtn) {
        cusBtn.disabled = !exam || closed || isExamSandboxRunning;
        cusBtn.textContent = isExamSandboxRunning ? '⏳ 執行中...' : '▶ 跑自訂測資';
    }
}

window.syncExamRunButtons = syncExamRunButtons;
window.isExamSandboxRunning = () => isExamSandboxRunning;

function switchExamTestTab(tabName) {
    const state = getExamQuestionTestState(qi);
    state.activeTab = tabName;
    if (tabName === 'default' || tabName === 'custom') {
        state.preferredMode = tabName;
    }

    const paneMap = {
        result: document.getElementById('examPaneResult'),
        default: document.getElementById('examPaneDefault'),
        custom: document.getElementById('examPaneCustom'),
    };
    for (const [k, el] of Object.entries(paneMap)) {
        if (el) el.hidden = k !== tabName;
    }
    document.querySelectorAll('.exam-test-tab').forEach((btn) => {
        const active = btn.dataset.examTab === tabName;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
    });
}

function renderExamDefaultTests(publicTests) {
    const wrap = document.getElementById('examDefaultTestsPreview');
    const countEl = document.getElementById('examDefaultCount');
    if (countEl) countEl.textContent = String(publicTests.length);
    if (!wrap) return;
    wrap.replaceChildren();

    if (!publicTests.length) {
        const empty = document.createElement('div');
        empty.className = 'exam-test-empty';
        empty.textContent = '本題尚未設定公開範例測資，請切換至「自訂測資」分頁輸入測試資料並執行測試。';
        wrap.append(empty);
        return;
    }

    publicTests.forEach((tc, idx) => {
        const card = document.createElement('div');
        card.className = 'exam-test-card';

        const head = document.createElement('div');
        head.className = 'exam-test-card-head';
        head.textContent = `公開範例測資 #${idx + 1}`;
        card.append(head);

        const io = document.createElement('div');
        io.className = 'exam-io-two';

        const makeCol = (lblTxt, val, emptyFallback) => {
            const col = document.createElement('div');
            col.className = 'exam-io-col';
            const lbl = document.createElement('label');
            lbl.textContent = lblTxt;
            const pre = document.createElement('pre');
            renderExamIoPre(pre, val, emptyFallback);
            col.append(lbl, pre);
            return col;
        };

        io.append(
            makeCol('輸入 (stdin)', tc.input, '（無輸入）'),
            makeCol('預期輸出 (expected)', tc.output, '（空字串）')
        );
        card.append(io);
        wrap.append(card);
    });
}

function renderExamCustomTests(state) {
    const list = document.getElementById('examCustomTestsList');
    const countEl = document.getElementById('examCustomCount');
    const addBtn = document.getElementById('examAddCustomBtn');
    if (!state.customTests.length) {
        state.customTests.push({ stdin: '', expected_output: '' });
    }
    if (countEl) countEl.textContent = `${state.customTests.length}/${MAX_EXAM_CUSTOM_TESTS}`;
    if (addBtn) addBtn.disabled = state.customTests.length >= MAX_EXAM_CUSTOM_TESTS;
    if (!list) return;
    list.replaceChildren();

    state.customTests.forEach((tc, idx) => {
        const card = document.createElement('div');
        card.className = 'exam-test-card';

        const head = document.createElement('div');
        head.className = 'exam-test-card-head';
        const title = document.createElement('span');
        title.textContent = `自訂測資 #${idx + 1}`;
        head.append(title);

        if (state.customTests.length > 1) {
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'exam-del-row-btn';
            delBtn.textContent = '刪除';
            delBtn.onclick = () => {
                if (state.customTests.length <= 1) return;
                state.customTests.splice(idx, 1);
                renderExamCustomTests(state);
            };
            head.append(delBtn);
        }
        card.append(head);

        const io = document.createElement('div');
        io.className = 'exam-io-two';

        const colIn = document.createElement('div');
        colIn.className = 'exam-io-col';
        const lblIn = document.createElement('label');
        lblIn.textContent = '輸入 (stdin)';
        const taIn = document.createElement('textarea');
        taIn.className = 'exam-custom-textarea';
        taIn.placeholder = '例如：3 5';
        taIn.value = tc.stdin ?? '';
        taIn.oninput = () => { tc.stdin = taIn.value; };
        colIn.append(lblIn, taIn);

        const colOut = document.createElement('div');
        colOut.className = 'exam-io-col';
        const lblOut = document.createElement('label');
        lblOut.textContent = '預期輸出 (expected，選填)';
        const taOut = document.createElement('textarea');
        taOut.className = 'exam-custom-textarea';
        taOut.placeholder = '留空則僅顯示實際 stdout 輸出';
        taOut.value = tc.expected_output ?? '';
        taOut.oninput = () => { tc.expected_output = taOut.value; };
        colOut.append(lblOut, taOut);

        io.append(colIn, colOut);
        card.append(io);
        list.append(card);
    });
}

function renderExamSandboxResult(data) {
    const area = document.getElementById('examRunResultArea');
    if (!area) return;
    area.replaceChildren();
    if (!data) {
        area.hidden = true;
        return;
    }
    area.hidden = false;

    const bar = document.createElement('div');
    bar.className = 'exam-run-summary';

    const badge = document.createElement('span');
    const modeLabel = data.mode === 'custom' ? '自訂測資' : '預設公開測資';
    if (data.status === 'COMPILATION_ERROR') {
        badge.className = 'exam-run-badge is-fail';
        badge.textContent = `${modeLabel} · 編譯失敗`;
    } else if (data.status === 'UNAVAILABLE') {
        badge.className = 'exam-run-badge is-fail';
        badge.textContent = '沙盒環境暫時無法使用';
    } else if (data.status === 'RUNTIME_ERROR') {
        badge.className = 'exam-run-badge is-fail';
        badge.textContent = `${modeLabel} · 執行發生錯誤`;
    } else if (data.checked_total > 0) {
        const allPass = data.passed_count === data.checked_total;
        badge.className = `exam-run-badge ${allPass ? 'is-pass' : 'is-fail'}`;
        badge.textContent = `${modeLabel} · 通過 ${data.passed_count} / ${data.checked_total} 筆`;
    } else {
        badge.className = 'exam-run-badge is-info';
        badge.textContent = `${modeLabel} · 執行完成（僅輸出檢視）`;
    }

    const dur = document.createElement('span');
    dur.className = 'exam-run-duration';
    dur.textContent = Number.isFinite(data.duration_ms) ? `耗時 ${data.duration_ms} ms` : '';

    bar.append(badge, dur);
    area.append(bar);

    if (data.status === 'COMPILATION_ERROR' || data.status === 'UNAVAILABLE') {
        const errBox = document.createElement('div');
        errBox.className = 'exam-run-compile-err';
        errBox.textContent = data.message || '編譯或沙盒執行失敗';
        area.append(errBox);
        return;
    }

    const results = Array.isArray(data.results) ? data.results : [];
    if (!results.length) {
        const note = document.createElement('div');
        note.className = 'exam-test-empty';
        note.textContent = data.message || '沒有回傳任何測資輸出。';
        area.append(note);
        return;
    }

    const list = document.createElement('div');
    list.className = 'exam-tests-list';
    for (const r of results) {
        let cls = 'is-info';
        let stText = '僅檢視輸出';
        if (r.error) {
            cls = 'is-fail';
            stText = '執行錯誤 ✗';
        } else if (r.has_expected) {
            cls = r.passed ? 'is-pass' : 'is-fail';
            stText = r.passed ? '通過 ✓' : '未通過 ✗';
        }

        const card = document.createElement('div');
        card.className = `exam-test-card ${cls}`;

        const head = document.createElement('div');
        head.className = 'exam-test-card-head';
        const name = document.createElement('span');
        name.textContent = `測資 #${r.index}`;
        const pill = document.createElement('span');
        pill.className = `exam-run-badge ${cls}`;
        pill.textContent = stText;
        head.append(name, pill);
        card.append(head);

        const io = document.createElement('div');
        io.className = 'exam-io-three';

        const makeCol = (lblTxt, val, mutedFallback) => {
            const col = document.createElement('div');
            col.className = 'exam-io-col';
            const lbl = document.createElement('label');
            lbl.textContent = lblTxt;
            const pre = document.createElement('pre');
            renderExamIoPre(pre, val, mutedFallback);
            col.append(lbl, pre);
            return col;
        };

        io.append(
            makeCol('輸入 (stdin)', r.input, '（無輸入）'),
            makeCol('預期輸出 (expected)', r.has_expected ? r.expected : '', r.has_expected ? '（空字串）' : '（未設定預期輸出）'),
            makeCol('實際輸出 (actual)', r.actual, '（無輸出）')
        );
        card.append(io);

        if (r.error) {
            const errDiv = document.createElement('div');
            errDiv.className = 'exam-run-case-err';
            errDiv.textContent = `錯誤訊息：${r.error}`;
            card.append(errDiv);
        }

        list.append(card);
    }
    area.append(list);
}

function renderExamTestPanelForCurrentQuestion() {
    if (!exam) return;
    const q = exam.questions[qi];
    const state = getExamQuestionTestState(qi);
    const pubTests = getQuestionPublicTests(q);

    renderExamDefaultTests(pubTests);
    renderExamCustomTests(state);
    renderExamSandboxResult(state.lastResult);

    const outEl = document.getElementById('output');
    if (outEl) {
        outEl.textContent = state.statusText;
        outEl.classList.toggle('is-error', Boolean(state.statusIsError));
    }

    switchExamTestTab(state.activeTab || 'result');
    syncExamRunButtons();
}

async function runExamSandbox(explicitMode = null) {
    if (isExamSandboxRunning || !exam || !editor) return;
    if (isExamWorkspaceClosed()) {
        alert('考試已結束或您已完成繳卷，無法再執行測試');
        return;
    }

    const targetQi = qi;
    const targetQ = exam.questions[targetQi];
    if (!targetQ?.uuid) return;

    const state = getExamQuestionTestState(targetQi);
    const pubTests = getQuestionPublicTests(targetQ);
    const code = editor.getValue();

    if (!code.trim()) {
        state.statusText = '請先在編輯器輸入 C++ 程式碼再執行測試。';
        state.statusIsError = true;
        renderExamTestPanelForCurrentQuestion();
        switchExamTestTab('result');
        return;
    }

    let mode = explicitMode;
    if (!mode) {
        if (state.activeTab === 'custom') mode = 'custom';
        else if (state.activeTab === 'default') mode = 'default';
        else mode = state.preferredMode === 'custom' || !pubTests.length ? 'custom' : 'default';
    }

    if (mode === 'default' && !pubTests.length) {
        state.statusText = '本題尚未設定公開範例測資，已為您切換至「自訂測資」分頁。';
        state.statusIsError = true;
        renderExamTestPanelForCurrentQuestion();
        switchExamTestTab('custom');
        return;
    }

    const payload = { mode, code };
    if (mode === 'custom') {
        payload.custom_tests = state.customTests.slice(0, MAX_EXAM_CUSTOM_TESTS).map((t) => ({
            stdin: String(t.stdin ?? ''),
            expected_output: String(t.expected_output ?? ''),
        }));
        if (!payload.custom_tests.length) {
            state.statusText = '請至少填寫 1 組自訂測資。';
            state.statusIsError = true;
            renderExamTestPanelForCurrentQuestion();
            switchExamTestTab('custom');
            return;
        }
    }

    state.preferredMode = mode;
    isExamSandboxRunning = true;
    state.statusText = `正在送往沙盒執行第 ${targetQi + 1} 題（${mode === 'custom' ? '自訂測資' : '預設公開測資'}，不計入正式成績）...`;
    state.statusIsError = false;
    switchExamTestTab('result');
    if (qi === targetQi) {
        const outEl = document.getElementById('output');
        if (outEl) {
            outEl.textContent = state.statusText;
            outEl.classList.remove('is-error');
        }
    }
    syncExamRunButtons();

    try {
        const res = await fetch(
            '/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/questions/' + encodeURIComponent(targetQ.uuid) + '/run',
            {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            }
        );
        let data;
        try {
            data = await res.json();
        } catch {
            throw new Error(`伺服器回應格式異常（HTTP ${res.status}）`);
        }
        if (!res.ok || data.success === false) {
            throw new Error(data.message || data.error || `沙盒測試失敗（HTTP ${res.status}）`);
        }
        state.lastResult = data;
        state.statusText = `第 ${targetQi + 1} 題測試完成（${new Date().toLocaleTimeString()}）`;
        state.statusIsError = false;
    } catch (err) {
        state.statusText = `測試失敗：${err.message}`;
        state.statusIsError = true;
    } finally {
        isExamSandboxRunning = false;
        if (qi === targetQi) {
            renderExamTestPanelForCurrentQuestion();
            switchExamTestTab('result');
        } else {
            syncExamRunButtons();
        }
    }
}

window.runExamSandbox = runExamSandbox;

// Bind exam test panel tabs & buttons
document.querySelectorAll('.exam-test-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
        if (!exam) return;
        switchExamTestTab(btn.dataset.examTab || 'result');
    });
});
document.getElementById('examRunDefaultBtn')?.addEventListener('click', () => runExamSandbox('default'));
document.getElementById('examRunCustomBtn')?.addEventListener('click', () => runExamSandbox('custom'));
document.getElementById('examAddCustomBtn')?.addEventListener('click', () => {
    if (!exam) return;
    const state = getExamQuestionTestState(qi);
    if (state.customTests.length >= MAX_EXAM_CUSTOM_TESTS) return;
    state.customTests.push({ stdin: '', expected_output: '' });
    renderExamCustomTests(state);
});

function setupExamSidebar() {
    document.body.classList.add('exam-workspace');
    const side = document.getElementById('studentSidebar');
    side.removeAttribute('data-acg-side');
    side.replaceChildren();
    const h = document.createElement('h3');
    h.textContent = '考試題目';
    side.append(h);
    exam.questions.forEach((q, i) => {
        const b = document.createElement('button');
        b.className = 'exam-question';
        b.dataset.q = i;
        b.onclick = () => {
            saveExamDraft();
            qi = i;
            sel.value = i;
            loadQuestion();
        };
        side.append(b);
    });
    refreshExamStatus();
    syncExamRunButtons();
}

function loadQuestion() {
    let q = exam.questions[qi];
    const panel = document.querySelector('.problem-container');
    panel.replaceChildren();

    const examDescText = String(exam?.description ?? exam?.desc ?? '').trim();
    if (examDescText) {
        const descDetails = document.createElement('details');
        descDetails.id = 'examDescPanel';
        descDetails.className = 'exam-desc-panel';
        descDetails.open = examDescPanelOpen;
        descDetails.addEventListener('toggle', () => {
            examDescPanelOpen = descDetails.open;
        });

        const descSummary = document.createElement('summary');
        descSummary.className = 'exam-desc-summary';
        descSummary.textContent = '📋 考試說明與作答注意事項';

        const descBody = document.createElement('div');
        descBody.className = 'exam-desc-body';
        descBody.textContent = examDescText;

        descDetails.append(descSummary, descBody);
        panel.append(descDetails);
    }

    const h3 = document.createElement('h3');
    h3.textContent = `第 ${qi + 1} 題：${q.title}`;
    const ptsP = document.createElement('p');
    ptsP.textContent = `配分：${q.points} 分`;
    const descHead = document.createElement('h4');
    descHead.textContent = '題目描述';
    const renderer = window.ACGQuestionRenderer || window.QuestionRenderer;
    const descBox = document.createElement('div');
    descBox.className = 'acg-q-rendered';
    if (renderer) {
        renderer.render(descBox, q.description);
    } else {
        descBox.textContent = q.description || '';
    }
    panel.append(h3, ptsP, descHead, descBox);

    if (q.input && String(q.input).trim()) {
        const inHead = document.createElement('h4');
        inHead.textContent = '輸入格式';
        const inBox = document.createElement('div');
        inBox.className = 'acg-q-rendered';
        if (renderer) {
            renderer.render(inBox, q.input);
        } else {
            const inPre = document.createElement('pre');
            inPre.textContent = q.input;
            inBox.append(inPre);
        }
        panel.append(inHead, inBox);
    }
    if (q.output && String(q.output).trim()) {
        const outHead = document.createElement('h4');
        outHead.textContent = '輸出格式';
        const outBox = document.createElement('div');
        outBox.className = 'acg-q-rendered';
        if (renderer) {
            renderer.render(outBox, q.output);
        } else {
            const outPre = document.createElement('pre');
            outPre.textContent = q.output;
            outBox.append(outPre);
        }
        panel.append(outHead, outBox);
    }

    refreshExamStatus();
    editor.setValue(drafts[qi] ?? ACG.latest().find(s => s.examUuid === exam.uuid && s.student === ACG.user()?.uuid && s.q === qi)?.code ?? '');
    renderExamTestPanelForCurrentQuestion();
}

if (exam) {
    exam.questions.forEach((q, i) => sel.add(new Option(q.title, i)));
    sel.onchange = () => {
        if (!editor) return;
        saveExamDraft();
        qi = Number(sel.value);
        loadQuestion();
    };
    syncExamRunButtons();
} else {
    sel.hidden = true;
}

async function submitAnswer() {
    let u = ACG.user();
    if (ACG.read(finishKey(), false) || !exam || !editor || u?.role !== 'student' || exam.status !== 'published' || ACG.getExamPhase(exam) !== 'active')
        return alert('請登入學生帳號並選擇進行中的考試');
    let code = editor.getValue();
    if (!code.trim())
        return alert('請輸入答案');
    try {
        const r = await fetch('/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/answer', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ q: qi, code })
        });
        if (!r.ok)
            throw Error((await r.json()).message || '提交失敗');
    } catch (e) {
        return alert(e.message);
    }
    let a = ACG.subs();
    a.push({ uuid: crypto.randomUUID(), examUuid: exam.uuid, q: qi, student: u.uuid, code, time: new Date().toISOString() });
    ACG.write('acg_submissions', a);
    const state = getExamQuestionTestState(qi);
    state.statusText = `第 ${qi + 1} 題作答已儲存至伺服器（${new Date().toLocaleTimeString()}）`;
    state.statusIsError = false;
    const outEl = document.getElementById('output');
    if (outEl) {
        outEl.textContent = state.statusText;
        outEl.classList.remove('is-error');
    }
    switchExamTestTab('result');
    refreshExamStatus();
}
