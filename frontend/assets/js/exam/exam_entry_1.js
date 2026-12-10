const examUuid = new URLSearchParams(location.search).get('exam');
Portal.request('/exams/' + encodeURIComponent(examUuid))
    .then(r => {
        if (r.status !== 'draft') {
            return location.replace('/exam/statistics?exam=' + encodeURIComponent(examUuid));
        }
        sessionStorage.setItem('acg_live_exam', JSON.stringify(r.data));
        const u = ACG.user();
        const key = 'acg_draft:' + JSON.stringify([u?.uuid, examUuid]);
        ACG.write(key, { ...r.answers, ...ACG.read(key, {}) });
        ACG.write('acg_finished:' + JSON.stringify([u?.uuid, examUuid]), false);
        location.replace('/student/exam?exam=' + encodeURIComponent(examUuid));
    })
    .catch(e => {
        document.getElementById('msg').textContent = e.message;
    });
