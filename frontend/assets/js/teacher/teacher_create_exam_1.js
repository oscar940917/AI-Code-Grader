// /teacher/exam/create - build/edit draft exams from question bank with per-question AI grading rules
if (ACG.user()?.role !== 'teacher') {
    location.replace('/login');
}

const $ = id => document.getElementById(id);

let examUuid = new URLSearchParams(location.search).get('uuid');
let bankQuestions = []; // full question bank from GET /api/v1/questions
// ordered list: [{ question_uuid, points, grading_rules: [{ rule, points }] }]
let selectedItems = [];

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

// extract default grading rules from a bank question's grades.rubrics or grades.rules (if any)
function extractInitialRulesFromBank(bankQ) {
    const grades = bankQ?.grades || {};
    if (Array.isArray(grades.rubrics) && grades.rubrics.length) {
        return grades.rubrics.map(r => ({
            rule: String(r?.name ?? r?.rule ?? '').trim(),
            points: Math.max(0, Number(r?.score ?? r?.points) || 0),
        }));
    }
    if (Array.isArray(grades.rules) && grades.rules.length) {
        const parsed = [];
        for (const ruleText of grades.rules) {
            const m = String(ruleText).match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
            if (m) {
                parsed.push({ rule: m[1].trim(), points: Number(m[2]) });
            } else if (String(ruleText).trim()) {
                parsed.push({ rule: String(ruleText).trim(), points: 0 });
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

// update a single question card's rule-sum badge without re-rendering inputs (keeps focus smooth)
function refreshRuleSumBadge(badgeEl, item) {
    const rules = item.grading_rules || [];
    const targetPts = Number(item.points) || 0;
    if (!rules.length) {
        badgeEl.className = 'q-rules-sum';
        badgeEl.textContent = `未設定自訂規則（0 / ${targetPts} 分，將沿用預設規準）`;
        return;
    }
    const sum = rules.reduce((acc, r) => acc + (Number(r.points) || 0), 0);
    if (sum === targetPts) {
        badgeEl.className = 'q-rules-sum is-match';
        badgeEl.textContent = `已配置規則總分：${sum} / ${targetPts} 分（一致）`;
    } else {
        const diff = targetPts - sum;
        const diffLabel = diff > 0 ? `尚餘 ${diff} 分` : `超額 ${Math.abs(diff)} 分`;
        badgeEl.className = 'q-rules-sum is-mismatch';
        badgeEl.textContent = `已配置規則總分：${sum} / ${targetPts} 分（${diffLabel}）`;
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

function addRuleToItem(itemIndex) {
    const item = selectedItems[itemIndex];
    if (!item) return;
    item.grading_rules = item.grading_rules || [];
    const used = item.grading_rules.reduce((sum, r) => sum + (Number(r.points) || 0), 0);
    const remaining = Math.max(0, (Number(item.points) || 0) - used);
    item.grading_rules.push({ rule: '', points: remaining });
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
        const metaEl = document.createElement('div');
        metaEl.className = 'text-xs text-slate-400 mt-1';
        metaEl.textContent = [
            q.grades?.chapter || '未分類',
            q.grades?.difficulty || '未設定難度',
            `預設配分 ${Number(q.grades?.total) || 100} 分`,
            `題庫規準 ${ruleCount} 項`,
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
        p.textContent = '尚未勾選任何題目，請從左側題庫勾選加入。';
        container.append(p);
        return;
    }

    selectedItems.forEach((item, index) => {
        item.grading_rules = Array.isArray(item.grading_rules) ? item.grading_rules : [];
        const q = getBankQuestion(item.question_uuid);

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
            desc.textContent = q.description;
            card.append(desc);
        }

        // Per-question AI grading rules editor
        const rulesBox = document.createElement('div');
        rulesBox.className = 'q-rules-box';

        const rulesHead = document.createElement('div');
        rulesHead.className = 'q-rules-head';

        const rulesTitle = document.createElement('span');
        rulesTitle.className = 'q-rules-title';
        rulesTitle.textContent = 'AI 評分規則設定';

        refreshRuleSumBadge(sumBadge, item);
        rulesHead.append(rulesTitle, sumBadge);
        rulesBox.append(rulesHead);

        const rulesList = document.createElement('div');
        rulesList.className = 'q-rules-list';

        item.grading_rules.forEach((ruleObj, rIdx) => {
            const row = document.createElement('div');
            row.className = 'q-rule-row';

            const textInput = document.createElement('input');
            textInput.type = 'text';
            textInput.className = 'rule-text-input';
            textInput.placeholder = `規則 ${rIdx + 1}：例如正確讀取輸入並處理邊界條件`;
            textInput.value = ruleObj.rule ?? '';
            textInput.oninput = () => {
                ruleObj.rule = textInput.value;
            };

            const ptsWrap = document.createElement('div');
            ptsWrap.className = 'rule-pts-wrap';

            const rPtsInput = document.createElement('input');
            rPtsInput.type = 'number';
            rPtsInput.min = '0';
            rPtsInput.step = '1';
            rPtsInput.className = 'rule-pts-input';
            rPtsInput.value = String(ruleObj.points ?? 0);
            rPtsInput.oninput = () => {
                ruleObj.points = Number(rPtsInput.value);
                refreshRuleSumBadge(sumBadge, item);
            };

            const unit = document.createElement('span');
            unit.className = 'text-xs text-slate-400';
            unit.textContent = '分';
            ptsWrap.append(rPtsInput, unit);

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'danger';
            delBtn.textContent = '刪除';
            delBtn.onclick = () => removeRuleFromItem(index, rIdx);

            row.append(textInput, ptsWrap, delBtn);
            rulesList.append(row);
        });

        rulesBox.append(rulesList);

        const rulesFooter = document.createElement('div');
        rulesFooter.className = 'q-rules-footer';

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'secondary q-add-rule-btn';
        addBtn.textContent = '＋ 新增評分規則';
        addBtn.onclick = () => addRuleToItem(index);

        const tip = document.createElement('span');
        tip.className = 'text-xs text-slate-400';
        tip.textContent = 'AI 將依此逐條評分並輸出各項理由';

        rulesFooter.append(addBtn, tip);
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

    // block both draft and publish when end <= start so zero/negative duration exams can never be saved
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
        },
        questions: selectedItems.map((item, idx) => ({
            question_uuid: item.question_uuid,
            order_index: idx,
            points: Number(item.points),
            grading_rules: (item.grading_rules || []).map(r => ({
                rule: String(r.rule ?? '').trim(),
                points: Number(r.points) || 0,
            })),
        })),
    };

    if (!payload.title) {
        return $('msg').textContent = '請輸入考試名稱';
    }
    if (payload.questions.some(q => !Number.isSafeInteger(q.points) || q.points <= 0)) {
        return $('msg').textContent = '每題配分必須為正整數';
    }

    // check negative rule points on both draft and publish
    for (let i = 0; i < payload.questions.length; i++) {
        const q = payload.questions[i];
        if (q.grading_rules.some(r => !Number.isFinite(r.points) || r.points < 0)) {
            return $('msg').textContent = `第 ${i + 1} 題的規則配分不可為負數`;
        }
    }

    // strict checks only when publishing (draft stays flexible so teachers can save partial work)
    if (pub) {
        if (!payload.start || !payload.end || Date.parse(payload.end) <= Date.parse(payload.start) || !payload.questions.length) {
            return $('msg').textContent = '發布考試前請確認開始／結束時間，並至少從題庫勾選一題';
        }
        for (let i = 0; i < payload.questions.length; i++) {
            const q = payload.questions[i];
            if (q.grading_rules.length > 0) {
                if (q.grading_rules.some(r => !r.rule)) {
                    return $('msg').textContent = `第 ${i + 1} 題有空白的 AI 評分規則，請填寫內容或刪除該條規則`;
                }
                if (q.grading_rules.some(r => !Number.isSafeInteger(r.points))) {
                    return $('msg').textContent = `第 ${i + 1} 題的規則配分必須為整數`;
                }
                const sum = q.grading_rules.reduce((acc, r) => acc + r.points, 0);
                if (sum !== q.points) {
                    return $('msg').textContent = `第 ${i + 1} 題的 AI 評分規則總分（${sum} 分）必須等於該題配分（${q.points} 分）`;
                }
            }
        }
    }

    try {
        $('msg').textContent = '儲存中...';
        await Portal.request('/exams', 'POST', payload);
        location.href = '/teacher/exam/management';
    } catch (e) {
        $('msg').textContent = e.message;
    }
}

window.store = store;

for (const id of ['bankChapter', 'bankDifficulty', 'bankKeyword']) {
    $(id).oninput = renderBankList;
}
for (const id of ['allowPartialCompile', 'allowPartialTestFail', 'partialCapPercent']) {
    $(id).addEventListener('input', updateCapHint);
    $(id).addEventListener('change', updateCapHint);
}

// load question bank first, then hydrate existing draft exam if ?uuid=... is present
(async () => {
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
            $('pageTitle').textContent = '編輯考試';
            const eRes = await Portal.request('/exams/' + encodeURIComponent(examUuid));
            const old = eRes.data;

            // published exams are reviewed in the dedicated /teacher/ai/review page
            if (old.status === 'published') {
                return location.replace('/teacher/ai/review?exam=' + encodeURIComponent(examUuid));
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

            selectedItems = (old.questions || [])
                .slice()
                .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
                .map(q => ({
                    question_uuid: q.question_uuid || q.uuid,
                    points: Number(q.points) > 0 ? Number(q.points) : 100,
                    grading_rules: Array.isArray(q.grading_rules)
                        ? q.grading_rules.map(r => ({
                            rule: String(r.rule ?? ''),
                            points: Number(r.points) || 0,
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
