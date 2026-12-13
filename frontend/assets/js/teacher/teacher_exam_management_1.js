const $ = id => document.getElementById(id);
const read = (k, d) => {
    try {
        return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
        return d;
    }
};
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[c]));

let serverExams = [];
const exams = () => serverExams;

function formatExamTime(isoStr) {
    return ACG.formatLocalDateTime(isoStr);
}

function getExamStatusBadge(exam) {
    if (exam.status === 'draft') {
        return { label: '草稿', cls: 'exam-status-draft' };
    }
    const phase = ACG.getExamPhase(exam);
    if (phase === 'upcoming') {
        return { label: '尚未開始', cls: 'exam-status-upcoming' };
    }
    if (phase === 'active') {
        return { label: '進行中', cls: 'exam-status-active' };
    }
    if (phase === 'ended') {
        return { label: '已結束', cls: 'exam-status-ended' };
    }
    return { label: '已發布', cls: 'exam-status-published' };
}

function render() {
    const kw = $('search').value.trim().toLowerCase();
    const filterVal = $('filter').value;

    $('list').innerHTML = exams()
        .filter(e => {
            const titleText = String(e.title || '').toLowerCase();
            const descText = String(e.description ?? e.desc ?? '').toLowerCase();
            return (titleText.includes(kw) || descText.includes(kw))
                && (!filterVal || e.status === filterVal);
        })
        .map(e => {
            const st = getExamStatusBadge(e);
            const descText = String(e.description ?? e.desc ?? '').trim();
            const descHtml = descText
                ? `<div class="exam-title-desc">${esc(descText)}</div>`
                : '';
            const actionsHtml = e.status === 'draft'
                ? `<a class="btn exam-action-btn" href="/teacher/exam/create?uuid=${encodeURIComponent(e.uuid)}">編輯 / 發布</a>`
                : `<a class="btn exam-action-btn" href="/exam/statistics?exam=${encodeURIComponent(e.uuid)}">成績統計與複核</a>`
                    + `<a class="btn secondary exam-action-btn" href="/teacher/ai/review?exam=${encodeURIComponent(e.uuid)}">AI 評斷</a>`;
            return (
                `<tr>`
                + `<td class="exam-title-cell"><div class="exam-title-main">${esc(e.title)}</div>${descHtml}</td>`
                + `<td class="exam-count-cell">${e.questions.length}</td>`
                + `<td><span class="exam-status-badge ${st.cls}">${st.label}</span></td>`
                + `<td><div class="exam-time-stack">`
                + `<span class="exam-time-line">開始：${esc(formatExamTime(e.start))}</span>`
                + `<span class="exam-time-line">結束：${esc(formatExamTime(e.end))}</span>`
                + `</div></td>`
                + `<td><div class="exam-actions-cell">${actionsHtml}</div></td>`
                + `</tr>`
            );
        })
        .join('') || '<tr><td colspan="5" class="exam-empty-row">沒有符合的考試</td></tr>';
}

Portal.request('/exams')
    .then(r => {
        serverExams = r.data;
        render();
    })
    .catch(e => {
        $('list').textContent = e.message;
    });
