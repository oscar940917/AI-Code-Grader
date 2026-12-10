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

function render() {
    $('list').innerHTML = exams()
        .filter(e => e.title.includes($('search').value) && (!$('filter').value || e.status === $('filter').value))
        .map(e => `<tr><td>${esc(e.title)}</td><td>${e.questions.length}</td><td>${e.status === 'draft' ? '草稿' : '已發布'}</td><td>${esc(formatExamTime(e.start))} ~ ${esc(formatExamTime(e.end))}</td><td class="flex flex-wrap gap-2">${e.status === 'draft' ? `<a class="btn" href="/teacher/exam/create?uuid=${encodeURIComponent(e.uuid)}">編輯 / 發布</a>` : `<a class="btn" href="/exam/statistics?exam=${encodeURIComponent(e.uuid)}">成績統計與複核</a><a class="btn secondary" href="/teacher/ai/review?exam=${encodeURIComponent(e.uuid)}">AI 評斷</a>`}</td></tr>`)
        .join('') || '<tr><td colspan="5">沒有符合的考試</td></tr>';
}

Portal.request('/exams')
    .then(r => {
        serverExams = r.data;
        render();
    })
    .catch(e => {
        $('list').textContent = e.message;
    });
