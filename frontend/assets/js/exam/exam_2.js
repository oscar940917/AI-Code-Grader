const sel = document.getElementById('questionSelect');
function loadQuestion() { let q = exam.questions[qi]; document.querySelector('.problem-container').textContent = ''; for (let t of [q.title, q.description, '輸入：' + (q.input || '—'), '輸出：' + (q.output || '—'), '配分：' + q.points]) {
    let p = document.createElement('p');
    p.textContent = t;
    document.querySelector('.problem-container').append(p);
} editor.setValue(drafts[qi] ?? ACG.latest().find(s => s.examId === exam.id && s.student === ACG.user()?.id && s.q === qi)?.code ?? ''); }
if (exam) {
    exam.questions.forEach((q, i) => sel.add(new Option(q.title, i)));
    sel.onchange = () => { if (!editor)
        return; drafts[qi] = editor.getValue(); qi = Number(sel.value); loadQuestion(); };
    document.getElementById('run-btn').disabled = true;
    document.getElementById('run-btn').textContent = '考試模式：執行待串接';
}
else
    sel.hidden = true;
function submitAnswer() { let u = ACG.user(); if (!exam || !editor || u?.role !== 'student' || exam.status !== 'published' || !(Date.now() >= Date.parse(exam.start) && Date.now() < Date.parse(exam.end)))
    return alert('請登入學生帳號並選擇進行中的考試'); let code = editor.getValue(); if (!code.trim())
    return alert('請輸入答案'); let a = ACG.subs(); a.push({ id: crypto.randomUUID(), examId: exam.id, q: qi, student: u.id, code, time: new Date().toISOString() }); ACG.write('acg_submissions', a); document.getElementById('output').textContent = '本題已提交（本機展示）'; }
