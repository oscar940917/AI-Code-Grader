const $ = id => document.getElementById(id);
let data = [];

function render() {
    const rows = data.filter(q =>
        (!$('chapter').value || q.grades?.chapter === $('chapter').value)
        && (!$('difficulty').value || q.grades?.difficulty === $('difficulty').value)
        && [q.title, q.description, q.grades?.keywords]
            .join(' ')
            .toLowerCase()
            .includes($('keyword').value.toLowerCase())
    );
    $('pick').replaceChildren(new Option('請選擇題目', ''));
    $('list').replaceChildren();
    $('count').textContent = `共 ${rows.length} 道題目`;

    for (const q of rows) {
        $('pick').add(new Option(q.title, q.uuid));
        const tr = $('list').insertRow();
        for (const v of [
            q.uuid,
            q.title,
            q.grades?.chapter || '未分類',
            q.grades?.difficulty || '未設定',
            q.grades?.keywords || '—'
        ]) {
            tr.insertCell().textContent = v;
        }
        const actions = document.createElement('div');
        actions.style.display = 'flex';
        actions.style.flexWrap = 'wrap';
        actions.style.alignItems = 'center';
        actions.style.gap = '10px';

        const a = document.createElement('a');
        a.href = '/questions?uuid=' + encodeURIComponent(q.uuid);
        a.textContent = '檢視';

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.textContent = '下載 JSON';
        dlBtn.style.padding = '5px 10px';
        dlBtn.style.margin = '0';
        dlBtn.style.fontSize = '13px';
        dlBtn.style.background = '#334155';
        dlBtn.style.border = '1px solid #475569';
        dlBtn.onclick = () => {
            try {
                const { filename } = QuestionJson.download(q);
                $('status').textContent = `已下載題目 JSON：${filename}`;
            } catch (err) {
                $('status').textContent = `下載失敗：${err.message}`;
            }
        };

        actions.append(a, dlBtn);
        tr.insertCell().append(actions);
    }
}

for (const k of ['chapter', 'difficulty', 'keyword']) {
    $(k).oninput = render;
}
$('pick').onchange = () => {
    if ($('pick').value) {
        location.href = '/questions?uuid=' + encodeURIComponent($('pick').value);
    }
};

if (!['teacher', 'admin'].includes(ACG.user()?.role)) {
    location.replace('/login');
} else {
    Portal.request('/questions')
        .then(r => {
            data = r.data.map(q => ({
                ...q,
                grades: typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades
            }));
            for (const c of new Set(data.map(q => q.grades?.chapter).filter(Boolean))) {
                $('chapter').add(new Option(c, c));
            }
            render();
        })
        .catch(e => {
            $('status').textContent = e.message;
        });
}
