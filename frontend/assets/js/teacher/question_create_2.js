const $ = id => document.getElementById(id);
$('create').onsubmit = async (e) => { e.preventDefault(); try {
    const q = { title: $('title').value.trim(), description: $('desc').value, grades: { total: 0, rules: [], chapter: $('chapter').value.trim(), difficulty: $('difficulty').value, keywords: $('keywords').value.trim() } };
    const { id } = await Portal.request('/questions', 'POST', q);
    Portal.status('建立成功：' + id);
    $('view').href = 'question.html?id=' + id;
    $('view').hidden = false;
    $('view').textContent = '檢視題目';
}
catch (e) {
    Portal.status(e.message);
} };
