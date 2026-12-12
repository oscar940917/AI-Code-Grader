const sel = document.getElementById('questionSelect');
function loadQuestion() {
    let q = exam.questions[qi];
    const panel = document.querySelector('.problem-container');
    panel.replaceChildren();

    const h3 = document.createElement('h3');
    h3.textContent = q.title;
    const ptsP = document.createElement('p');
    ptsP.textContent = '配分：' + q.points;
    const descBox = document.createElement('div');
    descBox.className = 'acg-q-rendered';
    if (window.QuestionRenderer) {
        window.QuestionRenderer.render(descBox, q.description);
    } else {
        descBox.textContent = q.description || '';
    }
    panel.append(h3, ptsP, descBox);

    if (q.input && String(q.input).trim()) {
        const pIn = document.createElement('pre');
        pIn.textContent = '輸入：\n' + q.input;
        panel.append(pIn);
    }
    if (q.output && String(q.output).trim()) {
        const pOut = document.createElement('pre');
        pOut.textContent = '輸出：\n' + q.output;
        panel.append(pOut);
    }

    editor.setValue(drafts[qi] ?? ACG.latest().find(s => s.examUuid === exam.uuid && s.student === ACG.user()?.uuid && s.q === qi)?.code ?? '');
}
if (exam) {
    exam.questions.forEach((q, i) => sel.add(new Option(q.title, i)));
    sel.onchange = () => { if (!editor)
        return; drafts[qi] = editor.getValue(); qi = Number(sel.value); loadQuestion(); };
    document.getElementById('run-btn').disabled = true;
    document.getElementById('run-btn').textContent = '考試模式：執行待串接';
}
else
    sel.hidden = true;
function submitAnswer() { let u = ACG.user(); if (!exam || !editor || u?.role !== 'student' || exam.status !== 'published' || ACG.getExamPhase(exam) !== 'active')
    return alert('請登入學生帳號並選擇進行中的考試'); let code = editor.getValue(); if (!code.trim())
    return alert('請輸入答案'); let a = ACG.subs(); a.push({ uuid: crypto.randomUUID(), examUuid: exam.uuid, q: qi, student: u.uuid, code, time: new Date().toISOString() }); ACG.write('acg_submissions', a); document.getElementById('output').textContent = '本題已提交（本機展示）'; }
