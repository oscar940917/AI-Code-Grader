// /student/submissions - Student personal submission history & full source code viewer
if (ACG.user()?.role !== 'student') {
    location.replace('/login');
}

const $ = id => document.getElementById(id);

let mySubmissions = [];
const expandedSet = new Set();

function renderList() {
    const container = $('submissionsList');
    container.replaceChildren();

    const kw = $('searchInput').value.trim().toLowerCase();
    const filtered = mySubmissions.filter(s => {
        if (!kw) return true;
        return `${s.question_title || ''} ${s.exam_title || ''} ${s.language || ''}`
            .toLowerCase()
            .includes(kw);
    });

    $('subCount').textContent = `顯示 ${filtered.length} / 共 ${mySubmissions.length} 筆`;

    if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-box';
        empty.textContent = mySubmissions.length
            ? '沒有符合搜尋條件的繳交紀錄。'
            : '您目前尚未提交任何程式碼。前往「題目檢視與程式上傳」或「線上考試專區」開始作答吧！';
        container.append(empty);
        return;
    }

    for (const s of filtered) {
        const card = document.createElement('article');
        card.className = 'sub-card';

        const head = document.createElement('div');
        head.className = 'sub-head';

        const info = document.createElement('div');
        const title = document.createElement('h2');
        title.className = 'text-lg font-bold text-slate-100';
        title.textContent = s.question_title || '未命名題目';

        const meta = document.createElement('div');
        meta.className = 'sub-meta';

        if (s.exam_title) {
            const exChip = document.createElement('span');
            exChip.className = 'meta-chip is-exam';
            exChip.textContent = `測驗：${s.exam_title}`;
            meta.append(exChip);
        }

        const langChip = document.createElement('span');
        langChip.className = 'meta-chip';
        langChip.textContent = `語言：${s.language || 'C/C++'}`;

        const timeChip = document.createElement('span');
        timeChip.className = 'meta-chip';
        timeChip.textContent = `提交時間：${ACG.formatLocalDateTime(s.created_at)}`;

        meta.append(langChip, timeChip);
        info.append(title, meta);

        const actions = document.createElement('div');
        actions.className = 'flex flex-wrap gap-2';

        const isOpen = expandedSet.has(s.uuid);
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'btn primary';
        toggleBtn.textContent = isOpen ? '收合程式碼' : '檢視完整程式碼';
        toggleBtn.onclick = () => {
            if (expandedSet.has(s.uuid)) expandedSet.delete(s.uuid);
            else expandedSet.add(s.uuid);
            renderList();
        };

        const qLink = document.createElement('a');
        qLink.className = 'btn secondary';
        qLink.textContent = '前往題目';
        qLink.href = '/questions?uuid=' + encodeURIComponent(s.question_uuid);

        actions.append(toggleBtn, qLink);
        head.append(info, actions);
        card.append(head);

        if (isOpen) {
            const pre = document.createElement('pre');
            pre.className = 'code-viewer';
            pre.textContent = s.code && s.code.trim() ? s.code : '（無程式碼內容）';
            card.append(pre);
        }

        container.append(card);
    }
}

async function loadMySubmissions() {
    const container = $('submissionsList');
    container.innerHTML = '<div class="empty-box">載入您的繳交紀錄中...</div>';
    try {
        const res = await Portal.request('/submissions');
        mySubmissions = Array.isArray(res.data) ? res.data : [];
        renderList();
    } catch (e) {
        container.innerHTML = `<div class="empty-box text-red-300">載入失敗：${ACG.esc(e.message)}</div>`;
    }
}

$('searchInput').addEventListener('input', renderList);
$('refreshBtn').addEventListener('click', loadMySubmissions);

loadMySubmissions();
