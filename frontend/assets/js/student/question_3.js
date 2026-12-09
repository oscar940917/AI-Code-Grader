Portal.request('/questions').then(r => { const data = r.data.map(q => ({ ...q, grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades })); for (const c of new Set(data.map(q => q.grades?.chapter).filter(Boolean)))
    $('chapter').add(new Option(c, c)); function filter() { const p = $('pick'); p.replaceChildren(new Option('請選擇', '')); for (const q of data.filter(q => (!$('chapter').value || q.grades?.chapter === $('chapter').value) && (!$('difficulty').value || q.grades?.difficulty === $('difficulty').value) && [q.title, q.description, q.grades?.keywords].join(' ').toLowerCase().includes($('keyword').value.toLowerCase())))
    p.add(new Option(q.title, q.id)); } for (const k of ['chapter', 'difficulty', 'keyword'])
    $(k).oninput = filter; $('pick').onchange = () => { if ($('pick').value) {
    $('qid').value = $('pick').value;
    load();
} }; filter(); }).catch(e => Portal.status(e.message));
