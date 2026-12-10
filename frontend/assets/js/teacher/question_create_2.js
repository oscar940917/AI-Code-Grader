const $ = id => document.getElementById(id);
$('create').onsubmit = async (e) => {
    e.preventDefault();
    try {
        const q = {
            title: $('title').value.trim(),
            description: $('desc').value,
            grades: {
                total: 0,
                rules: [],
                chapter: $('chapter').value.trim(),
                difficulty: $('difficulty').value,
                keywords: $('keywords').value.trim()
            }
        };
        const { uuid } = await Portal.request('/questions', 'POST', q);
        Portal.status('建立成功：' + uuid);
        $('view').href = '/questions?uuid=' + encodeURIComponent(uuid);
        $('view').hidden = false;
        $('view').textContent = '檢視題目';
    } catch (err) {
        Portal.status(err.message);
    }
};
