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
const exams = () => read('acg_exams', []);
const rows = [{ name: '學生 A', id: 'S001', exam: 'C++ 程式設計期中考', time: '10:20', done: 1, ai: 82, final: 85 }, { name: '學生 B', id: 'S002', exam: 'C++ 程式設計期中考', time: '10:35', done: 1, ai: 72, final: 75 }, { name: '學生 C', id: 'S003', exam: 'C++ 程式設計期中考', time: '10:42', done: 1, ai: null, final: null }];
let id = new URLSearchParams(location.search).get('id');
let old = null;
if (old?.status === 'published') {
    alert('已發布考試不可編輯');
    location.href = 'teacher_exam_management.html';
}
let qs = old?.questions ?? [];
for (const k of ['title', 'desc', 'start', 'end'])
    $(k).value = old?.[k] ?? '';
function updateTotal() { $("examTotal").textContent = "考試總分：" + qs.reduce((a, q) => a + (Number(q.points) || 0), 0) + " 分"; }
function render() { updateTotal(); $('questions').innerHTML = qs.map((q, i) => `<section class="panel"><h2>第 ${i + 1} 題</h2>${['title', 'description', 'input', 'output', 'points', 'chapter', 'difficulty', 'keywords'].map((k, j) => `<label>${['題目名稱', '題目敘述', '輸入格式', '輸出格式', '配分', '章節', '難度', '關鍵字'][j]}</label><input value="${esc(q[k])}" onchange="qs[${i}].${k}=this.value;updateTotal()" ${k === 'points' ? 'type="number" min="1"' : ''}>`).join('')}<h3 class="mt-4 font-bold">評分規準</h3>${q.rubrics.map((r, j) => `<div class="flex gap-2 my-2"><input placeholder="規準" value="${esc(r.name)}" onchange="qs[${i}].rubrics[${j}].name=this.value"><input type="number" min="1" value="${esc(r.score)}" onchange="qs[${i}].rubrics[${j}].score=this.value"><button class="danger" onclick="qs[${i}].rubrics.splice(${j},1);render()">刪除</button></div>`).join('')}<button class="secondary" onclick="qs[${i}].rubrics.push({name:'',score:10});render()">＋ 規準</button><h3 class="mt-4 font-bold">測試案例</h3>${(q.tests || []).map((t, j) => `<div class="flex gap-2 my-2"><textarea placeholder="輸入" onchange="qs[${i}].tests[${j}].input=this.value">${esc(t.input)}</textarea><textarea placeholder="預期輸出" onchange="qs[${i}].tests[${j}].output=this.value">${esc(t.output)}</textarea><button class="danger" onclick="qs[${i}].tests.splice(${j},1);render()">刪除</button></div>`).join('')}<button class="secondary" onclick="(qs[${i}].tests??=[]).push({input:'',output:''});render()">＋ 測資</button> <button class="secondary" onclick="qs.splice(${i}+1,0,JSON.parse(JSON.stringify(qs[${i}])));render()">複製題目</button> <button class="secondary" onclick="applyTemplate(${i})">套用規準範本</button> <button class="danger" onclick="qs.splice(${i},1);render()">刪除題目</button></section>`).join(''); }
function applyTemplate(i) { if (!confirm("以通用規準取代目前規準？"))
    return; const p = Number(qs[i].points); if (!Number.isInteger(p) || p < 10)
    return alert("配分須為至少 10 的整數"); const a = Math.floor(p * .2), b = Math.floor(p * .4), c = Math.floor(p * .2); qs[i].rubrics = [{ name: "輸入處理", score: a }, { name: "程式邏輯", score: b }, { name: "輸出格式", score: c }, { name: "程式品質", score: p - a - b - c }]; render(); }
function add() { qs.push({ title: '', description: '', points: 100, rubrics: [], tests: [] }); render(); }
async function store(pub) { let x = { id: id || crypto.randomUUID(), title: $('title').value.trim(), desc: $('desc').value, start: $('start').value, end: $('end').value, questions: qs, status: pub ? 'published' : 'draft' }; if (!x.title)
    return $('msg').textContent = '請輸入考試名稱'; if (pub && (!x.start || !x.end || x.end <= x.start || !qs.length || qs.some(q => !q.title.trim() || !q.description.trim() || !(+q.points > 0) || !q.rubrics.length || q.rubrics.some(r => !r.name.trim() || !(+r.score > 0)) || q.rubrics.reduce((a, r) => a + Number(r.score), 0) !== Number(q.points))))
    return $('msg').textContent = '請檢查時間、題目與規準配分總和'; try {
    x.mode = $('mode').value;
    x.threshold = Number($('threshold').value);
    await Portal.request('/exams', 'POST', x);
    location.href = 'teacher_exam_management.html';
}
catch (e) {
    $('msg').textContent = e.message;
} }
render();
if (id)
    Portal.request('/exams/' + encodeURIComponent(id)).then(r => { old = r.data; if (old.status === 'published')
        return location.replace('teacher_exam_management.html'); qs = old.questions; for (const k of ['title', 'desc', 'start', 'end', 'mode', 'threshold'])
        $(k).value = old[k] ?? ''; render(); }).catch(e => $('msg').textContent = e.message);
