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
                let actionHtml = '<span class="inline-block mt-2 text-sm text-slate-400">尚未設定時間</span>';
                if (phase === 'active') {
                    actionHtml = `<div class="mt-4"><a class="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white font-bold text-base tracking-wide shadow-lg shadow-indigo-600/35 transition-all duration-150" href="${ACG.esc(ACG.link('/student/exam/entry', 'exam', e.uuid))}">▶ 開始考試</a></div>`;
                } else if (phase === 'upcoming') {
                    actionHtml = '<span class="inline-flex items-center mt-3 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">尚未開始</span>';
                } else if (phase === 'ended') {
                    actionHtml = '<span class="inline-flex items-center mt-3 px-3 py-1 rounded-full text-xs font-semibold bg-slate-700/60 text-slate-300 border border-slate-600">已結束</span>';
                }
                return `<div class="bg-slate-800 border border-slate-700 p-5 rounded-xl mb-4"><div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-bold text-lg text-slate-100">${ACG.esc(e.title)}</h3><span class="text-xs text-slate-400">${(e.questions || []).length} 題</span></div><p class="text-sm text-slate-300 mt-1.5">${ACG.esc(startText)} ～ ${ACG.esc(endText)}</p>${actionHtml}</div>`;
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
