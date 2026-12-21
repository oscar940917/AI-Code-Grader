// /teacher/exam/create - build/edit draft or published exams with per-question hybrid (ai / auto_test) grading rules
const sessionReady = ['teacher', 'admin'].includes(ACG.user()?.role)
    ? Promise.resolve(ACG.user())
    : ACG.ensureSession(['teacher', 'admin']);

const $ = id => document.getElementById(id);

let examUuid = new URLSearchParams(location.search).get('uuid');
let isEditingExisting = false;
let isEditingPublished = false;
let bankQuestions = []; // full question bank from GET /api/v1/questions
// ordered list: [{ question_uuid, points, grading_rules: [{ type, rule, points, visible_to_student, stdin?, expected_output? }] }]
let selectedItems = [];
// Single shared bank panel position state machine: 'top' (default, order: 2) | 'bottom' (order: 4) | 'closed' (display: none)
let bankPanelPos = 'top';

function applyBankPanelState() {
    const panel = $('questionBankPanel');
    const topBtn = $('bankToggleTopBtn');
    const bottomBtn = $('bankToggleBottomBtn');
    const quickBtn = $('bankQuickCollapseBtn');
    const flow = $('examQuestionsFlow');
    if (!panel) return;

    const isTopOpen = bankPanelPos === 'top';
    const isBottomOpen = bankPanelPos === 'bottom';
    const isClosed = bankPanelPos === 'closed';

    panel.classList.toggle('is-top', isTopOpen);
    panel.classList.toggle('is-bottom', isBottomOpen);
    panel.classList.toggle('is-closed', isClosed);
    if (flow) flow.dataset.bankPos = bankPanelPos;

    if (topBtn) {
        topBtn.classList.toggle('is-active', isTopOpen);
        topBtn.setAttribute('aria-expanded', String(isTopOpen));
        topBtn.textContent = isTopOpen ? '▲ 收合題庫' : '▼ 新增題目';
    }
    if (bottomBtn) {
        bottomBtn.classList.toggle('is-active', isBottomOpen);
        bottomBtn.setAttribute('aria-expanded', String(isBottomOpen));
        bottomBtn.textContent = isBottomOpen ? '▲ 收合題庫' : '▼ 新增題目';
    }
    if (quickBtn) {
        quickBtn.textContent = isBottomOpen ? '▼ 收合題庫' : '▲ 收合題庫';
    }
}

function toggleBankPanel(side) {
    if (side !== 'top' && side !== 'bottom') return;
    bankPanelPos = bankPanelPos === side ? 'closed' : side;
    applyBankPanelState();
}

function closeBankPanel() {
    bankPanelPos = 'closed';
    applyBankPanelState();
}

window.ExamBankPanel = {
    getState: () => bankPanelPos,
    toggle: toggleBankPanel,
    close: closeBankPanel,
};

function parseGrades(raw) {
    if (!raw) return {};
    if (typeof raw === 'string') {
        try { return JSON.parse(raw); } catch { return {}; }
    }
    return raw;
}

function getBankQuestion(uuid) {
    return bankQuestions.find(q => q.uuid === uuid) || null;
}

// extract default AI grading rules from a bank question's grades.rubrics or grades.rules (if any)
function extractInitialRulesFromBank(bankQ) {
    const grades = bankQ?.grades || {};
    if (Array.isArray(grades.rubrics) && grades.rubrics.length) {
        return grades.rubrics.map(r => ({
            type: 'ai',
            rule: String(r?.name ?? r?.rule ?? '').trim(),
            points: Math.max(0, Number(r?.score ?? r?.points) || 0),
            visible_to_student: r?.visible_to_student !== false,
        }));
    }
    if (Array.isArray(grades.rules) && grades.rules.length) {
        const parsed = [];
        for (const ruleText of grades.rules) {
            const m = String(ruleText).match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
            if (m) {
                parsed.push({ type: 'ai', rule: m[1].trim(), points: Number(m[2]), visible_to_student: true });
            } else if (String(ruleText).trim()) {
                parsed.push({ type: 'ai', rule: String(ruleText).trim(), points: 0, visible_to_student: true });
            }
        }
        return parsed;
    }
    return [];
}

function updateCapHint() {
    const cap = Number($('partialCapPercent')?.value);
    const showCap = Number.isFinite(cap) ? Math.min(100, Math.max(0, Math.round(cap))) : 50;
    const allowAny = $('allowPartialCompile')?.checked || $('allowPartialTestFail')?.checked;
    if ($('partialCapPercent')) {
        $('partialCapPercent').disabled = !allowAny;
    }
    if ($('partialCapHint')) {
        $('partialCapHint').textContent = allowAny
            ? `開啟部分給分時，單題配分 100 分最高僅給予 ${showCap} 分（${showCap}%）。`
            : '兩項部分給分開關皆已關閉：編譯失敗或測資未全過將直接給予 0 分並記錄原因。';
    }
}

function updateTotal() {
    const total = selectedItems.reduce((sum, item) => sum + (Number(item.points) || 0), 0);
    $('examTotal').textContent = `考試總分：${total} 分（已選 ${selectedItems.length} 題）`;
    $('selectedCount').textContent = `共 ${selectedItems.length} 題`;
}

// update a single question card's rule-sum badge without re-rendering inputs
function refreshRuleSumBadge(badgeEl, item) {
    const rules = item.grading_rules || [];
    const targetPts = Number(item.points) || 0;
    if (!rules.length) {
        badgeEl.className = 'q-rules-sum';
        badgeEl.textContent = `未設定自訂規則（0 / ${targetPts} 分，將沿用預設規則）`;
        return;
    }
    const sum = rules.reduce((acc, r) => acc + (Number(r.points) || 0), 0);
    const aiCount = rules.filter(r => (r.type || 'ai') === 'ai').length;
    const autoCount = rules.length - aiCount;
    const modeTag = autoCount && !aiCount ? ' · 純自動測資' : '';

    if (sum === targetPts) {
        badgeEl.className = 'q-rules-sum is-match';
        badgeEl.textContent = `已配置：${sum} / ${targetPts} 分（一致${modeTag}）`;
    } else {
        const diff = targetPts - sum;
        const diffLabel = diff > 0 ? `尚餘 ${diff} 分` : `超額 ${Math.abs(diff)} 分`;
        badgeEl.className = 'q-rules-sum is-mismatch';
        badgeEl.textContent = `已配置：${sum} / ${targetPts} 分（${diffLabel}${modeTag}）`;
    }
}

function toggleBankQuestion(questionUuid, checked) {
    const idx = selectedItems.findIndex(item => item.question_uuid === questionUuid);
    if (checked && idx === -1) {
        const q = getBankQuestion(questionUuid);
        const defaultPoints = Number(q?.grades?.total) > 0 ? Number(q.grades.total) : 100;
        selectedItems.push({
            question_uuid: questionUuid,
            points: defaultPoints,
            grading_rules: extractInitialRulesFromBank(q),
        });
    } else if (!checked && idx >= 0) {
        selectedItems.splice(idx, 1);
    }
    renderBankList();
    renderSelectedList();
}

function moveSelected(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= selectedItems.length) return;
    const [moved] = selectedItems.splice(index, 1);
    selectedItems.splice(target, 0, moved);
    renderSelectedList();
}

function removeSelected(index) {
    selectedItems.splice(index, 1);
    renderBankList();
    renderSelectedList();
}

function addRuleToItem(itemIndex, ruleType = 'ai') {
    const item = selectedItems[itemIndex];
    if (!item) return;
    item.grading_rules = item.grading_rules || [];
    const used = item.grading_rules.reduce((sum, r) => sum + (Number(r.points) || 0), 0);
    const remaining = Math.max(0, (Number(item.points) || 0) - used);
    item.grading_rules.push(
        ruleType === 'auto_test'
            ? { type: 'auto_test', rule: `自動測資 #${item.grading_rules.length + 1}`, points: remaining, visible_to_student: true, stdin: '', expected_output: '' }
            : { type: 'ai', rule: '', points: remaining, visible_to_student: true }
    );
    renderSelectedList();
}

function removeRuleFromItem(itemIndex, ruleIndex) {
    const item = selectedItems[itemIndex];
    if (!item || !Array.isArray(item.grading_rules)) return;
    item.grading_rules.splice(ruleIndex, 1);
    renderSelectedList();
}

function renderBankList() {
    const container = $('bankList');
    container.replaceChildren();

    const chapter = $('bankChapter').value;
    const difficulty = $('bankDifficulty').value;
    const keyword = $('bankKeyword').value.trim().toLowerCase();
    const selectedSet = new Set(selectedItems.map(x => x.question_uuid));

    const filtered = bankQuestions.filter(q =>
        (!chapter || q.grades?.chapter === chapter)
        && (!difficulty || q.grades?.difficulty === difficulty)
        && [q.title, q.description, q.grades?.keywords]
            .join(' ')
            .toLowerCase()
            .includes(keyword)
    );

    $('bankStatus').textContent = `顯示 ${filtered.length} / 題庫共 ${bankQuestions.length} 題`;

    if (!filtered.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = bankQuestions.length ? '沒有符合篩選條件的題目' : '題庫尚無題目，請先前往「新增題目」建立。';
        container.append(p);
        return;
    }

    for (const q of filtered) {
        const isChecked = selectedSet.has(q.uuid);
        const label = document.createElement('label');
        label.className = 'bank-item' + (isChecked ? ' is-selected' : '');
        label.style.margin = '0';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isChecked;
        cb.onchange = () => toggleBankQuestion(q.uuid, cb.checked);

        const info = document.createElement('div');
        info.className = 'min-w-0 flex-1';

        const titleEl = document.createElement('div');
        titleEl.className = 'font-semibold text-slate-100';
        titleEl.textContent = q.title;

        const ruleCount = Array.isArray(q.grades?.rubrics) && q.grades.rubrics.length
            ? q.grades.rubrics.length
            : (Array.isArray(q.grades?.rules) ? q.grades.rules.length : 0);
        const testCount = Array.isArray(q.grades?.tests) ? q.grades.tests.length : 0;
        const hasRefAnswer = Boolean(typeof q.grades?.reference_answer === 'string' && q.grades.reference_answer.trim());
        const metaEl = document.createElement('div');
        metaEl.className = 'text-xs text-slate-400 mt-1';
        metaEl.textContent = [
            q.grades?.chapter || '未分類',
            q.grades?.difficulty || '未設定難度',
            `預設配分 ${Number(q.grades?.total) || 100} 分`,
            `規則 ${ruleCount} 項`,
            `測資 ${testCount} 筆`,
            ...(hasRefAnswer ? ['已附參考答案'] : []),
        ].join(' · ');

        info.append(titleEl, metaEl);
        label.append(cb, info);
        container.append(label);
    }
}

function renderSelectedList() {
    updateTotal();
    const container = $('selectedList');
    container.replaceChildren();

    if (!selectedItems.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = '尚未勾選任何題目，請從題庫面板勾選加入。';
        container.append(p);
        return;
    }

    selectedItems.forEach((item, index) => {
        item.grading_rules = Array.isArray(item.grading_rules) ? item.grading_rules : [];
        const q = getBankQuestion(item.question_uuid);
        const bankTests = Array.isArray(q?.grades?.tests) ? q.grades.tests : [];

        const card = document.createElement('div');
        card.className = 'selected-card';

        const head = document.createElement('div');
        head.className = 'selected-head';

        const titleWrap = document.createElement('div');
        const badge = document.createElement('span');
        badge.className = 'text-xs font-bold text-indigo-300 mr-2';
        badge.textContent = `第 ${index + 1} 題`;

        const titleText = document.createElement('strong');
        titleText.className = 'text-slate-100';
        titleText.textContent = q ? q.title : `（未知題目 ${item.question_uuid.slice(0, 8)}）`;
        titleWrap.append(badge, titleText);

        const controls = document.createElement('div');
        controls.className = 'selected-controls';

        const ptsLabel = document.createElement('span');
        ptsLabel.className = 'text-xs text-slate-400';
        ptsLabel.textContent = '該題總配分';

        const sumBadge = document.createElement('span');

        const ptsInput = document.createElement('input');
        ptsInput.type = 'number';
        ptsInput.min = '1';
        ptsInput.step = '1';
        ptsInput.className = 'points-input';
        ptsInput.value = String(item.points);
        ptsInput.oninput = () => {
            item.points = Number(ptsInput.value);
            updateTotal();
            refreshRuleSumBadge(sumBadge, item);
        };

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'secondary';
        upBtn.textContent = '↑';
        upBtn.title = '上移';
        upBtn.disabled = index === 0;
        upBtn.onclick = () => moveSelected(index, -1);

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'secondary';
        downBtn.textContent = '↓';
        downBtn.title = '下移';
        downBtn.disabled = index === selectedItems.length - 1;
        downBtn.onclick = () => moveSelected(index, 1);

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'danger';
        rmBtn.textContent = '移除';
        rmBtn.onclick = () => removeSelected(index);

        controls.append(ptsLabel, ptsInput, upBtn, downBtn, rmBtn);
        head.append(titleWrap, controls);
        card.append(head);

        if (q?.description) {
            const desc = document.createElement('p');
            desc.className = 'text-xs text-slate-400 line-clamp-2';
            const plainSummary = String(q.description)
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            desc.textContent = plainSummary;
            card.append(desc);
        }

        // Per-question hybrid AI / Auto-Test grading rules editor
        const rulesBox = document.createElement('div');
        rulesBox.className = 'q-rules-box';

        const rulesHead = document.createElement('div');
        rulesHead.className = 'q-rules-head';

        const rulesTitle = document.createElement('span');
        rulesTitle.className = 'q-rules-title';
        rulesTitle.textContent = '評分規則設定（AI 評斷 / 自動測資）';

        refreshRuleSumBadge(sumBadge, item);
        rulesHead.append(rulesTitle, sumBadge);
        rulesBox.append(rulesHead);

        const rulesList = document.createElement('div');
        rulesList.className = 'q-rules-list';

        item.grading_rules.forEach((ruleObj, rIdx) => {
            const ruleType = ruleObj.type === 'auto_test' ? 'auto_test' : 'ai';
            ruleObj.type = ruleType;

            const rCard = document.createElement('div');
            rCard.className = 'q-rule-card';

            const row = document.createElement('div');
            row.className = 'q-rule-row';

            const typeSelect = document.createElement('select');
            typeSelect.className = 'rule-type-select';
            typeSelect.setAttribute('aria-label', '規則類型');
            typeSelect.add(new Option('AI 評斷', 'ai'));
            typeSelect.add(new Option('自動測資', 'auto_test'));
            typeSelect.value = ruleType;
            typeSelect.onchange = () => {
                ruleObj.type = typeSelect.value;
                if (ruleObj.type === 'auto_test') {
                    ruleObj.stdin = ruleObj.stdin ?? '';
                    ruleObj.expected_output = ruleObj.expected_output ?? '';
                    if (!ruleObj.rule) ruleObj.rule = `自動測資 #${rIdx + 1}`;
                }
                renderSelectedList();
            };

            const textWrap = document.createElement('div');
            textWrap.className = 'rule-text-wrap';

            const textInput = document.createElement('textarea');
            textInput.rows = 1;
            textInput.className = 'rule-text-input';
            textInput.placeholder = ruleType === 'auto_test'
                ? `測資名稱（例如：基本測資 #${rIdx + 1}）`
                : `規則 ${rIdx + 1}：例如正確讀取輸入並處理邊界條件（點擊展開多行編輯）`;
            textInput.value = ruleObj.rule ?? '';

            const autoResizeRuleTextarea = () => {
                textInput.style.height = 'auto';
                const nextH = Math.min(240, Math.max(112, (textInput.scrollHeight || 0) + 4));
                textInput.style.height = `${nextH}px`;
            };

            textInput.addEventListener('focus', () => {
                textWrap.classList.add('is-focused');
                rCard.classList.add('is-editing-rule');
                autoResizeRuleTextarea();
            });
            textInput.addEventListener('blur', () => {
                textWrap.classList.remove('is-focused');
                rCard.classList.remove('is-editing-rule');
                textInput.style.height = '';
                textInput.scrollTop = 0;
            });
            textInput.oninput = () => {
                ruleObj.rule = textInput.value;
                if (textWrap.classList.contains('is-focused')) {
                    autoResizeRuleTextarea();
                }
            };
            textInput.onchange = () => {
                ruleObj.rule = textInput.value;
            };
            textWrap.append(textInput);

            const rPtsInput = document.createElement('input');
            rPtsInput.type = 'number';
            rPtsInput.min = '0';
            rPtsInput.step = '1';
            rPtsInput.className = 'rule-pts-input';
            rPtsInput.value = String(ruleObj.points ?? 0);
            rPtsInput.oninput = () => {
                ruleObj.points = Math.max(0, Number(rPtsInput.value) || 0);
                refreshRuleSumBadge(sumBadge, item);
            };
            const ptsWrap = window.ScoreStepper
                ? window.ScoreStepper.wrap(rPtsInput, { min: 0, unit: '分' })
                : (() => {
                    const wrap = document.createElement('div');
                    wrap.className = 'rule-pts-wrap';
                    const unit = document.createElement('span');
                    unit.className = 'text-xs text-slate-400';
                    unit.textContent = '分';
                    wrap.append(rPtsInput, unit);
                    return wrap;
                })();

            const isRuleVisible = ruleObj.visible_to_student !== false;
            ruleObj.visible_to_student = isRuleVisible;
            const visBtn = document.createElement('button');
            visBtn.type = 'button';
            visBtn.className = 'rule-vis-btn' + (isRuleVisible ? '' : ' is-hidden-rule');
            visBtn.setAttribute('aria-pressed', String(isRuleVisible));
            visBtn.textContent = isRuleVisible ? '公開' : '隱藏';
            visBtn.title = isRuleVisible
                ? '目前狀態：公開（學生可見此規則，點擊切換為隱藏）'
                : '目前狀態：隱藏（僅教師與 AI 評分使用，點擊切換為公開）';
            visBtn.onclick = () => {
                const nextVis = !(ruleObj.visible_to_student !== false);
                ruleObj.visible_to_student = nextVis;
                visBtn.textContent = nextVis ? '公開' : '隱藏';
                visBtn.setAttribute('aria-pressed', String(nextVis));
                visBtn.classList.toggle('is-hidden-rule', !nextVis);
                visBtn.title = nextVis
                    ? '目前狀態：公開（學生可見此規則，點擊切換為隱藏）'
                    : '目前狀態：隱藏（僅教師與 AI 評分使用，點擊切換為公開）';
            };

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'rule-del-btn';
            delBtn.textContent = '×';
            delBtn.title = '刪除此規則';
            delBtn.setAttribute('aria-label', '刪除此規則');
            delBtn.onclick = () => removeRuleFromItem(index, rIdx);

            row.append(typeSelect, textWrap, ptsWrap, visBtn, delBtn);
            rCard.append(row);

            // when auto_test is selected, render stdin / expected_output editor + optional bank test import
            if (ruleType === 'auto_test') {
                const ioGrid = document.createElement('div');
                ioGrid.className = 'q-autotest-io';

                if (bankTests.length) {
                    const importBar = document.createElement('div');
                    importBar.className = 'q-bank-test-bar';
                    const importLbl = document.createElement('span');
                    importLbl.className = 'text-xs text-slate-400';
                    importLbl.textContent = '帶入題庫測資：';
                    const importSel = document.createElement('select');
                    importSel.add(new Option('— 選擇題庫測資帶入 —', ''));
                    bankTests.forEach((t, ti) => {
                        const tag = t.hidden ? '隱藏' : '範例';
                        const preview = String(t.output || '').replace(/\s+/g, ' ').slice(0, 18);
                        importSel.add(new Option(`測資 #${ti + 1}（${tag} · 輸出: ${preview}）`, String(ti)));
                    });
                    importSel.onchange = () => {
                        if (importSel.value === '') return;
                        const picked = bankTests[Number(importSel.value)];
                        if (!picked) return;
                        ruleObj.stdin = String(picked.input ?? '');
                        ruleObj.expected_output = String(picked.output ?? '');
                        renderSelectedList();
                    };
                    importBar.append(importLbl, importSel);
                    ioGrid.append(importBar);
                }

                const inWrap = document.createElement('div');
                const inLbl = document.createElement('label');
                inLbl.textContent = '測試輸入（stdin）';
                const inTa = document.createElement('textarea');
                inTa.placeholder = '例如：3 5';
                inTa.value = ruleObj.stdin ?? '';
                inTa.oninput = () => { ruleObj.stdin = inTa.value; };
                inWrap.append(inLbl, inTa);

                const outWrap = document.createElement('div');
                const outLbl = document.createElement('label');
                outLbl.textContent = '預期輸出（expected_output）';
                const outTa = document.createElement('textarea');
                outTa.placeholder = '例如：8';
                outTa.value = ruleObj.expected_output ?? '';
                outTa.oninput = () => { ruleObj.expected_output = outTa.value; };
                outWrap.append(outLbl, outTa);

                ioGrid.append(inWrap, outWrap);
                rCard.append(ioGrid);
            }

            rulesList.append(rCard);
        });

        rulesBox.append(rulesList);

        const rulesFooter = document.createElement('div');
        rulesFooter.className = 'q-rules-footer';

        const addBtns = document.createElement('div');
        addBtns.className = 'flex flex-wrap gap-2';

        const addAiBtn = document.createElement('button');
        addAiBtn.type = 'button';
        addAiBtn.className = 'secondary q-add-rule-btn';
        addAiBtn.textContent = '＋ 新增 AI 評斷規則';
        addAiBtn.onclick = () => addRuleToItem(index, 'ai');

        const addAutoBtn = document.createElement('button');
        addAutoBtn.type = 'button';
        addAutoBtn.className = 'secondary q-add-rule-btn';
        addAutoBtn.textContent = '＋ 新增自動測資規則';
        addAutoBtn.onclick = () => addRuleToItem(index, 'auto_test');

        addBtns.append(addAiBtn, addAutoBtn);

        const tip = document.createElement('span');
        tip.className = 'text-xs text-slate-400';
        tip.textContent = '若全為自動測資，批改時將完全不呼叫 AI 模型';

        rulesFooter.append(addBtns, tip);
        rulesBox.append(rulesFooter);

        card.append(rulesBox);
        container.append(card);
    });
}

// ---------- Save / Publish Exam ----------

async function store(pub) {
    const range = window.ExamSchedule
        ? window.ExamSchedule.getIsoRange()
        : { startDate: null, endDate: null, startIso: '', endIso: '', isOrderValid: true };

    if (range.startDate && range.endDate && !range.isOrderValid) {
        window.ExamSchedule?.focusInvalid();
        $('msg').style.color = '#fca5a5';
        return $('msg').textContent = '結束時間必須晚於開始時間，請重新調整日期或時間後再送出';
    }
    $('msg').style.color = '';

    const capRaw = Number($('partialCapPercent').value);
    if (!Number.isFinite(capRaw) || capRaw < 0 || capRaw > 100) {
        return $('msg').textContent = '部分給分上限百分比必須介於 0 到 100 之間';
    }

    const visMin = Number($('visLevelMin')?.value ?? 0);
    const visMax = Math.max(visMin, Number($('visLevelMax')?.value ?? 4));
    const visDefault = Math.min(visMax, Math.max(visMin, Number($('visLevelDefault')?.value ?? 4)));
    const enabledDiffPairs = [];
    if ($('visPairBA')?.checked) enabledDiffPairs.push('B_vs_A');
    if ($('visPairBC')?.checked) enabledDiffPairs.push('B_vs_C');
    if ($('visPairAC')?.checked) enabledDiffPairs.push('A_vs_C');

    const payload = {
        uuid: examUuid || crypto.randomUUID(),
        title: $('title').value.trim(),
        desc: $('desc').value,
        start: range.startIso,
        end: range.endIso,
        mode: $('mode').value,
        threshold: Number($('threshold').value),
        status: pub ? 'published' : 'draft',
        ai_grading_config: {
            allow_partial_on_compile_error: $('allowPartialCompile').checked,
            allow_partial_on_test_fail: $('allowPartialTestFail').checked,
            partial_score_cap_percent: Math.round(capRaw),
            visibility_policy: {
                visibility_mode: 'after_exam',
                diff_permissions: {
                    after_exam: {
                        allow_std_code_A: $('visAllowA') ? Boolean($('visAllowA').checked) : true,
                        allow_user_code_B: true,
                        allow_ai_suggestion_C: $('visAllowC') ? Boolean($('visAllowC').checked) : true,
                        enabled_diff_pairs: enabledDiffPairs,
                        suggestion_level: {
                            default: visDefault,
                            min_allowed: visMin,
                            max_allowed: visMax,
                            user_switchable: $('visUserSwitchable') ? Boolean($('visUserSwitchable').checked) : true,
                        },
                    },
                },
            },
        },
        questions: selectedItems.map((item, idx) => ({
            question_uuid: item.question_uuid,
            order_index: idx,
            points: Number(item.points),
            grading_rules: (item.grading_rules || []).map(r => {
                const type = r.type === 'auto_test' ? 'auto_test' : 'ai';
                const base = {
                    type,
                    rule: String(r.rule ?? '').trim(),
                    points: Number(r.points) || 0,
                    visible_to_student: r.visible_to_student !== false,
                };
                if (type === 'auto_test') {
                    base.stdin = String(r.stdin ?? '');
                    base.expected_output = String(r.expected_output ?? '');
                }
                return base;
            }),
        })),
    };

    if (!payload.title) {
        return $('msg').textContent = '請輸入考試名稱';
    }
    if (payload.questions.some(q => !Number.isSafeInteger(q.points) || q.points <= 0)) {
        return $('msg').textContent = '每題配分必須為正整數';
    }

    for (let i = 0; i < payload.questions.length; i++) {
        const q = payload.questions[i];
        if (q.grading_rules.some(r => !Number.isFinite(r.points) || r.points < 0)) {
            return $('msg').textContent = `第 ${i + 1} 題的規則配分不可為負數`;
        }
    }

    if (pub) {
        if (!payload.start || !payload.end || Date.parse(payload.end) <= Date.parse(payload.start) || !payload.questions.length) {
            return $('msg').textContent = '發布考試前請確認開始／結束時間，並至少從題庫勾選一題';
        }
        for (let i = 0; i < payload.questions.length; i++) {
            const q = payload.questions[i];
            if (q.grading_rules.length > 0) {
                for (const r of q.grading_rules) {
                    if (r.type === 'ai' && !r.rule) {
                        return $('msg').textContent = `第 ${i + 1} 題有空白的 AI 評斷規則，請填寫內容或刪除`;
                    }
                    if (r.type === 'auto_test' && !String(r.expected_output || '').trim()) {
                        return $('msg').textContent = `第 ${i + 1} 題的自動測資規則必須填寫預期輸出`;
                    }
                    if (!Number.isSafeInteger(r.points)) {
                        return $('msg').textContent = `第 ${i + 1} 題的規則配分必須為整數`;
                    }
                }
                const sum = q.grading_rules.reduce((acc, r) => acc + r.points, 0);
                if (sum !== q.points) {
                    return $('msg').textContent = `第 ${i + 1} 題的評分規則總分（${sum} 分）必須等於該題配分（${q.points} 分）`;
                }
            }
        }
    }

    try {
        $('msg').textContent = '儲存中...';
        if (isEditingExisting && examUuid) {
            await Portal.request('/exams/' + encodeURIComponent(examUuid), 'PUT', payload);
        } else {
            await Portal.request('/exams', 'POST', payload);
        }
        location.href = '/teacher/exam/management';
    } catch (e) {
        $('msg').textContent = e.message;
    }
}

window.store = store;

for (const id of ['bankChapter', 'bankDifficulty', 'bankKeyword']) {
    $(id).oninput = renderBankList;
}
$('bankToggleTopBtn')?.addEventListener('click', () => toggleBankPanel('top'));
$('bankToggleBottomBtn')?.addEventListener('click', () => toggleBankPanel('bottom'));
$('bankQuickCollapseBtn')?.addEventListener('click', closeBankPanel);
applyBankPanelState();
for (const id of ['allowPartialCompile', 'allowPartialTestFail', 'partialCapPercent']) {
    $(id).addEventListener('input', updateCapHint);
    $(id).addEventListener('change', updateCapHint);
}

// load question bank first, then hydrate existing draft or published exam if ?uuid=... is present
(async () => {
    const user = await sessionReady;
    if (!user) return;
    try {
        const qRes = await Portal.request('/questions');
        bankQuestions = (qRes.data || []).map(q => ({
            ...q,
            grades: parseGrades(q.grades),
        }));

        for (const ch of new Set(bankQuestions.map(q => q.grades?.chapter).filter(Boolean))) {
            $('bankChapter').add(new Option(ch, ch));
        }

        if (examUuid) {
            const eRes = await Portal.request('/exams/' + encodeURIComponent(examUuid));
            const old = eRes.data;
            isEditingExisting = true;
            isEditingPublished = old.status === 'published';

            $('pageTitle').textContent = isEditingPublished ? '編輯考試（已發布）' : '編輯考試草稿';
            if (isEditingPublished) {
                if ($('saveDraftBtn')) $('saveDraftBtn').hidden = Number(old.attempt_count || 0) > 0;
                if ($('publishBtn')) $('publishBtn').textContent = '儲存考試變更';
                if (Number(old.attempt_count || 0) > 0) {
                    $('msg').textContent = `提醒：此考試已有 ${old.attempt_count} 筆學生作答紀錄，修改題目或配分時請留意影響。`;
                    $('msg').style.color = '#fcd34d';
                }
            }

            $('title').value = old.title ?? '';
            $('desc').value = old.desc ?? old.description ?? '';
            $('mode').value = old.mode ?? 'points';
            $('threshold').value = old.threshold ?? 10;

            if (window.ExamSchedule) {
                window.ExamSchedule.setRange(old.start, old.end);
            }

            const aiCfg = old.ai_grading_config || {};
            $('allowPartialCompile').checked = aiCfg.allow_partial_on_compile_error !== false;
            $('allowPartialTestFail').checked = aiCfg.allow_partial_on_test_fail !== false;
            $('partialCapPercent').value = aiCfg.partial_score_cap_percent ?? 50;

            const afterVis = aiCfg.visibility_policy?.diff_permissions?.after_exam || {};
            const visPairs = Array.isArray(afterVis.enabled_diff_pairs) ? afterVis.enabled_diff_pairs : ['B_vs_A', 'B_vs_C'];
            const visLvl = afterVis.suggestion_level || {};
            if ($('visAllowA')) $('visAllowA').checked = afterVis.allow_std_code_A !== false;
            if ($('visAllowC')) $('visAllowC').checked = afterVis.allow_ai_suggestion_C !== false;
            if ($('visPairBA')) $('visPairBA').checked = visPairs.includes('B_vs_A');
            if ($('visPairBC')) $('visPairBC').checked = visPairs.includes('B_vs_C');
            if ($('visPairAC')) $('visPairAC').checked = visPairs.includes('A_vs_C');
            if ($('visLevelDefault')) $('visLevelDefault').value = String(visLvl.default ?? 4);
            if ($('visLevelMin')) $('visLevelMin').value = String(visLvl.min_allowed ?? 0);
            if ($('visLevelMax')) $('visLevelMax').value = String(visLvl.max_allowed ?? 4);
            if ($('visUserSwitchable')) $('visUserSwitchable').checked = visLvl.user_switchable !== false;

            selectedItems = (old.questions || [])
                .slice()
                .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
                .map(q => ({
                    question_uuid: q.question_uuid || q.uuid,
                    points: Number(q.points) > 0 ? Number(q.points) : 100,
                    grading_rules: Array.isArray(q.grading_rules)
                        ? q.grading_rules.map(r => ({
                            type: r.type === 'auto_test' ? 'auto_test' : 'ai',
                            rule: String(r.rule ?? ''),
                            points: Number(r.points) || 0,
                            visible_to_student: r.visible_to_student !== false,
                            ...(r.type === 'auto_test'
                                ? {
                                    stdin: String(r.stdin ?? r.input ?? ''),
                                    expected_output: String(r.expected_output ?? r.output ?? ''),
                                }
                                : {}),
                        }))
                        : [],
                }));
        }

        updateCapHint();
        renderBankList();
        renderSelectedList();
    } catch (e) {
        $('msg').textContent = e.message;
    }
})();
