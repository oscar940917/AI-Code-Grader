const sel = document.getElementById('questionSelect');
function setupExamSidebar() { document.body.classList.add('exam-workspace'); const side = document.getElementById('studentSidebar'); side.removeAttribute('data-acg-side'); side.replaceChildren(); const h = document.createElement('h3'); h.textContent = '考試題目'; side.append(h); exam.questions.forEach((q, i) => { const b = document.createElement('button'); b.className = 'exam-question'; b.dataset.q = i; b.onclick = () => { saveExamDraft(); qi = i; sel.value = i; loadQuestion(); }; side.append(b); }); refreshExamStatus(); document.getElementById('run-btn').hidden = true; }
function loadQuestion() { let q = exam.questions[qi]; const panel = document.querySelector('.problem-container'); panel.replaceChildren(); for (const [tag, t] of [['h3', `第 ${qi + 1} 題：${q.title}`], ['p', `配分：${q.points} 分`], ['h4', '題目描述'], ['p', q.description], ['h4', '輸入格式'], ['pre', q.input || '—'], ['h4', '輸出格式'], ['pre', q.output || '—']]) {
    const p = document.createElement(tag);
    p.textContent = t;
    panel.append(p);
} refreshExamStatus(); editor.setValue(drafts[qi] ?? ACG.latest().find(s => s.examId === exam.id && s.student === ACG.user()?.id && s.q === qi)?.code ?? ''); }
if (exam) {
    exam.questions.forEach((q, i) => sel.add(new Option(q.title, i)));
    sel.onchange = () => { if (!editor)
        return; saveExamDraft(); qi = Number(sel.value); loadQuestion(); };
    document.getElementById('run-btn').disabled = true;
    document.getElementById('run-btn').textContent = '考試模式：執行待串接';
}
else
    sel.hidden = true;
async function submitAnswer() { let u = ACG.user(); if (ACG.read(finishKey(), false) || !exam || !editor || u?.role !== 'student' || exam.status !== 'published' || !(Date.now() >= Date.parse(exam.start) && Date.now() < Date.parse(exam.end)))
    return alert('請登入學生帳號並選擇進行中的考試'); let code = editor.getValue(); if (!code.trim())
    return alert('請輸入答案'); try {
    const r = await fetch('/api/v1/exams/' + encodeURIComponent(exam.id) + '/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: qi, code }) });
    if (!r.ok)
        throw Error((await r.json()).message || '提交失敗');
}
catch (e) {
    return alert(e.message);
} let a = ACG.subs(); a.push({ id: crypto.randomUUID(), examId: exam.id, q: qi, student: u.id, code, time: new Date().toISOString() }); ACG.write('acg_submissions', a); document.getElementById('output').textContent = '本題已提交至伺服器'; refreshExamStatus(); }
