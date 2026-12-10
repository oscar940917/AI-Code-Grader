(async () => {
    try {
        if (ACG.user()?.role !== 'teacher') {
            throw Error('請先以教師身分登入');
        }
        const submissionUuid = new URLSearchParams(location.search).get('submission');
        if (!ACG.isUUID(submissionUuid)) {
            throw Error('缺少或無效的提交 UUID');
        }
        const { data: s } = await Portal.request('/submissions/' + encodeURIComponent(submissionUuid));
        const q = await Portal.question(s.question_uuid);
        const grades = typeof q.grades === 'string' ? JSON.parse(q.grades) : q.grades;
        const rubrics = grades.rules.map(x => {
            const m = x.match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
            if (!m) throw Error('無法解析規準：' + x);
            return { name: m[1], score: Number(m[2]) };
        });
        if (rubrics.reduce((a, r) => a + r.score, 0) !== Number(grades.total)) {
            throw Error('規準總分不符');
        }
        selectedSubmission = s;
        selectedQuestion = { ...q, rubrics, points: grades.total };
        studentCppCode = s.code;
        document.querySelector('header .text-sm').textContent = '學生 UUID：' + s.user_uuid + ' / ' + q.title;
        document.getElementById('rubricContainer').replaceChildren();
        for (const r of rubrics) {
            addRubricRow();
            const row = document.querySelector('.rubric-row:last-child');
            row.querySelector('.rubric-name').value = r.name;
            row.querySelector('.rubric-score').value = r.score;
        }
        document.querySelectorAll('#rubricContainer input,#rubricContainer button,[onclick="addRubricRow()"]').forEach(e => e.disabled = true);
        renderCode();
    } catch (e) {
        document.querySelector('header .text-sm').textContent = e.message;
        document.getElementById('rubricContainer').replaceChildren();
    }
})();

function confirmGrade() {
    const scores = updateTotal();
    if (!scores) return alert('請先完成評分');
    alert('目前試算總分：' + scores.reduce((a, b) => a + b, 0) + '；正式成績 API 尚未完成，未寫入資料庫。');
}
