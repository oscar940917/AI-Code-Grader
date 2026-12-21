// /teacher/questions/edit - Edit existing bank questions (title, description, sample/hidden tests, rubrics)
const sessionReady = ['teacher', 'admin'].includes(ACG.user()?.role)
    ? Promise.resolve(ACG.user())
    : ACG.ensureSession(['teacher', 'admin']);

const $ = id => document.getElementById(id);

let allQuestions = [];
let selectedUuid = new URLSearchParams(location.search).get('uuid') || '';
let editTests = []; // [{ input, output, hidden }]
let editRubrics = []; // [{ name, score, visible_to_student }]
let loadedFallbackTotal = 0;
let descDesigner = null;
let cleanSnapshot = '';
const BASE_DOC_TITLE = document.title;

function computeFormSnapshot() {
    return JSON.stringify({
        title: $('title')?.value ?? '',
        description: descDesigner ? descDesigner.getValue() : ($('desc')?.value ?? ''),
        is_public: $('isPublicToggle') ? Boolean($('isPublicToggle').checked) : true,
        chapter: $('chapter')?.value ?? '',
        difficulty: $('difficulty')?.value ?? '',
        keywords: $('keywords')?.value ?? '',
        sampleInput: $('sampleInput')?.value ?? '',
        sampleOutput: $('sampleOutput')?.value ?? '',
        referenceAnswer: $('referenceAnswer')?.value ?? '',
        tests: editTests.map(t => ({
            input: String(t?.input ?? ''),
            output: String(t?.output ?? ''),
            hidden: Boolean(t?.hidden),
        })),
        rubrics: editRubrics.map(r => ({
            name: String(r?.name ?? ''),
            score: Math.max(0, Number(r?.score) || 0),
            visible_to_student: r?.visible_to_student !== false,
        })),
    });
}

function isFormDirty() {
    return Boolean(selectedUuid) && cleanSnapshot !== '' && computeFormSnapshot() !== cleanSnapshot;
}

function syncDirtyState() {
    const dirty = isFormDirty();
    document.title = dirty ? `● ${BASE_DOC_TITLE}` : BASE_DOC_TITLE;
}

function markFormClean() {
    cleanSnapshot = selectedUuid ? computeFormSnapshot() : '';
    syncDirtyState();
}

function parseGrades(raw) {
    if (!raw) return {};
    if (typeof raw === 'string') {
        try { return JSON.parse(raw); } catch { return {}; }
    }
    return raw;
}

function extractRubrics(grades) {
    if (Array.isArray(grades?.rubrics) && grades.rubrics.length) {
        return grades.rubrics.map(r => ({
            name: String(r?.name ?? ''),
            score: Math.max(0, Number(r?.score) || 0),
            visible_to_student: r?.visible_to_student !== false,
        }));
    }
    if (Array.isArray(grades?.rules) && grades.rules.length) {
        return grades.rules.map(txt => {
            const m = String(txt).match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
            return m
                ? { name: m[1].trim(), score: Number(m[2]), visible_to_student: true }
                : { name: String(txt).trim(), score: 0, visible_to_student: true };
        });
    }
    return [];
}

function setStatus(msg, isError = false) {
    const el = $('statusMsg');
    el.textContent = msg || '';
    el.style.color = isError ? '#fca5a5' : '#6ee7b7';
}

const MAX_REF_ANSWER_LENGTH = 50000;

function setRefAnswerStatus(msg, isError = false) {
    const el = $('refAnswerStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isError ? '#fca5a5' : '#6ee7b7';
}

function updateRefAnswerMeta() {
    const ta = $('referenceAnswer');
    const badge = $('refAnswerMetaBadge');
    if (!ta || !badge) return;
    const raw = ta.value || '';
    if (!raw.trim()) {
        badge.textContent = '未設定';
        badge.classList.remove('has-code');
        return;
    }
    const lineCount = raw.replace(/\r\n?/g, '\n').split('\n').length;
    badge.textContent = `已設定 · ${lineCount} 行 · ${raw.length} 字元`;
    badge.classList.add('has-code');
}

async function loadRefAnswerFromFile(file) {
    if (!file) return;
    try {
        const rawText = await file.text();
        const normalized = rawText.replace(/\r\n?/g, '\n');
        if (normalized.length > MAX_REF_ANSWER_LENGTH) {
            setRefAnswerStatus(`檔案內容超過上限（${MAX_REF_ANSWER_LENGTH} 字元），請精簡後再上傳。`, true);
            return;
        }
        if (!normalized.trim()) {
            setRefAnswerStatus(`檔案「${file.name}」內容為空白，未套用變更。`, true);
            return;
        }
        $('referenceAnswer').value = normalized;
        updateRefAnswerMeta();
        syncDirtyState();
        const lineCount = normalized.split('\n').length;
        setRefAnswerStatus(`已載入參考答案檔案：${file.name}（${lineCount} 行，${normalized.length} 字元）`);
    } catch (err) {
        setRefAnswerStatus(`讀取程式碼檔案失敗：${err.message}`, true);
    }
}

function updateRubricTotal() {
    const total = editRubrics.reduce((sum, r) => sum + Math.max(0, Number(r.score) || 0), 0);
    $('rubricTotalBadge').textContent = `預設總分：${total} 分`;
}

function renderTests() {
    const list = $('testsList');
    list.replaceChildren();

    if (!editTests.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = '目前尚無測資，點擊右上「＋ 新增測資」即可建立範例或隱藏測資。';
        list.append(p);
        return;
    }

    editTests.forEach((tc, idx) => {
        const card = document.createElement('div');
        card.className = 'test-card';

        const head = document.createElement('div');
        head.className = 'test-card-head';

        const title = document.createElement('strong');
        title.className = 'text-sm text-indigo-300';
        title.textContent = `測資 #${idx + 1}`;

        const right = document.createElement('div');
        right.className = 'flex items-center gap-3';

        const hiddenLabel = document.createElement('label');
        hiddenLabel.className = 'hidden-toggle';
        const hiddenCb = document.createElement('input');
        hiddenCb.type = 'checkbox';
        hiddenCb.checked = Boolean(tc.hidden);
        hiddenCb.onchange = () => { tc.hidden = hiddenCb.checked; syncDirtyState(); };
        const hiddenTxt = document.createElement('span');
        hiddenTxt.textContent = '設為隱藏測資';
        hiddenLabel.append(hiddenCb, hiddenTxt);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'danger';
        delBtn.textContent = '刪除';
        delBtn.onclick = () => {
            editTests.splice(idx, 1);
            renderTests();
            syncDirtyState();
        };

        right.append(hiddenLabel, delBtn);
        head.append(title, right);

        const grid = document.createElement('div');
        grid.className = 'io-grid';

        const inWrap = document.createElement('div');
        const inLbl = document.createElement('label');
        inLbl.style.marginTop = '0';
        inLbl.textContent = '測試輸入（stdin）';
        const inTa = document.createElement('textarea');
        inTa.rows = 3;
        inTa.className = 'mono-input';
        inTa.placeholder = '例如：3 5';
        inTa.value = tc.input ?? '';
        inTa.oninput = () => { tc.input = inTa.value; syncDirtyState(); };
        inWrap.append(inLbl, inTa);

        const outWrap = document.createElement('div');
        const outLbl = document.createElement('label');
        outLbl.style.marginTop = '0';
        outLbl.textContent = '預期輸出（expected output）';
        const outTa = document.createElement('textarea');
        outTa.rows = 3;
        outTa.className = 'mono-input';
        outTa.placeholder = '例如：8';
        outTa.value = tc.output ?? '';
        outTa.oninput = () => { tc.output = outTa.value; syncDirtyState(); };
        outWrap.append(outLbl, outTa);

        grid.append(inWrap, outWrap);
        card.append(head, grid);
        list.append(card);
    });
}

function renderRubrics() {
    updateRubricTotal();
    const list = $('rubricsList');
    list.replaceChildren();

    if (!editRubrics.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = '尚未設定預設評分規則，點擊右上「＋ 新增規則」加入。';
        list.append(p);
        return;
    }

    editRubrics.forEach((r, idx) => {
        const row = document.createElement('div');
        row.className = 'rubric-row';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'rubric-name';
        nameInput.placeholder = `規則 ${idx + 1}：例如正確處理輸入與輸出格式`;
        nameInput.value = r.name ?? '';
        nameInput.oninput = () => { r.name = nameInput.value; syncDirtyState(); };

        const scoreInput = document.createElement('input');
        scoreInput.type = 'number';
        scoreInput.min = '0';
        scoreInput.step = '1';
        scoreInput.className = 'rubric-score-input';
        scoreInput.value = String(r.score ?? 0);
        scoreInput.oninput = () => {
            r.score = Math.max(0, Number(scoreInput.value) || 0);
            updateRubricTotal();
            syncDirtyState();
        };
        const scoreWrap = window.ScoreStepper
            ? window.ScoreStepper.wrap(scoreInput, { min: 0, unit: '分' })
            : (() => {
                const wrap = document.createElement('div');
                wrap.className = 'rubric-score-wrap';
                const unit = document.createElement('span');
                unit.className = 'text-xs text-slate-400';
                unit.textContent = '分';
                wrap.append(scoreInput, unit);
                return wrap;
            })();

        const isVisible = r.visible_to_student !== false;
        r.visible_to_student = isVisible;
        const visBtn = document.createElement('button');
        visBtn.type = 'button';
        visBtn.className = 'rubric-vis-btn' + (isVisible ? '' : ' is-hidden-rule');
        visBtn.setAttribute('aria-pressed', String(isVisible));
        visBtn.textContent = isVisible ? '公開' : '隱藏';
        visBtn.title = isVisible
            ? '目前狀態：公開（學生於題目頁與成績報表可見此評分規則，點擊切換為隱藏）'
            : '目前狀態：隱藏（僅教師與 AI 評分使用，點擊切換為公開）';
        visBtn.onclick = () => {
            const nextVis = !(r.visible_to_student !== false);
            r.visible_to_student = nextVis;
            visBtn.textContent = nextVis ? '公開' : '隱藏';
            visBtn.setAttribute('aria-pressed', String(nextVis));
            visBtn.classList.toggle('is-hidden-rule', !nextVis);
            visBtn.title = nextVis
                ? '目前狀態：公開（學生於題目頁與成績報表可見此評分規則，點擊切換為隱藏）'
                : '目前狀態：隱藏（僅教師與 AI 評分使用，點擊切換為公開）';
            visBtn.dispatchEvent(new Event('change', { bubbles: true }));
            syncDirtyState();
        };

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'danger';
        delBtn.textContent = '刪除';
        delBtn.onclick = () => {
            editRubrics.splice(idx, 1);
            renderRubrics();
            syncDirtyState();
        };

        row.append(nameInput, scoreWrap, visBtn, delBtn);
        list.append(row);
    });
}

function populateChapterFilter() {
    const select = $('chapterFilter');
    if (!select) return;
    const prev = select.value;
    const chapters = [...new Set(
        allQuestions
            .map(q => String(q.grades?.chapter ?? '').trim())
            .filter(Boolean)
    )];
    select.replaceChildren(new Option('全部章節', ''));
    for (const ch of chapters) {
        select.add(new Option(ch, ch));
    }
    if (prev && chapters.includes(prev)) {
        select.value = prev;
    }
}

function renderQuestionDropdown() {
    const keyword = $('questionFilter').value.trim().toLowerCase();
    const chapter = $('chapterFilter')?.value || '';
    const difficulty = $('difficultyFilter')?.value || '';

    const filtered = allQuestions.filter(q => {
        const g = q.grades || {};
        if (chapter && String(g.chapter ?? '').trim() !== chapter) return false;
        if (difficulty && String(g.difficulty ?? '').trim() !== difficulty) return false;
        if (!keyword) return true;
        return [q.title, g.chapter, g.difficulty, g.keywords]
            .join(' ')
            .toLowerCase()
            .includes(keyword);
    });

    const select = $('questionSelect');
    select.replaceChildren();
    select.add(new Option(filtered.length ? '— 請選擇題目 —' : '沒有符合的題目', ''));
    for (const q of filtered) {
        const ch = q.grades?.chapter ? `[${q.grades.chapter}] ` : '';
        const diff = q.grades?.difficulty ? ` (${q.grades.difficulty})` : '';
        select.add(new Option(`${ch}${q.title}${diff}`, q.uuid));
    }
    if (selectedUuid && filtered.some(q => q.uuid === selectedUuid)) {
        select.value = selectedUuid;
    }
    $('listStatus').textContent = `顯示 ${filtered.length} / 題庫共 ${allQuestions.length} 題`;
}

async function loadQuestionDetail(uuid) {
    if (!uuid) {
        selectedUuid = '';
        $('editForm').classList.add('hidden');
        markFormClean();
        return;
    }
    selectedUuid = uuid;
    const url = new URL(location.href);
    url.searchParams.set('uuid', uuid);
    history.replaceState(null, '', url.pathname + url.search);

    setStatus('載入題目詳情中...');
    try {
        const res = await Portal.request('/questions/' + encodeURIComponent(uuid));
        const q = res.data;
        const g = parseGrades(q.grades);

        $('title').value = q.title ?? '';
        if (descDesigner) {
            descDesigner.setValue(q.description ?? '');
        } else {
            $('desc').value = q.description ?? '';
        }
        if ($('isPublicToggle')) {
            $('isPublicToggle').checked = q.is_public !== false;
        }
        $('chapter').value = g.chapter ?? '';
        $('difficulty').value = g.difficulty ?? '';
        $('keywords').value = g.keywords ?? '';
        $('sampleInput').value = g.input ?? '';
        $('sampleOutput').value = g.output ?? '';
        if ($('referenceAnswer')) {
            $('referenceAnswer').value = typeof g.reference_answer === 'string' ? g.reference_answer : '';
            updateRefAnswerMeta();
            setRefAnswerStatus('');
        }

        editTests = Array.isArray(g.tests)
            ? g.tests.map(t => ({
                input: String(t?.input ?? ''),
                output: String(t?.output ?? ''),
                hidden: Boolean(t?.hidden),
            }))
            : [];
        editRubrics = extractRubrics(g);
        loadedFallbackTotal = editRubrics.length ? 0 : Math.max(0, Math.round(Number(g.total) || 0));

        renderTests();
        renderRubrics();
        $('previewQuestionLink').href = '/questions?uuid=' + encodeURIComponent(uuid);
        $('editForm').classList.remove('hidden');
        setStatus('');
        markFormClean();
    } catch (err) {
        setStatus(`載入題目失敗：${err.message}`, true);
    }
}

$('questionFilter').addEventListener('input', renderQuestionDropdown);
$('chapterFilter').addEventListener('change', renderQuestionDropdown);
$('difficultyFilter').addEventListener('change', renderQuestionDropdown);
$('questionSelect').addEventListener('change', () => {
    const nextUuid = $('questionSelect').value;
    if (nextUuid === selectedUuid) return;
    if (isFormDirty()) {
        const ok = window.confirm('您有尚未儲存的題目變更，切換題目將放棄這些修改，確定要切換嗎？');
        if (!ok) {
            $('questionSelect').value = selectedUuid;
            return;
        }
    }
    loadQuestionDetail(nextUuid);
});
$('addTestBtn').addEventListener('click', () => {
    editTests.push({ input: '', output: '', hidden: false });
    renderTests();
    syncDirtyState();
});
$('addRubricBtn').addEventListener('click', () => {
    editRubrics.push({ name: '', score: 0, visible_to_student: true });
    renderRubrics();
    syncDirtyState();
});

$('deleteQuestionBtn')?.addEventListener('click', async () => {
    if (!selectedUuid) return;
    const titleText = $('title')?.value?.trim() || selectedUuid;
    if (!window.confirm(`確定要刪除題目「${titleText}」嗎？此操作無法復原。`)) {
        return;
    }

    const delBtn = $('deleteQuestionBtn');
    delBtn.disabled = true;
    setStatus('正在刪除題目...');
    try {
        try {
            await Portal.request('/questions/' + encodeURIComponent(selectedUuid), 'DELETE');
        } catch (err) {
            if (err?.status === 409 && err?.payload?.requires_force) {
                const forceOk = window.confirm(`${err.message}\n\n是否仍要強制刪除題目並清除相關作答與成績紀錄？`);
                if (!forceOk) {
                    setStatus('已取消刪除題目');
                    return;
                }
                await Portal.request('/questions/' + encodeURIComponent(selectedUuid) + '?force=true', 'DELETE');
            } else {
                throw err;
            }
        }
        cleanSnapshot = '';
        syncDirtyState();
        location.href = '/teacher/questions';
    } catch (err) {
        setStatus(`刪除失敗：${err.message}`, true);
    } finally {
        delBtn.disabled = false;
    }
});

function setJsonIoStatus(msg, isError = false) {
    const el = $('jsonIoStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isError ? '#fca5a5' : '#6ee7b7';
}

function setDifficultyValue(val) {
    const select = $('difficulty');
    const clean = String(val ?? '').trim();
    if (clean && !Array.from(select.options).some(opt => opt.value === clean)) {
        select.add(new Option(clean, clean));
    }
    select.value = clean;
}

function handleDownloadJson() {
    if (!selectedUuid) return;
    const title = $('title').value.trim();
    if (!title) {
        setJsonIoStatus('題目標題不可為空，請先填入標題再下載 JSON。', true);
        return setStatus('題目標題不可為空，請先填入標題再下載 JSON。', true);
    }
    const currentData = {
        title,
        description: descDesigner ? descDesigner.getValue() : $('desc').value,
        is_public: $('isPublicToggle') ? Boolean($('isPublicToggle').checked) : true,
        grades: {
            total: editRubrics.length ? undefined : loadedFallbackTotal,
            chapter: $('chapter').value.trim(),
            difficulty: $('difficulty').value,
            keywords: $('keywords').value.trim(),
            input: $('sampleInput').value,
            output: $('sampleOutput').value,
            reference_answer: $('referenceAnswer')?.value ?? '',
            rubrics: editRubrics,
            tests: editTests,
        },
    };
    try {
        const { filename } = QuestionJson.download(currentData);
        const msg = `已下載題目 JSON：${filename}`;
        setJsonIoStatus(msg);
        setStatus(msg);
    } catch (err) {
        const msg = `下載 JSON 失敗：${err.message}`;
        setJsonIoStatus(msg, true);
        setStatus(msg, true);
    }
}

$('downloadJsonBtn')?.addEventListener('click', handleDownloadJson);
$('downloadJsonTopBtn')?.addEventListener('click', handleDownloadJson);

$('uploadJsonInput')?.addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    try {
        const rawText = await file.text();
        const result = QuestionJson.parseAndValidateImport(rawText);
        if (!result.ok) {
            setJsonIoStatus(`上傳失敗：${result.error}`, true);
            setStatus(`上傳 JSON 失敗：${result.error}`, true);
            return;
        }

        const data = result.data;
        const g = data.grades || {};

        $('title').value = data.title ?? '';
        if (descDesigner) {
            descDesigner.setValue(data.description ?? '');
        } else {
            $('desc').value = data.description ?? '';
        }
        if ($('isPublicToggle')) {
            $('isPublicToggle').checked = data.is_public !== false;
        }
        $('chapter').value = g.chapter ?? '';
        setDifficultyValue(g.difficulty ?? '');
        $('keywords').value = g.keywords ?? '';
        $('sampleInput').value = g.input ?? '';
        $('sampleOutput').value = g.output ?? '';
        if ($('referenceAnswer')) {
            $('referenceAnswer').value = typeof g.reference_answer === 'string' ? g.reference_answer : '';
            updateRefAnswerMeta();
            setRefAnswerStatus('');
        }

        editTests = Array.isArray(g.tests)
            ? g.tests.map(t => ({
                input: String(t?.input ?? ''),
                output: String(t?.output ?? ''),
                hidden: Boolean(t?.hidden),
            }))
            : [];
        editRubrics = QuestionJson.extractRubrics(g);
        loadedFallbackTotal = editRubrics.length ? 0 : Math.max(0, Math.round(Number(g.total) || 0));

        renderTests();
        renderRubrics();
        syncDirtyState();

        const msg = `已載入 JSON（${file.name}），請確認內容後點擊「儲存題目更新」。`;
        setJsonIoStatus(msg);
        setStatus(msg);
    } catch (err) {
        const msg = `讀取 JSON 檔案失敗：${err.message}`;
        setJsonIoStatus(msg, true);
        setStatus(msg, true);
    } finally {
        input.value = '';
    }
});

$('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedUuid) return;

    const title = $('title').value.trim();
    const description = descDesigner ? descDesigner.getValue() : $('desc').value;
    if (!title) {
        return setStatus('題目標題不可為空', true);
    }
    if (!description.trim()) {
        return setStatus('題目敘述不可為空，請於視覺化設計器或 Raw HTML 中填入內容', true);
    }

    // auto-filter completely blank test rows & blank rubrics before sending PUT
    const cleanedTests = editTests
        .map(t => ({
            input: String(t.input ?? ''),
            output: String(t.output ?? ''),
            hidden: Boolean(t.hidden),
        }))
        .filter(t => t.input.trim() !== '' || t.output.trim() !== '');

    const cleanedRubrics = editRubrics
        .map(r => ({
            name: String(r.name ?? '').trim(),
            score: Math.max(0, Math.round(Number(r.score) || 0)),
            visible_to_student: r.visible_to_student !== false,
        }))
        .filter(r => r.name !== '');

    const total = cleanedRubrics.reduce((sum, r) => sum + r.score, 0);
    const rules = cleanedRubrics.map(r => `${r.name}：${r.score} 分`);

    const rawRefAnswer = ($('referenceAnswer')?.value ?? '').replace(/\r\n?/g, '\n');
    if (rawRefAnswer.length > MAX_REF_ANSWER_LENGTH) {
        return setStatus(`參考答案程式碼超過長度上限（最多 ${MAX_REF_ANSWER_LENGTH} 字元）`, true);
    }
    const reference_answer = rawRefAnswer.trim() ? rawRefAnswer : '';

    const payload = {
        title,
        description,
        is_public: $('isPublicToggle') ? Boolean($('isPublicToggle').checked) : true,
        grades: {
            total,
            rules,
            rubrics: cleanedRubrics,
            input: $('sampleInput').value,
            output: $('sampleOutput').value,
            reference_answer,
            tests: cleanedTests,
            chapter: $('chapter').value.trim(),
            difficulty: $('difficulty').value,
            keywords: $('keywords').value.trim(),
        },
    };

    $('saveBtn').disabled = true;
    setStatus('正在更新題目...');
    try {
        const res = await Portal.request('/questions/' + encodeURIComponent(selectedUuid), 'PUT', payload);
        const updated = { ...res.data, grades: parseGrades(res.data.grades) };
        const idx = allQuestions.findIndex(item => item.uuid === selectedUuid);
        if (idx >= 0) allQuestions[idx] = updated;

        // refresh form state with filtered tests/rubrics so UI matches saved DB state
        editTests = cleanedTests;
        editRubrics = cleanedRubrics;
        renderTests();
        renderRubrics();
        populateChapterFilter();
        renderQuestionDropdown();
        markFormClean();
        setStatus(`題目「${updated.title}」已成功更新（已同步 ${cleanedTests.length} 筆有效測資與 ${cleanedRubrics.length} 條規則）。`);
        setJsonIoStatus('');
    } catch (err) {
        setStatus(`更新失敗：${err.message}`, true);
    } finally {
        $('saveBtn').disabled = false;
    }
});

// Mount shared WYSIWYG / No-Code Visual Designer before loading question detail
if (window.QuestionDesigner && $('descDesignerMount') && $('desc')) {
    descDesigner = window.QuestionDesigner.create({
        mountEl: $('descDesignerMount'),
        textareaEl: $('desc'),
        getTests: () => editTests,
        getTitle: () => $('title')?.value || '',
        onChange: () => syncDirtyState(),
    });
}

for (const fieldId of ['title', 'desc', 'isPublicToggle', 'chapter', 'difficulty', 'keywords', 'sampleInput', 'sampleOutput', 'referenceAnswer']) {
    const el = $(fieldId);
    if (!el) continue;
    el.addEventListener('input', syncDirtyState);
    el.addEventListener('change', syncDirtyState);
}

// Reference answer code editor helpers: file upload, drag-and-drop, clear & Tab indentation
$('referenceAnswer')?.addEventListener('input', () => {
    updateRefAnswerMeta();
    setRefAnswerStatus('');
});
$('referenceAnswer')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const ta = e.target;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const indent = '    ';
    ta.value = ta.value.slice(0, start) + indent + ta.value.slice(end);
    ta.selectionStart = ta.selectionEnd = start + indent.length;
    updateRefAnswerMeta();
    syncDirtyState();
});
$('refAnswerFileInput')?.addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    try {
        await loadRefAnswerFromFile(file);
    } finally {
        input.value = '';
    }
});
$('clearRefAnswerBtn')?.addEventListener('click', () => {
    const ta = $('referenceAnswer');
    if (!ta) return;
    if (!ta.value) return;
    ta.value = '';
    updateRefAnswerMeta();
    setRefAnswerStatus('已清除參考答案程式碼。');
    syncDirtyState();
});
(() => {
    const dropzone = $('refAnswerDropzone');
    if (!dropzone) return;
    ['dragenter', 'dragover'].forEach((evt) => {
        dropzone.addEventListener(evt, (e) => {
            e.preventDefault();
            dropzone.classList.add('is-dragover');
        });
    });
    ['dragleave', 'drop'].forEach((evt) => {
        dropzone.addEventListener(evt, (e) => {
            e.preventDefault();
            dropzone.classList.remove('is-dragover');
        });
    });
    dropzone.addEventListener('drop', async (e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file) await loadRefAnswerFromFile(file);
    });
})();

window.addEventListener('beforeunload', (e) => {
    if (!isFormDirty()) return;
    e.preventDefault();
    e.returnValue = '';
});

// initial bootstrap
(async () => {
    const user = await sessionReady;
    if (!user) return;
    try {
        const res = await Portal.request('/questions');
        allQuestions = (res.data || []).map(q => ({ ...q, grades: parseGrades(q.grades) }));
        populateChapterFilter();
        renderQuestionDropdown();
        if (selectedUuid && allQuestions.some(q => q.uuid === selectedUuid)) {
            await loadQuestionDetail(selectedUuid);
        } else if (allQuestions.length) {
            selectedUuid = allQuestions[0].uuid;
            $('questionSelect').value = selectedUuid;
            await loadQuestionDetail(selectedUuid);
        }
    } catch (err) {
        $('listStatus').textContent = `題庫載入失敗：${err.message}`;
    }
})();
