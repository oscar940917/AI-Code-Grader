fetch('/api/v1/exams').then(r => { if (!r.ok)
    throw Error('考試載入失敗'); return r.json(); }).then(r => { document.getElementById('liveExams').innerHTML = r.data.filter(e => e.status === 'published').map(e => `<div class="bg-slate-800 p-5 rounded-xl mb-3"><h3>${ACG.esc(e.title)}</h3><p>${ACG.esc(e.start)} ~ ${ACG.esc(e.end)}</p>${Date.now() >= Date.parse(e.start) && Date.now() < Date.parse(e.end) ? `<a class="text-indigo-400" href="${ACG.esc(ACG.link('exam_entry.html', 'exam', e.id))}">開始考試</a>` : '尚未開始或已結束'}</div>`).join('') || '尚無已發布考試'; }).catch(e => document.getElementById('liveExams').textContent = e.message);
function hashTab() { let t = location.hash.slice(1); if (t === 'materials') {
    location.replace('student_materials.html');
    return;
} switchTab(t === 'exam' ? 'exam' : 'practice'); }
hashTab();
addEventListener('hashchange', hashTab);
