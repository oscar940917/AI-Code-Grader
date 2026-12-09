const $ = id => document.getElementById(id);
let data = [];
function render() { const rows = data.filter(q => (!$('chapter').value || q.grades?.chapter === $('chapter').value) && (!$('difficulty').value || q.grades?.difficulty === $('difficulty').value) && [q.title, q.description, q.grades?.keywords].join(' ').toLowerCase().includes($('keyword').value.toLowerCase())); $('pick').replaceChildren(new Option('請選擇題目', '')); $('list').replaceChildren(); $('count').textContent = `共 ${rows.length} 道題目`; for (const q of rows) {
    $('pick').add(new Option(q.title, q.id));
    const tr = $('list').insertRow();
    for (const v of [q.id, q.title, q.grades?.chapter || '未分類', q.grades?.difficulty || '未設定', q.grades?.keywords || '—'])
        tr.insertCell().textContent = v;
    const a = document.createElement('a');
    a.href = 'question.html?id=' + encodeURIComponent(q.id);
    a.textContent = '檢視';
    tr.insertCell().append(a);
} }
for (const k of ['chapter', 'difficulty', 'keyword'])
    $(k).oninput = render;
$('pick').onchange = () => { if ($('pick').value)
    location.href = 'question.html?id=' + encodeURIComponent($('pick').value); };
if (ACG.user()?.role !== 'teacher')
    location.replace('Login Interface.html');
else
    Portal.request('/questions').then(r => { data = r.data.map(q => ({ ...q, grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades })); for (const c of new Set(data.map(q => q.grades?.chapter).filter(Boolean)))
        $('chapter').add(new Option(c, c)); render(); }).catch(e => $('status').textContent = e.message);
