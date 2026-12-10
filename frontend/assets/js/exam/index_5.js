const draftKey = () => "acg_draft:" + JSON.stringify([ACG.user()?.uuid, exam?.uuid]);
const finishKey = () => "acg_finished:" + JSON.stringify([ACG.user()?.uuid, exam?.uuid]);
function saveExamDraft() { if (!exam || !editor || ACG.user()?.role !== 'student')
    return; drafts[qi] = editor.getValue(); refreshExamStatus(); try {
    ACG.write(draftKey(), drafts);
    document.getElementById('draftStatus').textContent = '草稿已儲存（本機） ' + new Date().toLocaleTimeString();
}
catch (e) {
    document.getElementById('draftStatus').textContent = '草稿儲存失敗';
} }
function submittedQuestions() { return new Set(ACG.latest().filter(s => s.examUuid === exam.uuid && s.student === ACG.user()?.uuid).map(s => s.q)); }
function refreshExamStatus() { if (!exam)
    return; const done = submittedQuestions(); Array.from(sel.options).forEach((o, i) => o.textContent = (done.has(i) ? '✓ ' : '○ ') + exam.questions[i].title); document.querySelectorAll('.exam-question').forEach(b => { const i = Number(b.dataset.q); b.textContent = `第 ${i + 1} 題 · ${done.has(i) ? '已儲存' : drafts[i]?.trim() ? '作答中' : '未作答'}`; b.classList.toggle('current', i === qi); }); }
function tickExam() { if (!exam || !editor)
    return; const nowMs = Date.now(); const startMs = ACG.parseUtcMs(exam.start); const endMs = ACG.parseUtcMs(exam.end); const remaining = Number.isFinite(endMs) ? Math.max(0, Math.ceil((endMs - nowMs) / 1000)) : 0; const notStarted = Number.isFinite(startMs) && nowMs < startMs; const closed = ACG.read(finishKey(), false) || exam.status !== 'published' || notStarted || !remaining || ACG.user()?.role !== 'student'; document.getElementById('examClock').textContent = notStarted ? '尚未開始' : '剩餘 ' + Math.floor(remaining / 3600) + ':' + String(Math.floor(remaining / 60) % 60).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0'); editor.updateOptions({ readOnly: !!closed }); document.querySelector('[onclick="submitAnswer()"]').disabled = !!closed; document.getElementById('finishLocal').disabled = !!closed; }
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
                const saved = await fetch('/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/answer', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: i, code: drafts[i] }) });
                if (!saved.ok)
                    throw Error('第 ' + (i + 1) + ' 題儲存失敗，尚未繳卷');
            }
            const r = await fetch('/api/v1/exams/' + encodeURIComponent(exam.uuid) + '/finish', { method: 'POST', credentials: 'include' });
            if (!r.ok)
                throw Error((await r.json()).message);
            ACG.write(finishKey(), true);
            tickExam();
            location.href = '/exam/statistics?exam=' + encodeURIComponent(exam.uuid);
        }
        catch (e) {
            alert(e.message);
            b.disabled = false;
        }
    } };
    setInterval(tickExam, 1000);
}
