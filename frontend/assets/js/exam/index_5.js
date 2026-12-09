const draftKey = () => "acg_draft:" + JSON.stringify([ACG.user()?.id, exam?.id]);
const finishKey = () => "acg_finished:" + JSON.stringify([ACG.user()?.id, exam?.id]);
function saveExamDraft() { if (!exam || !editor || ACG.user()?.role !== 'student')
    return; drafts[qi] = editor.getValue(); refreshExamStatus(); try {
    ACG.write(draftKey(), drafts);
    document.getElementById('draftStatus').textContent = '草稿已儲存（本機） ' + new Date().toLocaleTimeString();
}
catch (e) {
    document.getElementById('draftStatus').textContent = '草稿儲存失敗';
} }
function submittedQuestions() { return new Set(ACG.latest().filter(s => s.examId === exam.id && s.student === ACG.user()?.id).map(s => s.q)); }
function refreshExamStatus() { if (!exam)
    return; const done = submittedQuestions(); Array.from(sel.options).forEach((o, i) => o.textContent = (done.has(i) ? '✓ ' : '○ ') + exam.questions[i].title); document.querySelectorAll('.exam-question').forEach(b => { const i = Number(b.dataset.q); b.textContent = `第 ${i + 1} 題 · ${done.has(i) ? '已儲存' : drafts[i]?.trim() ? '作答中' : '未作答'}`; b.classList.toggle('current', i === qi); }); }
function tickExam() { if (!exam || !editor)
    return; const remaining = Math.max(0, Math.ceil((Date.parse(exam.end) - Date.now()) / 1000)); const closed = ACG.read(finishKey(), false) || exam.status !== 'published' || Date.now() < Date.parse(exam.start) || !remaining || ACG.user()?.role !== 'student'; document.getElementById('examClock').textContent = '剩餘 ' + Math.floor(remaining / 3600) + ':' + String(Math.floor(remaining / 60) % 60).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0'); editor.updateOptions({ readOnly: !!closed }); document.querySelector('[onclick="submitAnswer()"]').disabled = !!closed; document.getElementById('finishLocal').disabled = !!closed; }
if (exam) {
    refreshExamStatus();
    const b = document.getElementById('finishLocal');
    b.hidden = false;
    b.onclick = async () => { saveExamDraft(); const missing = exam.questions.filter((q, i) => !drafts[i]?.trim()).length; if (confirm('尚有 ' + missing + ' 題空白。將儲存所有草稿並正式繳卷，確認？')) {
        b.disabled = true;
        try {
            for (let i = 0; i < exam.questions.length; i++) {
                if (!(i in drafts))
                    continue;
                const saved = await fetch('/api/v1/exams/' + encodeURIComponent(exam.id) + '/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: i, code: drafts[i] }) });
                if (!saved.ok)
                    throw Error('第 ' + (i + 1) + ' 題儲存失敗，尚未繳卷');
            }
            const r = await fetch('/api/v1/exams/' + encodeURIComponent(exam.id) + '/finish', { method: 'POST' });
            if (!r.ok)
                throw Error((await r.json()).message);
            ACG.write(finishKey(), true);
            tickExam();
            location.href = 'exam_statistics.html?exam=' + encodeURIComponent(exam.id);
        }
        catch (e) {
            alert(e.message);
            b.disabled = false;
        }
    } };
    setInterval(tickExam, 1000);
}
