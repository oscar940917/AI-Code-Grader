// /teacher/grade/manage - Unified DB grade management (formal exam_attempts + bank/backfill grades)
if (!['teacher', 'admin'].includes(ACG.user()?.role)) {
    location.replace('/login');
}

const $ = id => document.getElementById(id);
let grades = [];
let questions = [];
let students = [];
const editingRows = new Map(); // grade.uuid -> { score, comment }
const expandedCodes = new Set(); // record.uuid currently expanded in accordion
const submissionCache = new Map(); // record.uuid -> { loading, kind, has_submission, data, exam_items, error }
const examResultsCache = new Map(); // exam_uuid -> array of attempt results
let busy = false;

const STATUS_META = {
    confirmed: { label: '已確認出分', cls: 'is-confirmed', group: 'confirmed' },
    draft:     { label: '作答中（未交卷）', cls: 'is-draft', group: 'draft' },
    queued:    { label: '等待評分', cls: 'is-grading', group: 'pending' },
    grading:   { label: '批改中', cls: 'is-grading', group: 'pending' },
    review:    { label: '待教師複核', cls: 'is-review', group: 'pending' },
    failed:    { label: '評分異常', cls: 'is-failed', group: 'failed' },
};

function getRecordSource(g) {
    return g?.source === 'exam_attempt' ? 'exam_attempt' : 'question_grade';
}

function getStatusInfo(g) {
    if (getRecordSource(g) !== 'exam_attempt') {
        return STATUS_META.confirmed;
    }
    const key = String(g?.status || 'draft');
    return STATUS_META[key] || { label: key, cls: 'is-grading', group: 'pending' };
}

// Strictly exclude unsubmitted drafts, pending/review attempts, failed attempts, or null scores from stats
function isValidScoredRecord(g) {
    if (!g) return false;
    if (g.score === null || g.score === undefined || g.score === '') return false;
    const score = Number(g.score);
    if (!Number.isFinite(score)) return false;
    if (getRecordSource(g) === 'exam_attempt') {
        return g.status === 'confirmed';
    }
    return true;
}

function isPassingRecord(g) {
    const score = Number(g.score);
    const maxScore = Number(g.max_score);
    if (Number.isFinite(maxScore) && maxScore > 0) {
        return (score / maxScore) >= 0.6;
    }
    return score >= 60;
}

function setStatus(msg, isError = false) {
    const el = $('status');
    el.textContent = msg || '';
    el.style.color = isError ? '#f87171' : '#34d399';
}

function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (cls) node.className = cls;
    return node;
}

function formatTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleString('zh-TW');
}

function getFilteredGrades() {
    const sourceFilter = $('filterSource')?.value || '';
    const statusFilter = $('filterStatus')?.value || '';
    const q = ($('search')?.value || '').trim().toLowerCase();

    return grades.filter(g => {
        const src = getRecordSource(g);
        const stInfo = getStatusInfo(g);
        if (sourceFilter && src !== sourceFilter) return false;
        if (statusFilter && stInfo.group !== statusFilter) return false;
        if (!q) return true;
        return [
            g.username,
            g.question_title,
            g.exam_title,
            g.comment,
            g.status,
            stInfo.label,
            src === 'exam_attempt' ? '正式考試' : '題庫成績',
            g.uuid,
        ]
            .join(' ')
            .toLowerCase()
            .includes(q);
    });
}

// render summary cards strictly from valid scored records (excluding drafts / pending / failed)
function renderStats(list) {
    const grid = $('analysis-grid');
    grid.replaceChildren();

    const validList = list.filter(isValidScoredRecord);
    const scores = validList.map(g => Number(g.score));
    const validCount = scores.length;
    const avg = validCount ? (scores.reduce((a, b) => a + b, 0) / validCount).toFixed(2) : '—';
    const maxScore = validCount ? Math.max(...scores) : '—';
    const minScore = validCount ? Math.min(...scores) : '—';
    const passCount = validList.filter(isPassingRecord).length;
    const passRate = validCount ? ((passCount / validCount) * 100).toFixed(1) + '%' : '—';

    const draftCount = list.filter(g => getRecordSource(g) === 'exam_attempt' && g.status === 'draft').length;
    const failedCount = list.filter(g => getRecordSource(g) === 'exam_attempt' && g.status === 'failed').length;
    const pendingCount = list.filter(
        g => getRecordSource(g) === 'exam_attempt' && ['queued', 'grading', 'review'].includes(g.status)
    ).length;

    const excludedParts = [];
    if (draftCount) excludedParts.push(`草稿 ${draftCount}`);
    if (pendingCount) excludedParts.push(`待評／複核 ${pendingCount}`);
    if (failedCount) excludedParts.push(`異常 ${failedCount}`);
    const excludedHint = excludedParts.length
        ? `共 ${list.length} 筆（排除：${excludedParts.join('・')}）`
        : `共 ${list.length} 筆紀錄皆已有效出分`;

    const metrics = [
        { label: '有效已出分筆數', val: `${validCount} 筆`, sub: excludedHint },
        { label: '平均分數（有效已評）', val: avg, sub: validCount ? '僅採計已確認出分紀錄' : '尚無已出分紀錄' },
        { label: '最高 / 最低（有效已評）', val: validCount ? `${maxScore} / ${minScore}` : '—', sub: validCount ? '依有效成績計算' : '—' },
        { label: '及格率（≥ 60%）', val: passRate, sub: validCount ? `及格 ${passCount} / ${validCount} 筆` : '尚無已出分紀錄' },
    ];

    for (const m of metrics) {
        const card = el('div', '', 'analysis-item');
        card.append(el('small', m.label), el('strong', m.val), el('p', m.sub));
        grid.append(card);
    }
}

function renderExamScoreCell(g) {
    const scoreTd = el('td');
    const maxScore = Number(g.max_score) > 0 ? Number(g.max_score) : 100;
    if (isValidScoredRecord(g)) {
        const span = el('span', `${g.score} / ${maxScore}`, 'grade-score-display');
        scoreTd.append(span);
    } else if (g.status === 'draft') {
        scoreTd.append(el('span', '尚未交卷', 'grade-score-muted'));
    } else if (g.status === 'failed') {
        scoreTd.append(el('span', '評分異常', 'grade-score-failed'));
    } else if (g.score !== null && g.score !== undefined && Number.isFinite(Number(g.score))) {
        scoreTd.append(el('span', `暫計 ${g.score} / ${maxScore}`, 'grade-score-muted'));
    } else {
        scoreTd.append(el('span', '待出分', 'grade-score-muted'));
    }
    return scoreTd;
}

function renderAccordionContent(accBox, g) {
    const cached = submissionCache.get(g.uuid);
    if (!cached || cached.loading) {
        accBox.append(el('p', '正在載入提交程式碼...', 'code-empty'));
        return;
    }
    if (cached.error) {
        accBox.append(el('p', '程式碼載入失敗：' + cached.error, 'code-empty'));
        return;
    }

    if (cached.kind === 'exam_attempt') {
        const items = cached.exam_items || [];
        if (!items.length) {
            accBox.append(el('p', '該學生在此場考試尚無提交程式碼', 'code-empty'));
            return;
        }
        const stack = el('div', '', 'exam-code-stack');
        for (const item of items) {
            const block = el('div', '', 'exam-code-block');
            const meta = el('div', '', 'code-accordion-meta');
            meta.append(
                el('span', `第 ${item.index + 1} 題${item.title ? '：' + item.title : ''}`),
                el('span', item.code.trim() ? `共 ${item.code.split('\n').length} 行` : '未作答')
            );
            const viewer = ACGCode.createViewer(item.code || '', {
                language: 'C/C++',
                emptyText: '（此題尚未作答）',
                maxHeight: '280px',
            });
            block.append(meta, viewer);
            stack.append(block);
        }
        accBox.append(stack);
        return;
    }

    if (!cached.has_submission || !cached.data) {
        accBox.append(el('p', '無程式提交紀錄', 'code-empty'));
        return;
    }
    const meta = el('div', '', 'code-accordion-meta');
    meta.append(
        el('span', `語言：${cached.data.language || 'C/C++'} · 提交 UUID：${cached.data.submission_uuid}`),
        el('span', `提交時間：${formatTime(cached.data.created_at)}`)
    );
    const viewer = ACGCode.createViewer(cached.data.code || '', {
        language: cached.data.language || 'C/C++',
        emptyText: '（提交內容為空）',
        maxHeight: '360px',
    });
    accBox.append(meta, viewer);
}

function renderTable() {
    const list = getFilteredGrades();
    const tbody = $('body');
    tbody.replaceChildren();

    const examTotal = grades.filter(g => getRecordSource(g) === 'exam_attempt').length;
    const questionTotal = grades.length - examTotal;
    $('count').textContent = `顯示 ${list.length} / 共 ${grades.length} 筆紀錄（正式考試 ${examTotal} 筆・題庫與補登 ${questionTotal} 筆）`;
    renderStats(list);

    if (!list.length) {
        const tr = el('tr');
        const td = el('td', '目前沒有符合條件的成績紀錄');
        td.colSpan = 8;
        tr.append(td);
        tbody.append(tr);
        return;
    }

    list.forEach((g, idx) => {
        const tr = el('tr');
        const isExam = getRecordSource(g) === 'exam_attempt';
        const stInfo = getStatusInfo(g);
        const isEditing = !isExam && editingRows.has(g.uuid);
        const isCodeOpen = expandedCodes.has(g.uuid);
        const draft = editingRows.get(g.uuid) || { score: String(g.score ?? ''), comment: g.comment || '' };

        tr.append(el('td', idx + 1));

        // username cell with compact circular code viewer toggle button
        const userTd = el('td');
        const userWrap = el('div', '', 'user-cell');
        userWrap.append(el('span', g.username || g.user_uuid || '（未知）'));

        const codeBtn = document.createElement('button');
        codeBtn.type = 'button';
        codeBtn.className = 'code-toggle-btn' + (isCodeOpen ? ' is-open' : '');
        codeBtn.textContent = '</>';
        codeBtn.title = isCodeOpen ? '收合提交程式碼' : '檢視提交程式碼';
        codeBtn.setAttribute('aria-label', `${g.username} 提交程式碼`);
        codeBtn.setAttribute('aria-expanded', String(isCodeOpen));
        codeBtn.onclick = () => toggleCodeAccordion(g);
        userWrap.append(codeBtn);
        userTd.append(userWrap);
        tr.append(userTd);

        // source & status badges cell
        const badgeTd = el('td');
        const badgeWrap = el('div', '', 'grade-badges-cell');
        badgeWrap.append(
            el('span', isExam ? '正式考試' : '題庫成績', `grade-source-pill ${isExam ? 'is-exam' : 'is-bank'}`),
            el('span', stInfo.label, `grade-status-pill ${stInfo.cls}`)
        );
        badgeTd.append(badgeWrap);
        tr.append(badgeTd);

        // exam / question title cell
        const titleTd = el('td', '', 'grade-title-cell');
        titleTd.textContent = isExam
            ? (g.exam_title || g.question_title || '（未命名考試）')
            : (g.question_title || g.question_uuid || '—');
        tr.append(titleTd);

        // score cell
        if (isExam) {
            tr.append(renderExamScoreCell(g));
        } else {
            const scoreTd = el('td');
            const scoreWrap = el('div', '', 'score-edit-wrap');
            const scoreInput = document.createElement('input');
            scoreInput.type = 'number';
            scoreInput.min = '0';
            scoreInput.step = '1';
            scoreInput.className = 'score' + (isEditing ? ' changed' : '');
            scoreInput.value = draft.score;
            scoreInput.readOnly = !isEditing || busy;
            scoreInput.setAttribute('aria-label', `${g.username} 分數`);
            scoreInput.oninput = () => {
                if (editingRows.has(g.uuid)) {
                    editingRows.get(g.uuid).score = scoreInput.value;
                }
            };
            scoreWrap.append(scoreInput);
            if (Number(g.max_score) > 0) {
                scoreWrap.append(el('span', `/ ${g.max_score}`, 'score-max-hint'));
            }
            scoreTd.append(scoreWrap);
            tr.append(scoreTd);
        }

        // comment cell
        const commentTd = el('td');
        if (isExam) {
            commentTd.append(el('div', g.comment || '—', 'grade-comment-text'));
        } else {
            const commentInput = document.createElement('input');
            commentInput.type = 'text';
            commentInput.maxLength = 2000;
            commentInput.className = 'comment-input' + (isEditing ? ' changed' : '');
            commentInput.value = draft.comment;
            commentInput.placeholder = isEditing ? '輸入評語...' : '—';
            commentInput.readOnly = !isEditing || busy;
            commentInput.setAttribute('aria-label', `${g.username} 評語`);
            commentInput.oninput = () => {
                if (editingRows.has(g.uuid)) {
                    editingRows.get(g.uuid).comment = commentInput.value;
                }
            };
            commentTd.append(commentInput);
        }
        tr.append(commentTd);

        tr.append(el('td', formatTime(g.updated_at || g.created_at)));

        // actions cell
        const actionTd = el('td');
        const group = el('div', '', 'action-group');

        if (isExam) {
            if (g.exam_uuid) {
                const statLink = document.createElement('a');
                statLink.className = 'btn-link secondary';
                statLink.href = '/exam/statistics?exam=' + encodeURIComponent(g.exam_uuid);
                statLink.textContent = '統計複核';

                const aiLink = document.createElement('a');
                aiLink.className = 'btn-link';
                aiLink.href = '/teacher/ai/review?exam=' + encodeURIComponent(g.exam_uuid);
                aiLink.textContent = 'AI 評斷';

                group.append(statLink, aiLink);
            } else {
                group.append(el('span', '—', 'grade-score-muted'));
            }
        } else if (isEditing) {
            const saveBtn = el('button', '儲存');
            saveBtn.type = 'button';
            saveBtn.disabled = busy;
            saveBtn.onclick = () => saveGradeRow(g.uuid);

            const cancelBtn = el('button', '取消', 'secondary');
            cancelBtn.type = 'button';
            cancelBtn.disabled = busy;
            cancelBtn.onclick = () => {
                editingRows.delete(g.uuid);
                renderTable();
            };
            group.append(saveBtn, cancelBtn);
        } else {
            const editBtn = el('button', '編輯', 'secondary');
            editBtn.type = 'button';
            editBtn.disabled = busy;
            editBtn.onclick = () => {
                editingRows.set(g.uuid, { score: String(g.score ?? ''), comment: g.comment || '' });
                renderTable();
            };

            const delBtn = el('button', '刪除', 'danger');
            delBtn.type = 'button';
            delBtn.disabled = busy;
            delBtn.onclick = () => deleteGradeRow(g);

            group.append(editBtn, delBtn);
        }

        actionTd.append(group);
        tr.append(actionTd);
        tbody.append(tr);

        // inline expandable accordion row directly below this grade row
        const accTr = el('tr', '', 'code-accordion-row');
        const accTd = el('td');
        accTd.colSpan = 8;
        const accBox = el('div', '', 'code-accordion-box' + (isCodeOpen ? ' is-open' : ''));

        if (isCodeOpen) {
            renderAccordionContent(accBox, g);
        }

        accTd.append(accBox);
        accTr.append(accTd);
        tbody.append(accTr);
    });
}

// toggle inline code viewer accordion & fetch latest submitted code on demand
async function toggleCodeAccordion(record) {
    const key = record.uuid;
    if (expandedCodes.has(key)) {
        expandedCodes.delete(key);
        renderTable();
        return;
    }

    expandedCodes.add(key);
    if (!submissionCache.has(key)) {
        const isExam = getRecordSource(record) === 'exam_attempt';
        submissionCache.set(key, { loading: true, kind: isExam ? 'exam_attempt' : 'question_grade' });
        renderTable();

        try {
            if (isExam) {
                if (!record.exam_uuid) {
                    submissionCache.set(key, { loading: false, kind: 'exam_attempt', exam_items: [], error: null });
                } else {
                    let examResults = examResultsCache.get(record.exam_uuid);
                    if (!examResults) {
                        const res = await Portal.request('/exams/' + encodeURIComponent(record.exam_uuid) + '/results');
                        examResults = res.data || [];
                        examResultsCache.set(record.exam_uuid, examResults);
                    }
                    const attempt = examResults.find(a => a.uuid === record.uuid || a.user_uuid === record.user_uuid);
                    const answersObj = attempt?.answers && typeof attempt.answers === 'object' ? attempt.answers : {};
                    const resultItems = Array.isArray(attempt?.result?.items) ? attempt.result.items : [];
                    const keys = Object.keys(answersObj)
                        .map(k => Number(k))
                        .filter(Number.isFinite)
                        .sort((a, b) => a - b);
                    const examItems = keys.map(qIdx => ({
                        index: qIdx,
                        title: resultItems[qIdx]?.title || '',
                        code: String(answersObj[qIdx] ?? ''),
                    }));
                    submissionCache.set(key, {
                        loading: false,
                        kind: 'exam_attempt',
                        exam_items: examItems,
                        error: null,
                    });
                }
            } else {
                const res = await Portal.request('/grades/' + encodeURIComponent(key) + '/submission');
                submissionCache.set(key, {
                    loading: false,
                    kind: 'question_grade',
                    has_submission: !!res.has_submission,
                    data: res.data || null,
                    error: null,
                });
            }
        } catch (err) {
            submissionCache.set(key, {
                loading: false,
                kind: isExam ? 'exam_attempt' : 'question_grade',
                has_submission: false,
                data: null,
                exam_items: [],
                error: err.message || '無法讀取程式碼',
            });
        }
    }
    renderTable();
}

async function loadGrades() {
    const questionUuid = $('filterQuestion').value;
    const params = new URLSearchParams({ include_exams: '1' });
    if (questionUuid) params.set('question_uuid', questionUuid);

    const res = await Portal.request('/grades?' + params.toString());
    grades = res.data || [];
    editingRows.clear();
    expandedCodes.clear();
    submissionCache.clear();
    examResultsCache.clear();
    renderTable();
}

async function loadOptionsAndGrades() {
    busy = true;
    setStatus('正在從資料庫載入所有成績與選項...');
    try {
        const [qRes, sRes] = await Promise.all([
            Portal.request('/questions'),
            Portal.request('/users/students'),
        ]);
        questions = qRes.data || [];
        students = sRes.data || [];

        const filterSelect = $('filterQuestion');
        const prevFilter = filterSelect.value;
        filterSelect.replaceChildren(new Option('全部題目', ''));
        $('newQuestion').replaceChildren(new Option('請選擇題目', ''));
        for (const q of questions) {
            filterSelect.add(new Option(q.title, q.uuid));
            $('newQuestion').add(new Option(q.title, q.uuid));
        }
        if (questions.some(q => q.uuid === prevFilter)) {
            filterSelect.value = prevFilter;
        }

        $('newStudent').replaceChildren(new Option('請選擇學生', ''));
        for (const s of students) {
            $('newStudent').add(new Option(`${s.username} (${s.email})`, s.uuid));
        }

        await loadGrades();
        setStatus('已同步最新資料庫成績（' + new Date().toLocaleTimeString('zh-TW') + '）');
    } catch (e) {
        setStatus('載入失敗：' + e.message, true);
    } finally {
        busy = false;
        renderTable();
    }
}

// Create (POST /api/v1/grades)
$('createForm').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;

    const user_uuid = $('newStudent').value;
    const question_uuid = $('newQuestion').value;
    const score = Number($('newScore').value);
    const comment = $('newComment').value.trim();

    if (!ACG.isUUID(user_uuid) || !ACG.isUUID(question_uuid)) {
        return setStatus('請選擇有效的學生與題目', true);
    }
    if (!Number.isInteger(score) || score < 0) {
        return setStatus('分數必須為大於或等於 0 的整數', true);
    }

    busy = true;
    $('createBtn').disabled = true;
    try {
        await Portal.request('/grades', 'POST', {
            user_uuid,
            question_uuid,
            score,
            comment,
        });
        $('newScore').value = '';
        $('newComment').value = '';
        await loadGrades();
        setStatus('成績新增成功');
    } catch (err) {
        setStatus('新增失敗：' + err.message, true);
    } finally {
        busy = false;
        $('createBtn').disabled = false;
        renderTable();
    }
};

// Update (PATCH /api/v1/grades/:uuid)
async function saveGradeRow(gradeUuid) {
    const draft = editingRows.get(gradeUuid);
    if (!draft || busy) return;

    const score = Number(draft.score);
    if (draft.score === '' || !Number.isInteger(score) || score < 0) {
        return setStatus('分數必須為大於或等於 0 的整數', true);
    }

    busy = true;
    renderTable();
    try {
        const res = await Portal.request('/grades/' + encodeURIComponent(gradeUuid), 'PATCH', {
            score,
            comment: draft.comment,
        });
        const idx = grades.findIndex(g => g.uuid === gradeUuid);
        if (idx >= 0 && res.data) {
            grades[idx] = res.data;
        }
        editingRows.delete(gradeUuid);
        setStatus('成績與評語已更新');
    } catch (err) {
        setStatus('更新失敗：' + err.message, true);
    } finally {
        busy = false;
        renderTable();
    }
}

// Delete (DELETE /api/v1/grades/:uuid)
async function deleteGradeRow(grade) {
    if (busy) return;
    if (!confirm(`確定要刪除 ${grade.username} 在「${grade.question_title}」的成績紀錄嗎？`)) {
        return;
    }

    busy = true;
    renderTable();
    try {
        await Portal.request('/grades/' + encodeURIComponent(grade.uuid), 'DELETE');
        grades = grades.filter(g => g.uuid !== grade.uuid);
        editingRows.delete(grade.uuid);
        setStatus('已刪除該筆成績紀錄');
    } catch (err) {
        setStatus('刪除失敗：' + err.message, true);
    } finally {
        busy = false;
        renderTable();
    }
}

// Export currently visible DB grades to Excel
$('export').onclick = () => {
    const list = getFilteredGrades();
    if (!list.length) return alert('目前沒有可匯出的成績');
    if (!window.XLSX) return alert('Excel 元件載入失敗，請確認網路');

    const rows = [
        ['紀錄 UUID', '來源', '狀態', '學生帳號', '測驗／題目名稱', '分數', '滿分', '評語／說明', '更新時間'],
        ...list.map(g => {
            const isExam = getRecordSource(g) === 'exam_attempt';
            const stInfo = getStatusInfo(g);
            return [
                g.uuid,
                isExam ? '正式考試' : '題庫成績',
                stInfo.label,
                g.username || '',
                isExam ? (g.exam_title || g.question_title || '') : (g.question_title || ''),
                isValidScoredRecord(g) ? g.score : '',
                g.max_score ?? '',
                g.comment || '',
                formatTime(g.updated_at || g.created_at),
            ];
        }),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '學生成績');
    XLSX.writeFile(wb, '學生成績紀錄.xlsx');
};

$('filterQuestion').onchange = async () => {
    try {
        await loadGrades();
        setStatus('已依題目篩選成績');
    } catch (e) {
        setStatus('篩選失敗：' + e.message, true);
    }
};
$('filterSource')?.addEventListener('change', renderTable);
$('filterStatus')?.addEventListener('change', renderTable);
$('search').oninput = renderTable;
$('refresh').onclick = loadOptionsAndGrades;

loadOptionsAndGrades();
