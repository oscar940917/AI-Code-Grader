// 正式 API 尚未定義。與組員確認契約後才改成 false 並填入 URL。
const DEMO = true;
const API = { read: '', update: '' };
const sample = { question_id: 1, title: '兩數相加', rules: [{ id: 'r1', name: '輸入處理', description: '正確讀取兩個整數。', max: 20 }, { id: 'r2', name: '程式邏輯', description: '正確計算兩數總和。', max: 40 }, { id: 'r3', name: '輸出格式', description: '正確輸出結果與換行。', max: 20 }, { id: 'r4', name: '程式品質', description: '程式結構清楚、可編譯。', max: 20 }], students: [{ id: 1, number: '41100001', name: '測試學生 A', scores: { r1: 20, r2: 35, r3: 15, r4: 20 } }, { id: 2, number: '41100002', name: '測試學生 B', scores: { r1: 15, r2: 30, r3: 20, r4: 15 } }, { id: 3, number: '41100003', name: '測試學生 C', scores: { r1: 20, r2: 40, r3: 20, r4: 20 } }] };
const $ = id => document.getElementById(id);
let data, baseline, draft, editing = new Set(), busy = false;
const clone = x => JSON.parse(JSON.stringify(x));
const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined)
    n.textContent = text; return n; };
function valid(v, r) { return String(v).trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= r.max; }
function changed(s, r) { return !valid(draft[s.id][r.id], r) || Number(draft[s.id][r.id]) !== Number(baseline[s.id][r.id]); }
function total(s) { return data.rules.every(r => valid(draft[s.id][r.id], r)) ? Math.round(data.rules.reduce((a, r) => a + Number(draft[s.id][r.id]), 0) * 100) / 100 : '—'; }
function analyzeClass() { updateGPTState(); const grid = $('analysis-grid'); grid.replaceChildren(); const stats = data.rules.map((r, i) => { const values = data.students.filter(s => valid(draft[s.id][r.id], r)).map(s => Number(draft[s.id][r.id])); return { r, i, n: values.length, rate: values.length && r.max > 0 ? values.reduce((a, b) => a + b, 0) / (values.length * r.max) * 100 : null, low: r.max > 0 ? values.filter(v => v / r.max < .7).length : 0 }; }); const ranked = stats.filter(x => x.rate !== null).sort((a, b) => a.rate - b.rate); $('analysis-status').textContent = `全班 ${data.students.length} 人｜${updates().length ? '含尚未儲存的修改' : '已儲存分數'}｜低於 70% 優先加強，70–85% 未滿建議複習`; for (const x of stats) {
    const card = el('div');
    card.className = 'analysis-item' + (x.rate !== null && x.rate < 70 ? ' weak' : '');
    card.append(el('small', `評分標準 ${x.i + 1} · ${x.r.name}`), el('strong', x.rate === null ? '無有效資料' : x.rate.toFixed(1) + '%'));
    const track = el('div');
    track.className = 'track';
    const bar = el('span');
    bar.style.width = (x.rate ?? 0) + '%';
    track.append(bar);
    card.append(track, el('p', x.r.description), el('p', `${x.n}/${data.students.length} 人有效｜${x.low} 人低於 70%`));
    grid.append(card);
} const weak = ranked.filter(x => x.rate < 85); $('analysis-summary').textContent = !ranked.length ? '尚無有效分數，無法判斷。' : `本題最低得分率：${ranked[0].r.name}（${ranked[0].rate.toFixed(1)}%）。\n` + (weak.length ? weak.map(x => `${x.rate < 70 ? '優先加強' : '建議複習'}：${x.r.name}。重新講解「${x.r.description}」，並安排相應練習。`).join('\n') : '各項平均得分率均達 85%，暫未發現明顯共同弱點。') + '\n此為分數統計推估，不能單憑分數確定學生不會的觀念。'; }
function updates() { return data.students.flatMap(s => { const scores = data.rules.filter(r => changed(s, r)).map(r => ({ rule_id: r.id, score: Number(draft[s.id][r.id]) })); return scores.length ? [{ user_id: s.id, scores }] : []; }); }
function refresh() { const u = updates(); const invalid = data.students.some(s => data.rules.some(r => !valid(draft[s.id][r.id], r))); $('changes').textContent = `${u.length} 位學生有變更，共 ${u.reduce((a, s) => a + s.scores.length, 0)} 個欄位`; $('save').disabled = busy || invalid || !u.length; $('reset').disabled = busy || !u.length; analyzeClass(); }
function render() { const h = el('tr'); ['編號', '學號', '姓名'].forEach(t => h.append(el('th', t))); data.rules.forEach((r, i) => { const th = el('th'); const tip = el('span', `評分標準 ${i + 1}（${r.max} 分）`); tip.className = 'rubric-tip'; tip.tabIndex = 0; tip.title = r.name + '：' + r.description; tip.setAttribute('aria-label', tip.textContent + '：' + tip.title); th.append(tip); h.append(th); }); h.append(el('th', '總成績'), el('th', '操作')); $('head').replaceChildren(h); $('body').replaceChildren(); const query = $('search').value.trim().toLowerCase(); data.students.forEach((s, i) => { if (!`${s.number} ${s.name}`.toLowerCase().includes(query))
    return; const tr = el('tr'); [i + 1, s.number, s.name].forEach(t => tr.append(el('td', t))); const sum = el('td', total(s)); sum.className = 'total'; data.rules.forEach(r => { const td = el('td'), inp = el('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.className = 'score'; inp.value = draft[s.id][r.id]; inp.readOnly = !editing.has(s.id) || busy; inp.setAttribute('aria-label', `${s.name} ${r.name}`); function style() { inp.classList.toggle('changed', changed(s, r)); inp.classList.toggle('invalid', !valid(inp.value, r)); inp.setAttribute('aria-invalid', String(!valid(inp.value, r))); } style(); inp.addEventListener('input', () => { draft[s.id][r.id] = inp.value; style(); sum.textContent = total(s); refresh(); }); td.append(inp); tr.append(td); }); const td = el('td'), b = el('button', editing.has(s.id) ? '完成編輯' : '編輯'); b.className = 'secondary'; b.disabled = busy; b.onclick = () => { if (editing.has(s.id)) {
    if (data.rules.some(r => !valid(draft[s.id][r.id], r))) {
        $('status').textContent = '請先修正超出範圍或空白的分數。';
        return;
    }
    editing.delete(s.id);
}
else
    editing.add(s.id); render(); }; td.append(b); tr.append(sum, td); $('body').append(tr); }); $('count').textContent = `共 ${data.students.length} 位學生`; refresh(); }
async function init() { try {
    if (DEMO) {
        data = clone(sample);
        try {
            const saved = JSON.parse(localStorage.getItem('acg_grade_management_demo_v1'));
            if (saved?.question_id === data.question_id)
                data = saved;
        }
        catch { }
    }
    else {
        if (!API.read || !API.update)
            throw Error('尚未設定正式 API');
        const res = await fetch(API.read, { credentials: 'include' });
        if (!res.ok)
            throw Error('讀取失敗 ' + res.status);
        data = await res.json();
    }
    baseline = Object.fromEntries(data.students.map(s => [s.id, clone(s.scores)]));
    draft = clone(baseline);
    $('question').textContent = data.title;
    $('mode').textContent = DEMO ? '模擬模式：送出只儲存於本機，不會呼叫伺服器。' : '正式 API 模式';
    render();
}
catch (e) {
    $('status').textContent = e.message;
    $('save').disabled = true;
    $('reset').disabled = true;
} }
$('export').onclick = () => { if (!data)
    return; if (updates().length) {
    alert('請先儲存或取消修改再匯出');
    return;
} if (!window.XLSX) {
    alert('Excel 元件載入失敗，請確認網路');
    return;
} const rows = [['編號', '學號', '姓名', ...data.rules.map((r, i) => '評分標準 ' + (i + 1)), '總成績'], ...data.students.map((s, i) => [i + 1, String(s.number), s.name, ...data.rules.map(r => Number(s.scores[r.id])), data.rules.reduce((a, r) => a + Number(s.scores[r.id]), 0)])]; const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet(rows), '學生成績'); XLSX.utils.book_append_sheet(w, XLSX.utils.aoa_to_sheet([['評分標準', '名稱', '詳細條件', '滿分'], ...data.rules.map((r, i) => [i + 1, r.name, r.description, r.max])]), '評分規準'); XLSX.writeFile(w, '模擬學生成績.xlsx'); };
$('search').oninput = () => { if (data)
    render(); };
$('reset').onclick = () => { if (busy || !confirm('取消所有尚未送出的修改？'))
    return; draft = clone(baseline); editing.clear(); $('status').textContent = '已取消變更'; render(); };
$('save').onclick = async () => { if (busy || !data || data.students.some(s => data.rules.some(r => !valid(draft[s.id][r.id], r))))
    return; const payload = { question_id: data.question_id, changes: updates() }; if (!payload.changes.length || !confirm(`確認送出 ${payload.changes.length} 位學生的成績變更？`))
    return; busy = true; render(); try {
    if (DEMO) {
        const next = clone(data);
        next.students.forEach(s => s.scores = Object.fromEntries(data.rules.map(r => [r.id, Number(draft[s.id][r.id])])));
        localStorage.setItem('acg_grade_management_demo_v1', JSON.stringify(next));
        ACG.write('acg_demo_grade_history', [...ACG.read('acg_demo_grade_history'), { time: new Date().toISOString(), actor: ACG.user()?.id, changes: payload.changes.map(c => ({ ...c, scores: c.scores.map(x => ({ ...x, previous: baseline[c.user_id][x.rule_id] })) })) }].slice(-100));
        data = next;
        console.log('DEMO payload', payload);
    }
    else {
        const res = await fetch(API.update, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (!res.ok)
            throw Error('儲存失敗 ' + res.status);
        const result = await res.json();
        if (result.success !== true)
            throw Error('伺服器未確認儲存成功');
    }
    baseline = clone(draft);
    editing.clear();
    $('status').textContent = DEMO ? '已儲存本機模擬成績，未發送網路請求。' : '伺服器已確認儲存成功。';
}
catch (e) {
    $('status').textContent = e.message + '，修改內容已保留。';
}
finally {
    busy = false;
    render();
} };
window.addEventListener('beforeunload', e => { if (data && updates().length) {
    e.preventDefault();
    e.returnValue = '';
} });
let gptBusy = false, lastSignature = null;
function gptPayload() { return { problem_title: data.title, student_count: data.students.length, statistics: data.rules.map(r => { const values = data.students.filter(s => valid(draft[s.id][r.id], r)).map(s => Number(draft[s.id][r.id])); return { name: r.name, description: r.description, max_score: r.max, valid_count: values.length, low_count: values.filter(v => v / r.max < .7).length, average_rate: values.length ? values.reduce((a, b) => a + b, 0) / (values.length * r.max) * 100 : null }; }) }; }
function updateGPTState() { const ready = data && data.students.length && data.rules.length && data.rules.every(r => r.max > 0) && data.students.every(s => data.rules.every(r => valid(draft[s.id][r.id], r))); $('gpt-analysis').disabled = !ready || gptBusy || busy; if (lastSignature && JSON.stringify(gptPayload()) !== lastSignature) {
    $('gpt-result').replaceChildren();
    $('gpt-status').textContent = '分數已變更，請重新分析。';
    lastSignature = null;
} }
$('gpt-analysis').onclick = async () => { if ($('gpt-analysis').disabled)
    return; const payload = gptPayload(), signature = JSON.stringify(payload); gptBusy = true; updateGPTState(); $('gpt-result').replaceChildren(); $('gpt-status').textContent = 'GPT 分析中…'; try {
    const res = await fetch('http://127.0.0.1:8000/api/grading/class-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: signature, signal: AbortSignal.timeout(65000) });
    const result = await res.json();
    if (!res.ok)
        throw Error(typeof result.detail === 'string' ? result.detail : '分析失敗 HTTP ' + res.status);
    if (JSON.stringify(gptPayload()) !== signature) {
        $('gpt-status').textContent = '分析期間分數已變更，請重新分析。';
        return;
    }
    for (const [key, label] of [['summary', '整體診斷'], ['weaknesses', '共同弱點與可能原因'], ['recommendations', '教學建議'], ['limitations', '分析限制']]) {
        if (typeof result[key] !== 'string')
            throw Error('回傳格式錯誤');
        $('gpt-result').append(el('h4', label), el('p', result[key]));
    }
    lastSignature = signature;
    $('gpt-status').textContent = 'GPT 分析完成（測試成績）';
}
catch (e) {
    $('gpt-result').replaceChildren();
    $('gpt-status').textContent = '分析失敗：' + e.message;
}
finally {
    gptBusy = false;
    updateGPTState();
} };
$('save').disabled = true;
$('reset').disabled = true;
init();
