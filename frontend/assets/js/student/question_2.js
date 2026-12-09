let loaded = null;
const $ = id => document.getElementById(id);
async function load() { loaded = null; $('send').disabled = true; $('title').textContent = '載入中'; $('description').textContent = ''; $('rubrics').textContent = ''; try {
    const id = Number($('qid').value);
    if (!Number.isSafeInteger(id) || id < 1)
        throw Error('題目 ID 無效');
    const q = await Portal.question(id);
    let g = q.grades;
    if (typeof g === 'string')
        g = JSON.parse(g);
    $('title').textContent = q.title;
    $('description').textContent = q.description;
    $('rubrics').textContent = (g?.rules || []).join('\n');
    loaded = id;
    $('send').disabled = current?.role === 'teacher';
    Portal.status('題目已載入');
}
catch (e) {
    $('title').textContent = '載入失敗';
    Portal.status(e.message);
} }
$('lookup').onsubmit = e => { e.preventDefault(); load(); };
$('qid').oninput = () => { loaded = null; $('send').disabled = true; };
$('file').onchange = async () => { const f = $('file').files[0]; if (!f)
    return; if (f.size > 1024 * 1024)
    return Portal.status('檔案不得超過 1 MB'); $('code').value = await f.text(); };
$('submit').onsubmit = async (e) => { e.preventDefault(); if (current?.role === 'teacher' || !loaded || !$('code').value.trim() || !confirm('確認提交？'))
    return; $('send').disabled = true; try {
    const payload = { question_id: loaded, language: $('lang').value, code: $('code').value };
    if (Portal.demo) {
        ACG.write('acg_portal_submissions', [...ACG.read('acg_portal_submissions'), payload]);
        Portal.status('本機展示：已暫存，未送伺服器');
    }
    else {
        const d = await Portal.request('/submissions', 'POST', payload);
        Portal.status('提交成功，ID：' + d.id);
    }
}
catch (e) {
    Portal.status(e.message);
}
finally {
    $('send').disabled = !loaded || current?.role === 'teacher';
} };
if (current?.role === 'teacher')
    $('submit').hidden = true;
const id = new URLSearchParams(location.search).get('id');
if (id) {
    $('qid').value = id;
    load();
}
