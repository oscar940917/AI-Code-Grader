fetch('/api/v1/exams', { credentials: 'include' })
    .then(r => {
        if (!r.ok) throw Error('考試載入失敗');
        return r.json();
    })
    .then(r => {
        document.getElementById('liveExams').innerHTML = r.data
            .filter(e => e.status === 'published')
            .map(e => {
                const startText = ACG.formatLocalDateTime(e.start);
                const endText = ACG.formatLocalDateTime(e.end);
                const phase = ACG.getExamPhase(e);
                let actionHtml = '<span class="text-slate-400">尚未設定時間</span>';
                if (phase === 'active') {
                    actionHtml = `<a class="text-indigo-400 font-semibold hover:underline" href="${ACG.esc(ACG.link('/student/exam/entry', 'exam', e.uuid))}">開始考試（進行中）</a>`;
                } else if (phase === 'upcoming') {
                    actionHtml = '<span class="text-amber-300">尚未開始</span>';
                } else if (phase === 'ended') {
                    actionHtml = '<span class="text-slate-400">已結束</span>';
                }
                return `<div class="bg-slate-800 p-5 rounded-xl mb-3"><h3 class="font-bold text-lg">${ACG.esc(e.title)}</h3><p class="text-sm text-slate-300 my-1">${ACG.esc(startText)} ～ ${ACG.esc(endText)}</p>${actionHtml}</div>`;
            })
            .join('') || '尚無已發布考試';
    })
    .catch(e => document.getElementById('liveExams').textContent = e.message);

function hashTab() {
    let t = location.hash.slice(1);
    if (t === 'materials') {
        location.replace('/student/materials');
        return;
    }
    switchTab(t === 'exam' ? 'exam' : 'practice');
}
hashTab();
addEventListener('hashchange', hashTab);
