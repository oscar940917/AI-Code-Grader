// /teacher/grade/manage - real database CRUD connected to /api/v1/grades, /questions, /users/students
if (ACG.user()?.role !== 'teacher') {
    location.replace('/login');
}

const $ = id => document.getElementById(id);
let grades = [];
let questions = [];
let students = [];
const editingRows = new Map(); // grade.uuid -> { score, comment }
const expandedCodes = new Set(); // grade.uuid currently expanded in accordion
const submissionCache = new Map(); // grade.uuid -> { loading, has_submission, data, error }
let busy = false;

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
    const q = $('search').value.trim().toLowerCase();
    if (!q) return grades;
    return grades.filter(g =>
        [g.username, g.question_title, g.comment, g.uuid]
            .join(' ')
            .toLowerCase()
            .includes(q)
    );
}

// render summary cards from the currently loaded real DB grades
function renderStats(list) {
    const grid = $('analysis-grid');
    grid.replaceChildren();

    const scores = list.map(g => Number(g.score)).filter(Number.isFinite);
    const totalCount = scores.length;
    const avg = totalCount ? (scores.reduce((a, b) => a + b, 0) / totalCount).toFixed(2) : '—';
    const maxScore = totalCount ? Math.max(...scores) : '—';
    const minScore = totalCount ? Math.min(...scores) : '—';
    const passCount = scores.filter(s => s >= 60).length;
    const passRate = totalCount ? ((passCount / totalCount) * 100).toFixed(1) + '%' : '—';

    const metrics = [
        ['成績筆數', `${totalCount} 筆`],
        ['平均分數', avg],
        ['最高 / 最低', totalCount ? `${maxScore} / ${minScore}` : '—'],
        ['及格率（≥ 60）', passRate],
    ];

    for (const [label, val] of metrics) {
        const card = el('div', '', 'analysis-item');
        card.append(el('small', label), el('strong', val));
        grid.append(card);
    }
}

function renderTable() {
    const list = getFilteredGrades();
    const tbody = $('body');
    tbody.replaceChildren();
    $('count').textContent = `顯示 ${list.length} / 共 ${grades.length} 筆成績`;
    renderStats(list);

    if (!list.length) {
        const tr = el('tr');
        const td = el('td', '目前沒有符合條件的成績紀錄');
        td.colSpan = 7;
        tr.append(td);
        tbody.append(tr);
        return;
    }

    list.forEach((g, idx) => {
        const tr = el('tr');
        const isEditing = editingRows.has(g.uuid);
        const isCodeOpen = expandedCodes.has(g.uuid);
        const draft = editingRows.get(g.uuid) || { score: String(g.score), comment: g.comment || '' };

        tr.append(el('td', idx + 1));

        // username cell with compact circular code viewer toggle button
        const userTd = el('td');
        const userWrap = el('div', '', 'user-cell');
        userWrap.append(el('span', g.username || g.user_uuid));

        const codeBtn = document.createElement('button');
        codeBtn.type = 'button';
        codeBtn.className = 'code-toggle-btn' + (isCodeOpen ? ' is-open' : '');
        codeBtn.textContent = '</>';
        codeBtn.title = isCodeOpen ? '收合提交程式碼' : '檢視提交程式碼';
        codeBtn.setAttribute('aria-label', `${g.username} 提交程式碼`);
        codeBtn.setAttribute('aria-expanded', String(isCodeOpen));
        codeBtn.onclick = () => toggleCodeAccordion(g.uuid);
        userWrap.append(codeBtn);
        userTd.append(userWrap);
        tr.append(userTd);

        tr.append(el('td', g.question_title || g.question_uuid));

        // score cell
        const scoreTd = el('td');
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
        scoreTd.append(scoreInput);
        tr.append(scoreTd);

        // comment cell
        const commentTd = el('td');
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
        tr.append(commentTd);

        tr.append(el('td', formatTime(g.updated_at || g.created_at)));

        // actions cell (Edit / Save / Cancel + Delete)
        const actionTd = el('td');
        const group = el('div', '', 'action-group');

        if (isEditing) {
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
                editingRows.set(g.uuid, { score: String(g.score), comment: g.comment || '' });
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
        accTd.colSpan = 7;
        const accBox = el('div', '', 'code-accordion-box' + (isCodeOpen ? ' is-open' : ''));

        if (isCodeOpen) {
            const cached = submissionCache.get(g.uuid);
            if (!cached || cached.loading) {
                accBox.append(el('p', '正在載入提交程式碼...', 'code-empty'));
            } else if (cached.error) {
                accBox.append(el('p', '程式碼載入失敗：' + cached.error, 'code-empty'));
            } else if (!cached.has_submission || !cached.data) {
                accBox.append(el('p', '無程式提交紀錄', 'code-empty'));
            } else {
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
        }

        accTd.append(accBox);
        accTr.append(accTd);
        tbody.append(accTr);
    });
}

// toggle inline code viewer accordion & fetch latest submitted code on demand
async function toggleCodeAccordion(gradeUuid) {
    if (expandedCodes.has(gradeUuid)) {
        expandedCodes.delete(gradeUuid);
        renderTable();
        return;
    }

    expandedCodes.add(gradeUuid);
    if (!submissionCache.has(gradeUuid)) {
        submissionCache.set(gradeUuid, { loading: true });
        renderTable();
        try {
            const res = await Portal.request('/grades/' + encodeURIComponent(gradeUuid) + '/submission');
            submissionCache.set(gradeUuid, {
                loading: false,
                has_submission: !!res.has_submission,
                data: res.data || null,
                error: null,
            });
        } catch (err) {
            submissionCache.set(gradeUuid, {
                loading: false,
                has_submission: false,
                data: null,
                error: err.message || '無法讀取程式碼',
            });
        }
    }
    renderTable();
}

async function loadGrades() {
    const questionUuid = $('filterQuestion').value;
    const query = questionUuid ? '?question_uuid=' + encodeURIComponent(questionUuid) : '';
    const res = await Portal.request('/grades' + query);
    grades = res.data || [];
    editingRows.clear();
    expandedCodes.clear();
    submissionCache.clear();
    renderTable();
}

async function loadOptionsAndGrades() {
    busy = true;
    setStatus('正在從資料庫載入成績與選項...');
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
        ['成績 UUID', '學生帳號', '題目名稱', '分數', '評語', '更新時間'],
        ...list.map(g => [
            g.uuid,
            g.username,
            g.question_title,
            g.score,
            g.comment || '',
            formatTime(g.updated_at || g.created_at),
        ]),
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
$('search').oninput = renderTable;
$('refresh').onclick = loadOptionsAndGrades;

loadOptionsAndGrades();
