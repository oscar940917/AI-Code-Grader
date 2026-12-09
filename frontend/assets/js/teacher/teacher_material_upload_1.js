(() => { if (ACG.user()?.role !== 'teacher') {
    location.replace('Login Interface.html');
    return;
} const $ = id => document.getElementById(id); let files = [], busy = false; function draw() { $('queue').replaceChildren(); for (const f of files) {
    const li = document.createElement('li');
    li.textContent = f.name + ' · ' + Math.ceil(f.size / 1024) + ' KB';
    $('queue').append(li);
} $('send').disabled = busy || !files.length; } function select(list) { if (busy)
    return; files = Array.from(list); draw(); } $('files').onchange = e => select(e.target.files); $('drop').ondragover = e => e.preventDefault(); $('drop').ondrop = e => { e.preventDefault(); select(e.dataTransfer.files); }; $('send').onclick = async () => { if (busy)
    return; busy = true; draw(); $('files').disabled = true; const failed = [], messages = []; for (const f of files) {
    try {
        if (!/\.(pdf|pptx|docx|txt|cpp)$/i.test(f.name) || f.size > 20 * 1024 * 1024 || !f.size)
            throw Error('格式或大小不符合限制');
        $('status').textContent = '正在上傳 ' + f.name;
        const r = await fetch('/api/v1/materials?filename=' + encodeURIComponent(f.name), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f, credentials: 'include' });
        if (!r.ok)
            throw Error('HTTP ' + r.status);
        messages.push(f.name + '：成功');
    }
    catch (e) {
        failed.push(f);
        messages.push(f.name + '：' + e.message);
    }
} files = failed; busy = false; $('files').disabled = false; $('files').value = ''; draw(); $('status').textContent = messages.join('\n'); if (!failed.length)
    location.href = 'teacher_dashboard.html#materials'; }; })();
