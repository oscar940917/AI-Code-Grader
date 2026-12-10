// /teacher/submissions - Teacher view of all student submissions with filters & inline expandable code
if (ACG.user()?.role !== 'teacher') {
    location.replace('/login');
}

const $ = id => document.getElementById(id);

let allSubmissions = [];
const expandedUuids = new Set();

function populateFilters() {
    const studentSel = $('filterStudent');
    const prevStudent = studentSel.value;
    studentSel.replaceChildren(new Option('全部學生', ''));
    const seenUsers = new Map();
    for (const s of allSubmissions) {
        if (!seenUsers.has(s.user_uuid)) seenUsers.set(s.user_uuid, s.username || s.user_uuid.slice(0, 8));
    }
    for (const [uuid, name] of seenUsers.entries()) {
        studentSel.add(new Option(name, uuid));
    }
    if (seenUsers.has(prevStudent)) studentSel.value = prevStudent;

    const qSel = $('filterQuestion');
    const prevQ = qSel.value;
    qSel.replaceChildren(new Option('全部題目', ''));
    const seenQuestions = new Map();
    for (const s of allSubmissions) {
        if (!seenQuestions.has(s.question_uuid)) seenQuestions.set(s.question_uuid, s.question_title || s.question_uuid.slice(0, 8));
    }
    for (const [uuid, title] of seenQuestions.entries()) {
        qSel.add(new Option(title, uuid));
    }
    if (seenQuestions.has(prevQ)) qSel.value = prevQ;
}

function renderSubmissions() {
    const root = $('live');
    root.replaceChildren();

    const uFilter = $('filterStudent').value;
    const qFilter = $('filterQuestion').value;
    const kw = $('filterKeyword').value.trim().toLowerCase();

    const filtered = allSubmissions.filter(s => {
        if (uFilter && s.user_uuid !== uFilter) return false;
        if (qFilter && s.question_uuid !== qFilter) return false;
        if (kw) {
            const hay = `${s.username || ''} ${s.question_title || ''} ${s.exam_title || ''} ${s.language || ''}`.toLowerCase();
            if (!hay.includes(kw)) return false;
        }
        return true;
    });

    $('subStats').textContent = `顯示 ${filtered.length} / 共 ${allSubmissions.length} 筆繳交紀錄`;

    if (!filtered.length) {
        const p = document.createElement('p');
        p.className = 'text-sm text-slate-400';
        p.textContent = allSubmissions.length ? '沒有符合篩選條件的繳交紀錄。' : '尚無任何學生繳交紀錄。';
        root.append(p);
        return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'overflow-x-auto';

    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>學生</th><th>題目 / 測驗</th><th>語言</th><th>提交時間</th><th>操作</th></tr></thead>';
    const tbody = document.createElement('tbody');

    for (const s of filtered) {
        const tr = tbody.insertRow();
        tr.insertCell().textContent = s.username || s.user_uuid.slice(0, 8);

        const qCell = tr.insertCell();
        const qTitle = document.createElement('div');
        qTitle.className = 'font-semibold text-slate-100';
        qTitle.textContent = s.question_title || '未命名題目';
        qCell.append(qTitle);
        if (s.exam_title) {
            const exTag = document.createElement('div');
            exTag.className = 'text-xs text-indigo-300 mt-0.5';
            exTag.textContent = `測驗：${s.exam_title}`;
            qCell.append(exTag);
        }

        tr.insertCell().textContent = s.language || 'C/C++';
        tr.insertCell().textContent = ACG.formatLocalDateTime(s.created_at);

        const actCell = tr.insertCell();
        actCell.className = 'flex flex-wrap gap-2';

        const isOpen = expandedUuids.has(s.uuid);
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'secondary';
        toggleBtn.textContent = isOpen ? '收合程式碼' : '展開程式碼';
        toggleBtn.onclick = () => {
            if (expandedUuids.has(s.uuid)) expandedUuids.delete(s.uuid);
            else expandedUuids.add(s.uuid);
            renderSubmissions();
        };

        const gradeLink = document.createElement('a');
        gradeLink.className = 'btn';
        gradeLink.textContent = '開始批改';
        gradeLink.href = '/teacher/grading?submission=' + encodeURIComponent(s.uuid);

        actCell.append(toggleBtn, gradeLink);

        if (isOpen) {
            const codeTr = tbody.insertRow();
            const codeTd = codeTr.insertCell();
            codeTd.colSpan = 5;
            codeTd.style.background = '#090f1a';

            const pre = document.createElement('pre');
            pre.style.cssText = 'margin:0;padding:12px;max-height:360px;overflow:auto;font-family:ui-monospace,monospace;font-size:13px;line-height:1.5;white-space:pre;color:#e2e8f0;';
            pre.textContent = s.code && s.code.trim() ? s.code : '（無程式碼內容）';
            codeTd.append(pre);
        }
    }

    table.append(tbody);
    wrap.append(table);
    root.append(wrap);
}

async function loadSubmissions() {
    const root = $('live');
    root.textContent = '載入繳交紀錄中...';
    try {
        const { data } = await Portal.request('/submissions');
        allSubmissions = Array.isArray(data) ? data : [];
        populateFilters();
        renderSubmissions();
    } catch (e) {
        root.textContent = e.message;
    }
}

$('filterStudent').addEventListener('change', renderSubmissions);
$('filterQuestion').addEventListener('change', renderSubmissions);
$('filterKeyword').addEventListener('input', renderSubmissions);
$('refreshBtn').addEventListener('click', loadSubmissions);

loadSubmissions();
