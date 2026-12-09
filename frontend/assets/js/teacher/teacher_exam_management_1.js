const $ = id => document.getElementById(id);
const read = (k, d) => { try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
}
catch {
    return d;
} };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const demo = [{ id: 'demo', title: 'C++ 程式設計期中考', status: 'published', start: '2026-11-01T09:00', end: '2026-11-01T11:00', questions: [{ title: '判斷質數', description: '輸入整數並判斷是否為質數', points: 100, rubrics: [{ name: '正確性', score: 60 }, { name: '效率', score: 40 }], tests: [] }] }];
let serverExams = [];
const exams = () => serverExams;
const rows = [{ name: '學生 A', id: 'S001', exam: 'C++ 程式設計期中考', time: '10:20', done: 1, ai: 82, final: 85 }, { name: '學生 B', id: 'S002', exam: 'C++ 程式設計期中考', time: '10:35', done: 1, ai: 72, final: 75 }, { name: '學生 C', id: 'S003', exam: 'C++ 程式設計期中考', time: '10:42', done: 1, ai: null, final: null }];
function render() { $('list').innerHTML = exams().filter(e => e.title.includes($('search').value) && (!$('filter').value || e.status === $('filter').value)).map(e => `<tr><td>${esc(e.title)}</td><td>${e.questions.length}</td><td>${e.status === 'draft' ? '草稿' : '已發布'}</td><td>${esc(e.start)} ~ ${esc(e.end)}</td><td>${e.status === 'draft' ? `<a class="btn" href="teacher_create_exam.html?id=${encodeURIComponent(e.id)}">編輯 / 發布</a>` : `<a class="btn" href="exam_statistics.html?exam=${encodeURIComponent(e.id)}">成績統計與複核</a>`}</td></tr>`).join('') || '<tr><td colspan="5">沒有符合的考試</td></tr>'; }
Portal.request('/exams').then(r => { serverExams = r.data; render(); }).catch(e => $('list').textContent = e.message);
