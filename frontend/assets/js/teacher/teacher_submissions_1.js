(async () => { const root = document.getElementById('live'); try {
    if (ACG.user()?.role !== 'teacher')
        throw Error('請先以教師身分登入');
    const { data } = await Portal.request('/submissions');
    root.innerHTML = '<div class="overflow-x-auto"><table><thead><tr><th>編號</th><th>學生</th><th>題目</th><th>時間</th><th>操作</th></tr></thead><tbody></tbody></table></div><pre class="mt-4 whitespace-pre-wrap" id="preview"></pre>';
    const body = root.querySelector('tbody');
    for (const s of data) {
        const row = body.insertRow();
        for (const x of [s.id, s.username, s.question_id + ' / ' + s.question_title, new Date(s.created_at).toLocaleString()])
            row.insertCell().textContent = x;
        const cell = row.insertCell();
        const b = document.createElement('button');
        b.textContent = '查看程式碼';
        b.onclick = async () => { try {
            const r = await Portal.request('/submissions/' + s.id);
            document.getElementById('preview').textContent = r.data.code;
        }
        catch (e) {
            document.getElementById('preview').textContent = e.message;
        } };
        const a = document.createElement('a');
        a.className = 'btn ml-2';
        a.textContent = '開始批改';
        a.href = 'teacher_grading.html?submission=' + encodeURIComponent(s.id);
        cell.append(b, a);
    }
    if (!data.length)
        root.textContent = '尚無提交紀錄';
}
catch (e) {
    root.textContent = e.message;
} })();
