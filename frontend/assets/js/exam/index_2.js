const sel = document.getElementById('questionSelect');
function setupExamSidebar() { document.body.classList.add('exam-workspace'); const side = document.getElementById('studentSidebar'); side.removeAttribute('data-acg-side'); side.replaceChildren(); const h = document.createElement('h3'); h.textContent = '考試題目'; side.append(h); exam.questions.forEach((q, i) => { const b = document.createElement('button'); b.className = 'exam-question'; b.dataset.q = i; b.onclick = () => { saveExamDraft(); qi = i; sel.value = i; loadQuestion(); }; side.append(b); }); refreshExamStatus(); document.getElementById('run-btn').hidden = true; }
function loadQuestion() {
    let q = exam.questions[qi];
    const panel = document.querySelector('.problem-container');
    panel.replaceChildren();

    const h3 = document.createElement('h3');
    h3.textContent = `第 ${qi + 1} 題：${q.title}`;
    const ptsP = document.createElement('p');
    ptsP.textContent = `配分：${q.points} 分`;
    const descHead = document.createElement('h4');
    descHead.textContent = '題目描述';
    const renderer = window.ACGQuestionRenderer || window.QuestionRenderer;
    const descBox = document.createElement('div');
    descBox.className = 'acg-q-rendered';
    if (renderer) {
        renderer.render(descBox, q.description);
    } else {
        descBox.textContent = q.description || '';
    }
    panel.append(h3, ptsP, descHead, descBox);

    if (q.input && String(q.input).trim()) {
        const inHead = document.createElement('h4');
        inHead.textContent = '輸入格式';
        const inBox = document.createElement('div');
        inBox.className = 'acg-q-rendered';
        if (renderer) {
            renderer.render(inBox, q.input);
        } else {
            const inPre = document.createElement('pre');
            inPre.textContent = q.input;
            inBox.append(inPre);
        }
        panel.append(inHead, inBox);
    }
    if (q.output && String(q.output).trim()) {
        const outHead = document.createElement('h4');
        outHead.textContent = '輸出格式';
        const outBox = document.createElement('div');
        outBox.className = 'acg-q-rendered';
        if (renderer) {
            renderer.render(outBox, q.output);
        } else {
            const outPre = document.createElement('pre');
            outPre.textContent = q.output;
            outBox.append(outPre);
        }
        panel.append(outHead, outBox);
    }

    refreshExamStatus();
    editor.setValue(drafts[qi] ?? ACG.latest().find(s => s.examUuid === exam.uuid && s.student === ACG.user()?.uuid && s.q === qi)?.code ?? '');
}
if (exam) {
    exam.questions.forEach((q, i) => sel.add(new Option(q.title, i)));
    sel.onchange = () => { if (!editor)
        return; saveExamDraft(); qi = Number(sel.value); loadQuestion(); };
    document.getElementById('run-btn').disabled = true;
    document.getElementById('run-btn').textContent = '考試模式：執行待串接';
}
else
    sel.hidden = true;
async function submitAnswer() { let u = ACG.user(); if (ACG.read(finishKey(), false) || !exam || !editor || u?.role !== 'student' || exam.status !== 'published' || ACG.getExamPhase(exam) !== 'active')
    return alert('請登入學生帳號並選擇進行中的考試'); let code = editor.getValue(); if (!code.trim())
    return alert('請輸入答案'); try {
    const r = await fetch('/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/answer', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: qi, code }) });
    if (!r.ok)
        throw Error((await r.json()).message || '提交失敗');
}
catch (e) {
    return alert(e.message);
} let a = ACG.subs(); a.push({ uuid: crypto.randomUUID(), examUuid: exam.uuid, q: qi, student: u.uuid, code, time: new Date().toISOString() }); ACG.write('acg_submissions', a); document.getElementById('output').textContent = '本題已提交至伺服器'; refreshExamStatus(); }
