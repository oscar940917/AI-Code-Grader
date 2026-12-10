const $ = id => document.getElementById(id), E = ACG.esc, user = ACG.user();
const sample = { exam: 'C++ 第一次小考（範例）', title: '兩數相加', final: 95, max: 100, feedback: '整體程式邏輯正確，建議改善變數命名。', code: '#include <iostream>\nusing namespace std;\n\nint main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b;\n    return 0;\n}', showAI: true, rules: [{ name: '正確讀取兩個整數', max: 20, score: 20, gpt: 20, gemini: 20, reason: '正確讀取整數。', lines: [5, 6] }, { name: '正確計算兩數總和', max: 40, score: 40, gpt: 40, gemini: 40, reason: '正確使用加法。', lines: [7] }, { name: '正確輸出計算結果', max: 20, score: 20, gpt: 20, gemini: 15, reason: '輸出符合要求。', lines: [7] }, { name: '程式碼可讀性', max: 20, score: 15, gpt: 18, gemini: 16, reason: '變數命名可以更明確。', lines: [5, 6, 7] }] };
let records = [], preview = false, current = null, selected = -1, showAI = false;
function load() { if (!user || user.role !== 'student') {
    location.replace('Login Interface.html');
    return;
} if (sessionStorage.getItem('acg_mode') === 'live') {
    $('notice').textContent = '正式成績查詢 API 尚未完成，目前沒有可查詢的正式成績。可使用下方範例預覽介面。';
    return;
} records = ACG.latest().filter(s => s.student === user.id && s.final != null).map(s => { const ex = ACG.exams().find(e => e.id === s.examId), q = ex?.questions?.[s.q]; return { exam: ex?.title || '未命名考試', title: q?.title || '未命名題目', final: s.final, max: q?.points, feedback: s.feedback, code: s.code, rules: [], showAI: false }; }); $('notice').textContent = '本機展示資料，非正式公布成績。'; pick(); }
function pick() { const data = preview ? [sample] : records; $('picker').classList.toggle('hidden', !data.length); $('result').classList.toggle('hidden', !data.length); if (!data.length)
    return; $('exam').replaceChildren(...[...new Set(data.map(r => r.exam))].map(x => new Option(x, x))); questions(); }
function questions() { const data = (preview ? [sample] : records).filter(r => r.exam === $('exam').value); $('question').replaceChildren(...data.map((r, i) => new Option(r.title, i))); $('question').onchange = () => display(data[Number($('question').value)]); display(data[0]); }
function display(r) { current = r; selected = -1; showAI = false; $('score').textContent = r.final; $('max').textContent = r.max != null ? '/ ' + r.max + ' 分' : '分'; $('progress').style.width = (r.max > 0 ? Math.min(100, Math.max(0, r.final / r.max * 100)) : 0) + '%'; $('badge').textContent = preview ? '範例資料' : '本機已確認'; $('title').textContent = r.title; $('feedback').textContent = r.feedback || '尚無教師評語'; $('ai').classList.toggle('hidden', !r.showAI); $('code').classList.remove('hidden'); $('toggle').textContent = '收合'; draw(); }
function draw() { const r = current, ai = r.showAI && showAI; $('ai').textContent = ai ? '隱藏 AI 評分' : '查看 AI 評分'; $('head').innerHTML = '<tr><th>評分條件</th>' + (ai ? '<th>GPT</th><th>Gemini</th>' : '') + '<th>教師評分</th></tr>'; $('rows').innerHTML = r.rules.map((x, i) => `<tr><td><button type="button" class="rule ${selected === i ? 'active' : ''}" data-rule="${i}">${E(x.name)} ›</button></td>${ai ? `<td>${E(x.gpt ?? '—')}</td><td>${E(x.gemini ?? '—')}</td>` : ''}<td>${E(x.score)} / ${E(x.max)}</td></tr>`).join(''); $('missing').textContent = r.rules.length ? '' : '目前紀錄沒有各項評分明細。'; $('rows').querySelectorAll('[data-rule]').forEach(b => b.onclick = () => { selected = Number(b.dataset.rule); $('code').classList.remove('hidden'); $('toggle').textContent = '收合'; draw(); $('code').querySelector('.mark')?.scrollIntoView({ block: 'nearest' }); }); const x = r.rules[selected]; $('reason').classList.toggle('hidden', !x); $('reason').textContent = x ? `${x.name}：${x.reason || '尚無評分原因'}（扣分 ${x.max - x.score} 分）` : ''; $('code').replaceChildren(); if (!r.code) {
    $('code').textContent = '尚無程式碼';
    return;
} r.code.split(/\r?\n/).forEach((line, i) => { const div = document.createElement('div'); div.className = 'line' + (x?.lines?.includes(i + 1) ? ' mark' : ''); const n = document.createElement('span'), t = document.createElement('span'); n.textContent = i + 1; t.textContent = line || ' '; div.append(n, t); $('code').append(div); }); }
$('exam').onchange = questions;
$('ai').onclick = () => { showAI = !showAI; draw(); };
$('toggle').onclick = () => { $('code').classList.toggle('hidden'); $('toggle').textContent = $('code').classList.contains('hidden') ? '展開' : '收合'; };
$('preview').onclick = () => { preview = !preview; $('preview').textContent = preview ? '返回我的成績' : '預覽範例介面'; pick(); };
load();
