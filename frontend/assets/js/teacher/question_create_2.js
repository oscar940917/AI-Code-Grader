// /teacher/questions/create - Create new bank questions with full fields & JSON import
const $ = id => document.getElementById(id);

let createTests = []; // [{ input, output, hidden }]
let createRubrics = []; // [{ name, score, visible_to_student }]
let fallbackTotal = 0; // preserved if imported JSON specifies total without rubrics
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
        tests: createTests.map(t => ({
            input: String(t?.input ?? ''),
            output: String(t?.output ?? ''),
            hidden: Boolean(t?.hidden),
        })),
        rubrics: createRubrics.map(r => ({
            name: String(r?.name ?? ''),
            score: Math.max(0, Number(r?.score) || 0),
            visible_to_student: r?.visible_to_student !== false,
        })),
    });
}

function isFormDirty() {
    return cleanSnapshot !== '' && computeFormSnapshot() !== cleanSnapshot;
}

function syncDirtyState() {
    const dirty = isFormDirty();
    document.title = dirty ? `● ${BASE_DOC_TITLE}` : BASE_DOC_TITLE;
}

function markFormClean() {
    cleanSnapshot = computeFormSnapshot();
    syncDirtyState();
}

function setStatus(msg, isError = false) {
    const el = $('status');
    el.textContent = msg || '';
    el.style.color = isError ? '#fca5a5' : '#6ee7b7';
}

function setImportStatus(msg, isError = false) {
    const el = $('importStatus');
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

function computeEffectiveTotal() {
    if (createRubrics.length) {
        return createRubrics.reduce((sum, r) => sum + Math.max(0, Math.round(Number(r.score) || 0)), 0);
    }
    return Math.max(0, Math.round(Number(fallbackTotal) || 0));
}

function updateRubricTotal() {
    $('rubricTotalBadge').textContent = `預設總分：${computeEffectiveTotal()} 分`;
}

function setDifficultyValue(val) {
    const select = $('difficulty');
    const clean = String(val ?? '').trim();
    if (clean && !Array.from(select.options).some(opt => opt.value === clean)) {
        select.add(new Option(clean, clean));
    }
    select.value = clean;
}

function renderTests() {
    const list = $('testsList');
    list.replaceChildren();

    if (!createTests.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = '目前尚無測資，點擊右上「＋ 新增測資」即可建立範例或隱藏測資。';
        list.append(p);
        return;
    }

    createTests.forEach((tc, idx) => {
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
            createTests.splice(idx, 1);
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

    if (!createRubrics.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = '尚未設定預設評分規則，點擊右上「＋ 新增規則」加入。';
        list.append(p);
        return;
    }

    createRubrics.forEach((r, idx) => {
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
            createRubrics.splice(idx, 1);
            if (!createRubrics.length) fallbackTotal = 0;
            renderRubrics();
            syncDirtyState();
        };

        row.append(nameInput, scoreWrap, visBtn, delBtn);
        list.append(row);
    });
}

function applyImportedQuestion(data) {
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

    createTests = Array.isArray(g.tests)
        ? g.tests.map(t => ({
            input: String(t.input ?? ''),
            output: String(t.output ?? ''),
            hidden: Boolean(t.hidden),
        }))
        : [];

    createRubrics = QuestionJson.extractRubrics(g);
    fallbackTotal = createRubrics.length ? 0 : Math.max(0, Math.round(Number(g.total) || 0));

    renderTests();
    renderRubrics();
    $('view').classList.add('hidden');
    setStatus('');
    syncDirtyState();
}

$('importJsonInput').addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    try {
        const rawText = await file.text();
        const result = QuestionJson.parseAndValidateImport(rawText);
        if (!result.ok) {
            setImportStatus(`匯入失敗：${result.error}`, true);
            return;
        }

        applyImportedQuestion(result.data);
        const testCount = createTests.length;
        const rubricCount = createRubrics.length;
        const idNote = result.ignoredIdentifiers ? '（已自動忽略原檔 id / uuid）' : '';
        setImportStatus(
            `已成功匯入「${result.data.title}」（${testCount} 筆測資、${rubricCount} 條評分規則）${idNote}，請檢視並確認無誤後點擊「建立題目」。`
        );
    } catch (err) {
        setImportStatus(`讀取檔案失敗：${err.message}`, true);
    } finally {
        // Clear value so re-selecting the exact same file still triggers change
        input.value = '';
    }
});

$('addTestBtn').addEventListener('click', () => {
    createTests.push({ input: '', output: '', hidden: false });
    renderTests();
    syncDirtyState();
});

$('addRubricBtn').addEventListener('click', () => {
    createRubrics.push({ name: '', score: 0, visible_to_student: true });
    renderRubrics();
    syncDirtyState();
});

$('create').addEventListener('submit', async (e) => {
    e.preventDefault();

    const title = $('title').value.trim();
    const description = descDesigner ? descDesigner.getValue() : $('desc').value;
    if (!title) {
        return setStatus('題目標題不可為空', true);
    }
    if (!description.trim()) {
        return setStatus('題目敘述不可為空，請於視覺化設計器或 Raw HTML 中填入內容', true);
    }

    const cleanedTests = createTests
        .map(t => ({
            input: String(t.input ?? ''),
            output: String(t.output ?? ''),
            hidden: Boolean(t.hidden),
        }))
        .filter(t => t.input.trim() !== '' || t.output.trim() !== '');

    const cleanedRubrics = createRubrics
        .map(r => ({
            name: String(r.name ?? '').trim(),
            score: Math.max(0, Math.round(Number(r.score) || 0)),
            visible_to_student: r.visible_to_student !== false,
        }))
        .filter(r => r.name !== '');

    const total = cleanedRubrics.length
        ? cleanedRubrics.reduce((sum, r) => sum + r.score, 0)
        : Math.max(0, Math.round(Number(fallbackTotal) || 0));
    const rules = cleanedRubrics.map(r => `${r.name}：${r.score} 分`);

    const rawRefAnswer = ($('referenceAnswer')?.value ?? '').replace(/\r\n?/g, '\n');
    if (rawRefAnswer.length > MAX_REF_ANSWER_LENGTH) {
        return setStatus(`參考答案程式碼超過長度上限（最多 ${MAX_REF_ANSWER_LENGTH} 字元）`, true);
    }
    const reference_answer = rawRefAnswer.trim() ? rawRefAnswer : '';

    // Strictly construct new question payload without any id / uuid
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
    setStatus('正在建立題目...');
    try {
        const { uuid } = await Portal.request('/questions', 'POST', payload);
        createTests = cleanedTests;
        createRubrics = cleanedRubrics;
        renderTests();
        renderRubrics();

        setStatus(`建立成功！新題目 UUID：${uuid}`);
        $('view').href = '/questions?uuid=' + encodeURIComponent(uuid);
        $('view').classList.remove('hidden');
        $('view').textContent = '檢視新題目';
        markFormClean();
    } catch (err) {
        setStatus(`建立失敗：${err.message}`, true);
    } finally {
        $('saveBtn').disabled = false;
    }
});

// Mount shared WYSIWYG / No-Code Visual Designer
if (window.QuestionDesigner && $('descDesignerMount') && $('desc')) {
    descDesigner = window.QuestionDesigner.create({
        mountEl: $('descDesignerMount'),
        textareaEl: $('desc'),
        getTests: () => createTests,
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

// initial empty state render
renderTests();
renderRubrics();
updateRefAnswerMeta();
markFormClean();

// =========================================================
// Batch JSON Import Modal (POST /api/v1/questions/batch)
// =========================================================
(() => {
    const modal = $('batchImportModal');
    const openBtn = $('openBatchImportBtn');
    const closeBtn = $('closeBatchModalBtn');
    const cancelBtn = $('cancelBatchBtn');
    const fileInput = $('batchFileInput');
    const policySelect = $('batchDuplicatePolicy');
    const statusEl = $('batchModalStatus');
    const previewWrap = $('batchPreviewWrap');
    const previewBody = $('batchPreviewBody');
    const submitBtn = $('submitBatchBtn');
    if (!modal || !openBtn) return;

    let parsedItems = [];

    const setBatchStatus = (msg, isError = false) => {
        statusEl.textContent = msg || '';
        statusEl.style.color = isError ? '#fca5a5' : '#6ee7b7';
    };

    const renderBatchPreview = (serverResults = null) => {
        previewBody.replaceChildren();
        if (!parsedItems.length) {
            previewWrap.classList.add('hidden');
            submitBtn.disabled = true;
            return;
        }
        previewWrap.classList.remove('hidden');

        const resultByIndex = new Map();
        if (Array.isArray(serverResults)) {
            for (const r of serverResults) {
                resultByIndex.set(Number(r.index), r);
            }
        }

        const seenTitles = new Set();
        parsedItems.forEach((item) => {
            const tr = document.createElement('tr');
            const tdIdx = document.createElement('td');
            tdIdx.textContent = String(item.index);

            const tdTitle = document.createElement('td');
            const titleMain = document.createElement('div');
            titleMain.className = 'font-semibold';
            titleMain.textContent = item.title || `第 ${item.index} 筆`;
            tdTitle.append(titleMain);
            if (item.sourceFile) {
                const fileSub = document.createElement('div');
                fileSub.className = 'text-xs text-slate-400';
                fileSub.textContent = `來源：${item.sourceFile}`;
                tdTitle.append(fileSub);
            }

            const tdMeta = document.createElement('td');
            const g = item.data?.grades || {};
            tdMeta.textContent = item.ok
                ? `${g.chapter || '未分類'} / ${g.difficulty || '未設定'}`
                : '—';

            const tdCounts = document.createElement('td');
            tdCounts.textContent = item.ok
                ? `${(g.tests || []).length} 測資 · ${(g.rubrics || []).length} 規則`
                : '—';

            const tdStatus = document.createElement('td');
            const badge = document.createElement('span');
            const srv = resultByIndex.get(item.index);

            if (srv) {
                if (srv.status === 'created') {
                    badge.className = 'batch-badge is-ok';
                    badge.textContent = '建立成功';
                } else if (srv.status === 'updated') {
                    badge.className = 'batch-badge is-info';
                    badge.textContent = '已覆蓋更新';
                } else if (srv.status === 'skipped') {
                    badge.className = 'batch-badge is-warn';
                    badge.textContent = '已略過重複';
                } else {
                    badge.className = 'batch-badge is-err';
                    badge.textContent = '建立失敗';
                }
                tdStatus.append(badge);
                if (srv.reason) {
                    const note = document.createElement('div');
                    note.className = 'text-xs text-slate-400 mt-1';
                    note.textContent = srv.reason;
                    tdStatus.append(note);
                }
            } else if (!item.ok) {
                badge.className = 'batch-badge is-err';
                badge.textContent = item.fileError ? '檔案解析失敗' : '格式錯誤';
                const note = document.createElement('div');
                note.className = 'text-xs text-red-300 mt-1';
                note.textContent = item.error;
                tdStatus.append(badge, note);
            } else {
                const key = item.title.trim().toLowerCase();
                if (seenTitles.has(key)) {
                    badge.className = 'batch-badge is-warn';
                    badge.textContent = '批次內標題重複';
                } else {
                    seenTitles.add(key);
                    badge.className = 'batch-badge is-ok';
                    badge.textContent = '格式正確，待建立';
                }
                tdStatus.append(badge);
            }

            tr.append(tdIdx, tdTitle, tdMeta, tdCounts, tdStatus);
            previewBody.append(tr);
        });

        submitBtn.disabled = !parsedItems.some(i => i.ok);
    };

    const openModal = () => {
        parsedItems = [];
        fileInput.value = '';
        setBatchStatus('');
        renderBatchPreview();
        modal.classList.remove('hidden');
    };
    const closeModal = () => modal.classList.add('hidden');

    openBtn.addEventListener('click', openModal);
    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    fileInput.addEventListener('change', async () => {
        const files = Array.from(fileInput.files || []);
        if (!files.length) return;
        try {
            const fileEntries = await Promise.all(
                files.map(async (f) => {
                    try {
                        return { name: f.name, text: await f.text() };
                    } catch (readErr) {
                        return { name: f.name, text: '', readError: readErr.message };
                    }
                })
            );
            const parsed = QuestionJson.parseBatchFiles(fileEntries);
            if (!parsed.ok) {
                parsedItems = [];
                renderBatchPreview();
                setBatchStatus(`解析失敗：${parsed.error}`, true);
                return;
            }
            parsedItems = parsed.items;
            const validCount = parsedItems.filter(i => i.ok).length;
            const invalidCount = parsedItems.length - validCount;
            renderBatchPreview();
            setBatchStatus(
                `已讀取 ${parsed.fileCount} 個檔案，共 ${parsedItems.length} 筆（有效 ${validCount} 筆${invalidCount ? `、解析／格式錯誤 ${invalidCount} 筆，將略過不影響其他合法檔案` : ''}），確認後請點擊「開始批量建立」。`,
                validCount === 0
            );
        } catch (err) {
            parsedItems = [];
            renderBatchPreview();
            setBatchStatus(`讀取檔案失敗：${err.message}`, true);
        }
    });

    submitBtn.addEventListener('click', async () => {
        const validItems = parsedItems.filter(i => i.ok);
        if (!validItems.length) return;
        const payloadList = validItems.map(i => i.data);
        const onDuplicate = policySelect.value || 'skip';
        submitBtn.disabled = true;
        submitBtn.textContent = '批量建立中...';
        setBatchStatus('正在逐筆驗證並建立題目...');
        try {
            const res = await Portal.request('/questions/batch', 'POST', {
                questions: payloadList,
                on_duplicate: onDuplicate,
            });
            const s = res.summary || {};
            const mappedResults = (res.results || []).map((r, pos) => ({
                ...r,
                index: validItems[pos]?.index ?? r.index,
            }));
            const localErrors = parsedItems
                .filter(i => !i.ok)
                .map(i => ({ index: i.index, title: i.title, status: 'failed', reason: i.error }));
            renderBatchPreview([...mappedResults, ...localErrors]);
            const totalFailed = (s.failed ?? 0) + localErrors.length;
            setBatchStatus(
                `批量匯入完成：共 ${parsedItems.length} 筆（成功建立 ${s.created ?? 0}、覆蓋更新 ${s.updated ?? 0}、略過重複 ${s.skipped ?? 0}、失敗 ${totalFailed}）。`,
                totalFailed > 0 && (s.created ?? 0) === 0 && (s.updated ?? 0) === 0
            );
        } catch (err) {
            setBatchStatus(`批量匯入失敗：${err.message}`, true);
        } finally {
            submitBtn.disabled = !parsedItems.some(i => i.ok);
            submitBtn.textContent = '開始批量建立';
        }
    });
})();
